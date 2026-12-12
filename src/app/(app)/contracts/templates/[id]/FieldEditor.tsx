"use client";
// PDF Signature Field Editor (spec screen 11). Fields are stored in PDF points with the origin at the page's
// bottom-left corner (pdf-lib convention); the overlay converts to/from CSS pixels with `scale = cssWidth / pageWidth`.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { usePdf, PdfPageCanvas, useWidth } from "@/components/signature/pdf-client";
import { clsx } from "@/components/ui";
import { saveFields } from "../actions";

type FieldType = "signature" | "name" | "date" | "legalId" | "text" | "input" | "checkbox";
// "sender" = filled in by whoever sends the contract, before it goes out. The others fill their fields while signing.
type Role = "supplier" | "company" | "third" | "sender";
const SENDER_TYPES: FieldType[] = ["input", "checkbox", "date", "text"];
export type EField = { id: string; type: FieldType; signer: Role; page: number; x: number; y: number; w: number; h: number; required?: boolean; label?: string; text?: string };

const TYPES: { type: FieldType; he: string; en: string; w: number; h: number }[] = [
  { type: "signature", he: "חתימה", en: "Signature", w: 180, h: 48 },
  { type: "name", he: "שם מלא", en: "Full name", w: 170, h: 22 },
  { type: "legalId", he: "ח.פ / ע.מ", en: "Company ID", w: 130, h: 22 },
  { type: "date", he: "תאריך", en: "Date", w: 110, h: 20 },
  { type: "input", he: "טקסט למילוי", en: "Text to fill in", w: 170, h: 22 },
  { type: "checkbox", he: "תיבת סימון", en: "Checkbox", w: 16, h: 16 },
  { type: "text", he: "טקסט קבוע", en: "Fixed text", w: 160, h: 22 },
];
const HOW: Record<FieldType, [string, string]> = {
  signature: ["החותם מצייר או מקליד חתימה", "The signer draws or types a signature"],
  name: ["מתמלא אוטומטית בשם החותם", "Filled automatically with the signer's name"],
  legalId: ["מתמלא אוטומטית מפרטי הספק / החברה", "Filled automatically from the supplier / company record"],
  date: ["מתמלא אוטומטית בתאריך החתימה / השליחה", "Filled automatically with the signing / sending date"],
  input: ["מוקלד על ידי מי שהשדה מוקצה לו", "Typed by the party the field is assigned to"],
  checkbox: ["מסומן על ידי מי שהשדה מוקצה לו", "Ticked by the party the field is assigned to"],
  text: ["טקסט קבוע שמוטבע במסמך", "Fixed text stamped on the document"],
};
const ROLE_TONE: Record<Role, string> = {
  supplier: "border-accent bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent-ink",
  company: "border-ok bg-[color-mix(in_srgb,var(--ok)_16%,transparent)] text-ok-ink",
  third: "border-warn bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn-ink",
  sender: "border-[var(--ink-3)] bg-[color-mix(in_srgb,var(--ink-3)_20%,transparent)] text-ink",
};
const MAXW = 820;

export function FieldEditor({ templateId, pdfUrl, initial, signers: realSigners, readOnly }: { templateId: string; pdfUrl: string; initial: EField[]; signers: { role: Role; label: string }[]; readOnly?: boolean }) {
  const { L, locale } = useI18n();
  // every party that can own a field: the signers (in signing order) + the sender who pre-fills before sending
  const signers = useMemo(() => [...realSigners, { role: "sender" as Role, label: locale === "en" ? "Sender · pre-fill" : "השולח · מילוי מראש" }], [realSigners, locale]);
  const typesFor = (r: Role) => (r === "sender" ? TYPES.filter((t) => SENDER_TYPES.includes(t.type)) : TYPES);
  const [version, setVersion] = useState(0);
  const { doc, sizes, error } = usePdf(`${pdfUrl}?v=${version}`);
  const [fields, setFields] = useState<EField[]>(initial);
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [signer, setSigner] = useState<Role>(signers[0]?.role ?? "supplier");
  const [wrapRef, wrapW] = useWidth<HTMLDivElement>();
  const overlay = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<{ type: FieldType; x: number; y: number } | null>(null);

  const ps = sizes[page] ?? { w: 595.28, h: 841.89 };
  const cssW = Math.max(200, Math.min(wrapW, MAXW));
  const scale = cssW / ps.w;
  const cssH = ps.h * scale;
  const pages = sizes.length || 1;
  const selected = fields.find((f) => f.id === sel) ?? null;
  const signerLabel = useCallback((r: Role) => signers.find((s) => s.role === r)?.label || r, [signers]);
  const typeLabel = (t: FieldType) => { const x = TYPES.find((y) => y.type === t)!; return locale === "en" ? x.en : x.he; };
  const fieldText = (f: EField) => f.label || `${typeLabel(f.type)} · ${signerLabel(f.signer)}`;

  const update = (id: string, patch: Partial<EField>) => { setFields((fs) => fs.map((f) => (f.id === id ? clamp({ ...f, ...patch }, sizes[f.page] ?? ps) : f))); setDirty(true); };
  const remove = (id: string) => { setFields((fs) => fs.filter((f) => f.id !== id)); if (sel === id) setSel(null); setDirty(true); };
  const newId = () => { let n = fields.length + 1; while (fields.some((f) => f.id === `f${n}`)) n++; return `f${n}`; };

  // ── palette drag (pointer-based → works with mouse, touch and pen) ──
  const startPaletteDrag = (type: FieldType) => (e: React.PointerEvent) => {
    if (readOnly) return;
    e.preventDefault();
    setGhost({ type, x: e.clientX, y: e.clientY });
    const move = (ev: PointerEvent) => setGhost({ type, x: ev.clientX, y: ev.clientY });
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGhost(null);
      const r = overlay.current?.getBoundingClientRect();
      if (!r) return;
      // a plain click (no drag) drops the field in the middle of the visible part of the page
      const click = Math.abs(ev.clientX - e.clientX) < 4 && Math.abs(ev.clientY - e.clientY) < 4;
      const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (!inside && !click) return;
      const t = TYPES.find((x) => x.type === type)!;
      const cx = click ? r.left + r.width / 2 : ev.clientX;
      const cy = click ? Math.max(r.top, 0) + (Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)) / 2 : ev.clientY;
      const px = (cx - r.left) / scale, pyTop = (cy - r.top) / scale;
      const f = clamp({ id: newId(), type, signer, page, w: t.w, h: t.h, x: px - t.w / 2, y: ps.h - pyTop - t.h / 2, required: true, label: type === "signature" ? `${L("חתימת", "Signature ·")} ${signerLabel(signer)}` : `${typeLabel(type)} · ${signerLabel(signer)}` }, ps);
      setFields((fs) => [...fs, f]);
      setSel(f.id);
      setDirty(true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ── move / resize existing fields ──
  const startMove = (f: EField, mode: "move" | "resize") => (e: React.PointerEvent) => {
    if (readOnly) { setSel(f.id); return; }
    e.preventDefault(); e.stopPropagation();
    setSel(f.id);
    const sx = e.clientX, sy = e.clientY, o = { ...f };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale, dy = (ev.clientY - sy) / scale;
      if (mode === "move") update(f.id, { x: o.x + dx, y: o.y - dy });
      else { const h = Math.max(10, o.h + dy); update(f.id, { w: Math.max(10, o.w + dx), h, y: o.y + o.h - h }); }
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  useEffect(() => {
    if (readOnly) return;
    const k = (e: KeyboardEvent) => {
      if (!sel || (e.target as HTMLElement)?.closest("input,textarea,select")) return;
      const f = fields.find((x) => x.id === sel);
      if (!f) return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(sel); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); update(sel, { x: f.x - step }); }
      else if (e.key === "ArrowRight") { e.preventDefault(); update(sel, { x: f.x + step }); }
      else if (e.key === "ArrowUp") { e.preventDefault(); update(sel, { y: f.y + step }); }
      else if (e.key === "ArrowDown") { e.preventDefault(); update(sel, { y: f.y - step }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const byPage = useMemo(() => [...fields].sort((a, b) => a.page - b.page || b.y - a.y), [fields]);
  const missingSig = realSigners.filter((s) => !fields.some((f) => f.signer === s.role && f.type === "signature"));

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {!readOnly && (
          <div className="card card-pad space-y-3">
            <div className="text-[13px] font-medium">{L("הוספת שדה", "Add a field")}</div>
            <div>
              <div className="lbl">{L("עבור", "For")}</div>
              <div className="seg flex-wrap">
                {signers.map((s) => <button key={s.role} type="button" aria-pressed={signer === s.role} onClick={() => setSigner(s.role)}>{s.label}</button>)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {typesFor(signer).map((t) => (
                <div key={t.type} data-palette={t.type} onPointerDown={startPaletteDrag(t.type)} style={{ touchAction: "none" }}
                  className={clsx("cursor-grab select-none rounded-lg border border-dashed px-2.5 py-2 text-[12.5px] active:cursor-grabbing", ROLE_TONE[signer])}>
                  ⠿ {locale === "en" ? t.en : t.he}
                </div>
              ))}
            </div>
            <p className="hint">{signer === "sender"
              ? L("שדות שאתם ממלאים בעצמכם בעת השליחה (סכום, תיאור שירות…). הערך מוטבע במסמך לפני שהוא נשלח לחתימה.", "Fields you fill in yourself when sending (amount, scope…). The value is stamped on the document before it goes out.")
              : L("בחרו מי ממלא, ואז גררו (או לחצו) סוג שדה אל המסמך. כל צד ממלא רק את השדות שהוקצו לו, בתורו.", "Choose who fills it, then drag (or click) a field type onto the document. Each party fills only its own fields, on its turn.")}</p>
          </div>
        )}

        {selected && (
          <div className="card card-pad space-y-3" data-testid="inspector">
            <div className="flex items-center gap-2"><span className="flex-1 text-[13px] font-medium">{L("שדה נבחר", "Selected field")}</span>{!readOnly && <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(selected.id)}>{L("מחיקה", "Delete")}</button>}</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="lbl">{L("סוג", "Type")}</span><select className="sel" disabled={readOnly} value={selected.type} onChange={(e) => update(selected.id, { type: e.target.value as FieldType })}>{typesFor(selected.signer).map((t) => <option key={t.type} value={t.type}>{locale === "en" ? t.en : t.he}</option>)}</select></label>
              <label className="block"><span className="lbl">{L("מי ממלא", "Filled by")}</span><select className="sel" disabled={readOnly} value={selected.signer} onChange={(e) => { const r = e.target.value as Role; update(selected.id, { signer: r, ...(r === "sender" && !SENDER_TYPES.includes(selected.type) ? { type: "input" as FieldType } : {}) }); }}>{signers.map((s) => <option key={s.role} value={s.role}>{s.label}</option>)}</select></label>
            </div>
            <div className="hint" data-testid="field-how">{locale === "en" ? HOW[selected.type][1] : HOW[selected.type][0]} · {selected.signer === "sender" ? L("לפני השליחה", "before sending") : L(`בתור של ${signerLabel(selected.signer)}`, `on ${signerLabel(selected.signer)}'s turn`)}</div>
            <label className="block"><span className="lbl">{L("תווית", "Label")}</span><input className="inp" disabled={readOnly} value={selected.label ?? ""} onChange={(e) => update(selected.id, { label: e.target.value })} /></label>
            {selected.type === "text" && <label className="block"><span className="lbl">{L("טקסט שיוטבע", "Text to stamp")}</span><input className="inp" disabled={readOnly} value={selected.text ?? ""} onChange={(e) => update(selected.id, { text: e.target.value })} /></label>}
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="chk" disabled={readOnly} checked={selected.required !== false} onChange={(e) => update(selected.id, { required: e.target.checked })} /> {L("שדה חובה", "Required")}</label>
            <div className="grid grid-cols-4 gap-1.5" dir="ltr">
              {(["x", "y", "w", "h"] as const).map((k) => (
                <label key={k} className="block"><span className="lbl uppercase">{k}</span><input type="number" step="1" className="inp num h-8 px-1.5" disabled={readOnly} value={Math.round(selected[k])} onChange={(e) => update(selected.id, { [k]: Number(e.target.value) })} /></label>
              ))}
            </div>
            <div className="hint">{L("נקודות PDF · מקור בפינה השמאלית התחתונה · חיצים להזזה", "PDF points · origin bottom-left · arrow keys nudge")}</div>
          </div>
        )}

        <div className="card">
          <div className="border-b border-line px-4 py-3 text-[13px] font-medium">{L("שדות בתבנית", "Fields in template")} <span className="num text-ink-3">{fields.length}</span></div>
          {fields.length === 0 ? <div className="px-4 py-4 text-[13px] text-ink-3">{L("עדיין אין שדות — גררו שדה מהרשימה", "No fields yet — drag one from the palette")}</div> : (
            <ul className="max-h-[340px] divide-y divide-[var(--line)] overflow-y-auto">
              {byPage.map((f) => (
                <li key={f.id} className={clsx("flex cursor-pointer items-center gap-2 px-4 py-2 text-[13px] hover:bg-fill/60", sel === f.id && "bg-accent-50")} onClick={() => { setPage(f.page); setSel(f.id); }}>
                  <span className={clsx("h-2.5 w-2.5 shrink-0 rounded-sm border", ROLE_TONE[f.signer])} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{fieldText(f)}</div>
                    <div className="text-[11.5px] text-ink-3">{signerLabel(f.signer)} · {L("עמוד", "Page")} {f.page + 1}</div>
                  </div>
                  <span className={clsx("pill", f.required !== false ? "pill-info" : "pill-neutral")}>{f.required !== false ? L("חובה", "Required") : L("רשות", "Optional")}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {!readOnly && (
          <ActionForm action={saveFields} onDone={() => { setDirty(false); setVersion((v) => v + 1); }}>
            <input type="hidden" name="id" value={templateId} />
            <input type="hidden" name="fields" value={JSON.stringify(fields)} />
            <input type="hidden" name="pageSizes" value={JSON.stringify(sizes)} />
            {missingSig.length > 0 && <div className="mb-2 text-[12.5px] text-warn-ink">{L("אין שדה חתימה עבור", "No signature field for")}: {missingSig.map((s) => s.label).join(", ")}</div>}
            <SubmitButton className="w-full" disabled={!doc}>{L("שמירת התבנית", "Save template")}{dirty ? " •" : ""}</SubmitButton>
          </ActionForm>
        )}
      </aside>

      <section className="card min-w-0">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <button type="button" className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => { setPage(page - 1); setSel(null); }}>{locale === "en" ? "‹" : "›"} {L("הקודם", "Prev")}</button>
          <span className="flex-1 text-center text-[13px] text-ink-2" data-testid="page-indicator">{L("עמוד", "Page")} <span className="num">{page + 1}</span> {L("מתוך", "of")} <span className="num">{pages}</span></span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages - 1} onClick={() => { setPage(page + 1); setSel(null); }}>{L("הבא", "Next")} {locale === "en" ? "›" : "‹"}</button>
        </div>
        <div ref={wrapRef} className="overflow-auto bg-fill/50 p-4">
          {error ? <div className="p-8 text-center text-bad-ink">{L("טעינת ה־PDF נכשלה", "Failed to load the PDF")} · {error}</div>
            : !doc ? <div className="skeleton mx-auto" style={{ width: cssW, height: cssW * 1.414 }} />
            : (
              <div dir="ltr" ref={overlay} data-testid="pdf-overlay" className="relative mx-auto shadow-[var(--e2)]" style={{ width: cssW, height: cssH }} onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "CANVAS") setSel(null); }}>
                <PdfPageCanvas doc={doc} page={page + 1} width={cssW} className="absolute inset-0" />
                {fields.filter((f) => f.page === page).map((f) => (
                  <div key={f.id} data-field={f.id} onPointerDown={startMove(f, "move")} style={{ left: f.x * scale, top: (ps.h - f.y - f.h) * scale, width: f.w * scale, height: f.h * scale, touchAction: "none" }}
                    className={clsx("absolute select-none overflow-hidden rounded-[3px] border text-[10.5px] leading-tight", ROLE_TONE[f.signer], readOnly ? "cursor-default" : "cursor-move", sel === f.id && "ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-transparent")}>
                    <span className="block truncate px-1 pt-0.5 font-medium text-[#13233a]" dir="auto">{fieldText(f)}</span>
                    {!readOnly && sel === f.id && <span onPointerDown={startMove(f, "resize")} data-resize={f.id} className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize bg-[var(--accent)]" style={{ touchAction: "none" }} />}
                  </div>
                ))}
              </div>
            )}
        </div>
      </section>

      {ghost && (
        <div className={clsx("pointer-events-none fixed z-[120] rounded border px-2 py-1 text-[12px] shadow-[var(--e2)]", ROLE_TONE[signer])} style={{ left: ghost.x - 40, top: ghost.y - 12 }}>
          {typeLabel(ghost.type)} · {signerLabel(signer)}
        </div>
      )}
    </div>
  );
}

function clamp(f: EField, ps: { w: number; h: number }): EField {
  const w = Math.max(10, Math.min(ps.w, f.w)), h = Math.max(10, Math.min(ps.h, f.h));
  return { ...f, w, h, x: Math.max(0, Math.min(ps.w - w, f.x)), y: Math.max(0, Math.min(ps.h - h, f.y)) };
}
