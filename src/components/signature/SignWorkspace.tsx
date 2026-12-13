"use client";
// The signing workspace: the document with this signer's fields laid over it, exactly where the sender placed them.
// The signer types into text fields, ticks checkboxes and clicks a signature field to draw / type a signature;
// name, date and company-ID fields are shown pre-filled. Used by the public /sign/[token] page and by internal signers.
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton, Modal } from "@/components/ui/client";
import { SignaturePad, type SignaturePadHandle } from "./SignaturePad";
import { TypedSignature } from "./TypedSignature";
import { usePdf, PdfPageCanvas, useWidth } from "./pdf-client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";

export type WField = { id: string; type: "signature" | "name" | "date" | "legalId" | "text" | "input" | "checkbox"; page: number; x: number; y: number; w: number; h: number; required: boolean; label: string; auto: string };
type FormAction = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

const INK = "#13233a";
const todo = { background: "rgba(255, 214, 77, 0.42)", border: "1.5px solid #c98a00" };
const done = { background: "rgba(84, 190, 130, 0.20)", border: "1.5px solid #2f9461" };
const auto = { background: "rgba(120, 150, 185, 0.16)", border: "1px dashed #6f8fb3" };

export function SignWorkspace({ pdfUrl, fields, signerName, action, hidden, consentText, recordedHint, submitLabel, stepLabel, title, secondary, maxWidth = 820 }: {
  pdfUrl: string; fields: WField[]; signerName: string; action: FormAction; hidden: Record<string, string>;
  consentText: string; recordedHint: string; submitLabel: string; stepLabel?: string; title: string; secondary?: React.ReactNode; maxWidth?: number;
}) {
  const { L } = useI18n();
  const router = useRouter();
  const { doc, sizes, error } = usePdf(pdfUrl);
  const [wrapRef, wrapW] = useWidth<HTMLDivElement>();
  const width = Math.max(0, Math.min(wrapW, maxWidth));
  const [values, setValues] = useState<Record<string, string>>({});
  const [img, setImg] = useState("");
  const [name, setName] = useState(signerName);
  const [consent, setConsent] = useState(false);
  const [padOpen, setPadOpen] = useState(false);
  const today = useMemo(() => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; }, []);

  const complete = (f: WField) => f.type === "input" ? !!values[f.id]?.trim() : f.type === "checkbox" ? values[f.id] === "1" : f.type === "signature" ? !!img : f.type === "name" ? !!name.trim() : true;
  const mine = useMemo(() => [...fields].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x), [fields]);
  const interactive = mine.filter((f) => ["input", "checkbox", "signature"].includes(f.type));
  const missing = interactive.filter((f) => f.required && !complete(f));
  const hasSigField = mine.some((f) => f.type === "signature");
  const ready = !!img && consent && !!name.trim() && missing.length === 0;

  const goTo = (f: WField) => {
    const el = document.querySelector<HTMLElement>(`[data-sign-field="${f.id}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (f.type === "signature") setPadOpen(true);
    else setTimeout(() => (el.querySelector("input,button") as HTMLElement | null ?? el).focus({ preventScroll: true }), 250);
  };

  return (
    <div className="space-y-5">
      <section className="card">
        {/* phone: title on its own row, the actions wrap underneath; "full screen" is the primary way to read the PDF */}
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-t-[inherit] border-b border-line bg-surface px-4 py-3">
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
            <div className="text-[14px] font-medium">{L("המסמך לחתימה", "Document to sign")}</div>
            <div className="text-[12.5px] text-ink-3" data-testid="fields-progress">
              {interactive.length === 0 ? L("קראו את המסמך וחתמו למטה", "Review the document and sign below")
                : missing.length ? L(`${missing.length === 1 ? "נותר שדה אחד" : `נותרו ${missing.length} שדות`} למילוי מתוך ${interactive.length} · מסומנים בצהוב`, `${missing.length} of ${interactive.length} ${interactive.length === 1 ? "field" : "fields"} left · highlighted in yellow`)
                : L("כל השדות מולאו ✓", "All fields completed ✓")}
            </div>
          </div>
          <a href={pdfUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm min-h-10 sm:hidden">{L("פתיחה במסך מלא", "Open full screen")}</a>
          {missing.length > 0 && <button type="button" className="btn btn-sm min-h-10 sm:min-h-0 sm:border-transparent sm:bg-accent-solid sm:text-white sm:hover:bg-accent-solid-hover" data-testid="next-field" onClick={() => goTo(missing[0])}>{L("לשדה הבא", "Next field")} ↓</button>}
          <a href={pdfUrl} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm hidden sm:inline-flex">{L("פתיחה בחלון חדש", "Open in new tab")}</a>
          <a href={`${pdfUrl}${pdfUrl.includes("?") ? "&" : "?"}download=1`} className="btn btn-sm min-h-10 sm:min-h-0">{L("הורדה", "Download")}</a>
        </div>
        <div className="max-h-[78vh] overflow-y-auto bg-fill/50 p-3 sm:p-4">
          <div ref={wrapRef} className="w-full">
            {error ? <div className="p-6 text-center text-[13px] text-bad-ink">{L("טעינת המסמך נכשלה", "Failed to load the document")} · {error}</div>
              : !doc || !width ? <div className="skeleton h-[420px] w-full rounded-lg" />
              : (
                <div className="flex flex-col items-center gap-3" dir="ltr">
                  {sizes.map((ps, i) => {
                    const scale = width / ps.w;
                    const last = sizes.length - 1;
                    return (
                      <div key={i} className="relative rounded-md shadow-[var(--e2)]" style={{ width, height: ps.h * scale }} data-sign-page={i}>
                        <PdfPageCanvas doc={doc} page={i + 1} width={width} className="absolute inset-0 rounded-md" />
                        {mine.filter((f) => Math.min(Math.max(0, f.page), last) === i).map((f) => {
                          const box: React.CSSProperties = { position: "absolute", left: f.x * scale, top: (ps.h - f.y - f.h) * scale, width: f.w * scale, height: f.h * scale, color: INK, borderRadius: 3, boxSizing: "border-box" };
                          const fs = Math.max(8, Math.min(12, f.h * 0.62) * scale);
                          const ok = complete(f);
                          if (f.type === "input") return (
                            <input key={f.id} data-sign-field={f.id} data-type="input" dir="auto" aria-label={f.label} title={f.label} placeholder={f.label + (f.required ? " *" : "")} maxLength={300}
                              value={values[f.id] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                              style={{ ...box, ...(ok ? done : f.required ? todo : auto), fontSize: fs, padding: `0 ${3 * scale}px`, outline: "none" }} />
                          );
                          if (f.type === "checkbox") return (
                            <button key={f.id} type="button" role="checkbox" aria-checked={values[f.id] === "1"} aria-label={f.label} title={f.label} data-sign-field={f.id} data-type="checkbox"
                              onClick={() => setValues((v) => ({ ...v, [f.id]: v[f.id] === "1" ? "" : "1" }))}
                              style={{ ...box, ...(ok ? done : f.required ? todo : auto), fontSize: Math.min(f.w, f.h) * scale * 0.8, lineHeight: 1, display: "grid", placeItems: "center", cursor: "pointer", fontWeight: 700 }}>
                              {values[f.id] === "1" ? "✓" : ""}
                            </button>
                          );
                          if (f.type === "signature") return (
                            <button key={f.id} type="button" data-sign-field={f.id} data-type="signature" aria-label={f.label} title={f.label} onClick={() => setPadOpen(true)}
                              style={{ ...box, ...(ok ? done : todo), display: "grid", placeItems: "center", cursor: "pointer", fontSize: Math.max(9, 11 * scale), fontWeight: 600, overflow: "hidden" }}>
                              {img ? <img src={img} alt="" style={{ maxWidth: "94%", maxHeight: "90%", objectFit: "contain" }} /> : <span>✍ {L("לחצו לחתימה", "Click to sign")}</span>}
                            </button>
                          );
                          const text = f.type === "name" ? name : f.type === "date" ? today : f.auto;
                          return (
                            <div key={f.id} data-sign-field={f.id} data-type={f.type} title={f.label} dir="auto"
                              style={{ ...box, ...auto, fontSize: fs, padding: `0 ${3 * scale}px`, display: "flex", alignItems: "center", overflow: "hidden", whiteSpace: "nowrap" }}>
                              {text}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
          </div>
        </div>
      </section>

      <ActionForm action={action} onDone={() => router.refresh()}>
        {(s) => (
          <section className="card card-pad space-y-4">
            {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <input type="hidden" name="imageData" value={img} />
            <input type="hidden" name="values" value={JSON.stringify(values)} />
            <div>
              {stepLabel && <div className="text-[12px] text-ink-3">{stepLabel}</div>}
              <h2 className="mt-1 text-[18px]">{title}</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <label className="block">
                <span className="lbl">{L("שם מלא", "Full name")}</span>
                <input name="typedName" className="inp" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="name" />
              </label>
              <div>
                <span className="lbl">{L("החתימה שלך", "Your signature")}</span>
                <button type="button" data-testid="open-pad" onClick={() => setPadOpen(true)} className="flex h-[52px] w-full items-center justify-center rounded-lg border border-dashed border-line-2 bg-white px-3 text-[13px] text-[#13233a]">
                  {img ? <img src={img} alt="" className="max-h-[44px] max-w-full object-contain" /> : <span>✍ {L("לחצו כדי לחתום", "Click to sign")}</span>}
                </button>
                {!hasSigField && <div className="hint">{L("החתימה תתועד בדף תיעוד החתימות שמצורף למסמך", "Your signature is recorded on the audit page attached to the document")}</div>}
              </div>
            </div>
            <label className="flex items-start gap-2.5 text-[13.5px]">
              <input type="checkbox" name="consent" value="1" className="chk mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{consentText}</span>
            </label>
            {s.fieldErrors?.consent && <div className="err">{s.fieldErrors.consent}</div>}
            <p className="hint">{recordedHint}</p>
            <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center">
              {secondary}
              <div className="flex-1" />
              <SubmitButton size="lg" disabled={!ready} className="w-full sm:w-auto">{submitLabel}</SubmitButton>
            </div>
            {!ready && (
              <div className="text-[12.5px] text-ink-3 sm:text-end" data-testid="sign-blocker">
                {missing.length ? L(`יש להשלים ${missing.length} שדות במסמך`, `Complete ${missing.length} more field(s) on the document`) : !img ? L("נדרשת חתימה", "A signature is required") : !name.trim() ? L("נדרש שם מלא", "Full name is required") : L("יש לאשר את ההצהרה", "Accept the statement")}
              </div>
            )}
          </section>
        )}
      </ActionForm>

      <SignatureDialog open={padOpen} onClose={() => setPadOpen(false)} name={name} onAdopt={(d) => { setImg(d); setPadOpen(false); }} />
    </div>
  );
}

function SignatureDialog({ open, onClose, name, onAdopt }: { open: boolean; onClose: () => void; name: string; onAdopt: (dataUrl: string) => void }) {
  const { L } = useI18n();
  const pad = useRef<SignaturePadHandle>(null);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [drawn, setDrawn] = useState(false);
  const [typedImg, setTypedImg] = useState("");
  const [typed, setTyped] = useState(name);
  const can = mode === "draw" ? drawn : !!typedImg;
  return (
    <Modal open={open} onClose={onClose} title={L("החתימה שלך", "Your signature")} wide>
      <div className="space-y-4">
        <div className="seg" role="tablist">
          <button type="button" aria-pressed={mode === "draw"} onClick={() => setMode("draw")}>{L("ציור חתימה", "Draw")}</button>
          <button type="button" aria-pressed={mode === "type"} onClick={() => setMode("type")}>{L("חתימה מוקלדת", "Type")}</button>
        </div>
        {mode === "draw" ? <SignaturePad ref={pad} height={190} onChange={(e) => setDrawn(!e)} /> : (
          <>
            <input className="inp" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={80} aria-label={L("שם לחתימה", "Name to sign with")} />
            <TypedSignature text={typed} onImage={setTypedImg} />
          </>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{L("ביטול", "Cancel")}</button>
          <button type="button" className="btn btn-primary" data-testid="adopt-signature" disabled={!can} onClick={() => { const d = mode === "draw" ? pad.current?.toDataURL() ?? "" : typedImg; if (d) onAdopt(d); }}>{L("אישור החתימה", "Use this signature")}</button>
        </div>
      </div>
    </Modal>
  );
}
