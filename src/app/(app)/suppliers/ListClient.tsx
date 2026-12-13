"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, Trash2, Download, FileText, UserRound, X, SlidersHorizontal } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, Modal, ActionButton, useSelection } from "@/components/ui/client";
import { initials } from "@/lib/format";
import { plural } from "@/lib/plural";
import { bulkRequestDocsAction, bulkAssignOwnerAction, saveViewAction, deleteViewAction } from "./actions";

export type Row = {
  id: string; number: string; name: string; legalId: string; cat: string; status: string; statusLabel: string; statusTone: string; statusShape: string;
  health: "ok" | "watch" | "blocked"; healthLabel: string; healthNote: string; owner: string; paid: string; last: string; terms: string; email: string;
};

const HEALTH_DOT = { ok: "dot-solid text-ok", watch: "dot-hollow text-warn", blocked: "dot-cross text-bad" };

export function SupplierTable({ rows, canEdit, canExport, owners, docTypes, exportAllHref, pager }: {
  rows: Row[]; canEdit: boolean; canExport: boolean; owners: { id: string; name: string }[]; docTypes: { key: string; label: string }[]; exportAllHref: string;
  pager: { from: number; to: number; total: number; page: number; pages: number; prev: string | null; next: string | null };
}) {
  const { L } = useI18n();
  const router = useRouter();
  const s = useSelection(rows.map((r) => r.id));
  const [modal, setModal] = useState<null | "docs" | "owner">(null);
  const close = () => setModal(null);
  const done = () => { close(); s.clear(); };
  const ids = JSON.stringify(s.sel);
  const pagerBar = (
    <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[12.5px] text-ink-3">
      <span><span className="num">{pager.from}–{pager.to}</span> {L("מתוך", "of")} <span className="num">{pager.total}</span> · {L("50 בעמוד", "50 per page")}</span>
      {canExport && <a href={exportAllHref} className="btn btn-ghost btn-sm"><Download size={14} strokeWidth={1.6} />{L("ייצוא כל התוצאות", "Export all results")}</a>}
      <span className="flex-1" />
      <span>{L("עמוד", "Page")} <span className="num">{pager.page}/{pager.pages}</span></span>
      {pager.prev ? <Link className="btn btn-sm" href={pager.prev}>{L("הקודם", "Previous")}</Link> : <button className="btn btn-sm" disabled>{L("הקודם", "Previous")}</button>}
      {pager.next ? <Link className="btn btn-sm" href={pager.next}>{L("הבא", "Next")}</Link> : <button className="btn btn-sm" disabled>{L("הבא", "Next")}</button>}
    </div>
  );

  return (
    <>
      {s.sel.length > 0 && (
        <div className="card-raised sticky top-2 z-20 flex flex-wrap items-center gap-2 px-4 py-2.5">
          <span className="text-[13.5px] font-medium">{L(...plural(s.sel.length, "ספק אחד נבחר", "{n} ספקים נבחרו", "1 supplier selected", "{n} suppliers selected"))}</span>
          <span className="flex-1" />
          {canEdit && <button type="button" className="btn btn-sm" onClick={() => setModal("docs")}><FileText size={15} strokeWidth={1.6} />{L("בקשת מסמכים", "Request documents")}</button>}
          {canEdit && <button type="button" className="btn btn-sm" onClick={() => setModal("owner")}><UserRound size={15} strokeWidth={1.6} />{L("שיוך אחראי", "Assign owner")}</button>}
          {canExport && <a className="btn btn-sm" href={`/api/suppliers/export?ids=${encodeURIComponent(s.sel.join(","))}`}><Download size={15} strokeWidth={1.6} />{L("ייצוא", "Export")}</a>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={s.clear}><X size={15} strokeWidth={1.6} />{L("ביטול בחירה", "Clear selection")}</button>
        </div>
      )}

      {/* phone: one card per supplier */}
      <ul className="space-y-2 md:hidden">
        {rows.map((r, i) => (
          <li key={r.id}>
            <Link href={`/suppliers/${r.id}`} className="card card-pad block min-w-0">
              <div className="flex items-start gap-3">
                <span aria-hidden className={["avatar", "avatar bg-ok-bg text-ok-ink", "avatar bg-warn-bg text-warn-ink", "avatar bg-fill-2 text-ink-2"][i % 4]}>{initials(r.name)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="truncate text-[12px] text-ink-3"><span className="ltr">{r.number}</span>{r.cat && r.cat !== "—" && ` · ${r.cat}`}</div>
                </div>
                <span className={`pill pill-${r.statusTone} shrink-0`}><i className={`dot dot-${r.statusShape}`} />{r.statusLabel}</span>
              </div>
              <div className="mt-2 flex min-w-0 items-center gap-2 text-[12.5px]">
                <i className={`dot ${HEALTH_DOT[r.health]} shrink-0`} />
                <span className={`truncate ${r.health === "ok" ? "text-ink-3" : r.health === "watch" ? "text-warn-ink" : "text-bad-ink"}`}>{r.healthNote}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-3">
                <span>{L("שולם", "Paid")} <span className="num text-ink-2">{r.paid}</span></span>
                {r.last !== "—" && <span>{L("אחרון", "Last")} <span className="num text-ink-2">{r.last}</span></span>}
                <span className="whitespace-nowrap">{r.terms}</span>
                {r.owner !== "—" && <span className="ms-auto truncate">{r.owner}</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <div className="card hidden md:block">
        <div className="scroll-x">
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-10"><input type="checkbox" className="chk" checked={s.all} onChange={s.toggleAll} aria-label={L("בחירת הכל", "Select all")} /></th>
                <th>{L("ספק", "Supplier")}</th>
                <th>{L("קטגוריה", "Category")}</th>
                <th>{L("סטטוס", "Status")}</th>
                <th>{L("בריאות ספק", "Supplier health")}</th>
                <th>{L("אחראי", "Owner")}</th>
                <th className="text-end">{L("סה״כ שולם", "Total paid")}</th>
                <th>{L("תשלום אחרון", "Last payment")}</th>
                <th>{L("תנאים", "Terms")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className={s.sel.includes(r.id) ? "sel-row row-link" : "row-link"} onClick={(e) => { if ((e.target as HTMLElement).closest("input,a,button")) return; router.push(`/suppliers/${r.id}`); }}>
                  <td><input type="checkbox" className="chk" checked={s.sel.includes(r.id)} onChange={() => s.toggle(r.id)} aria-label={r.name} /></td>
                  <td>
                    <Link href={`/suppliers/${r.id}`} className="flex items-center gap-2.5">
                      <span className={["avatar", "avatar bg-ok-bg text-ok-ink", "avatar bg-warn-bg text-warn-ink", "avatar bg-fill-2 text-ink-2"][i % 4]}>{initials(r.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium hover:text-accent">{r.name}</span>
                        <span className="block truncate text-[12px] text-ink-3"><span className="ltr">{r.number}</span>{r.legalId && <> · <span className="ltr">{r.legalId}</span></>}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="text-ink-2">{r.cat}</td>
                  <td><span className={`pill pill-${r.statusTone}`}><i className={`dot dot-${r.statusShape}`} />{r.statusLabel}</span></td>
                  <td>
                    <span className="flex max-w-[260px] items-center gap-2 text-[12.5px]" title={r.healthLabel}>
                      <i className={`dot ${HEALTH_DOT[r.health]} shrink-0`} />
                      <span className={r.health === "ok" ? "text-ink-3" : r.health === "watch" ? "text-warn-ink" : "text-bad-ink"}>{r.healthNote}</span>
                    </span>
                  </td>
                  <td className="whitespace-nowrap text-ink-2">{r.owner}</td>
                  <td className="text-end"><span className="num">{r.paid}</span></td>
                  <td><span className="num text-ink-2">{r.last}</span></td>
                  <td className="whitespace-nowrap text-ink-2">{r.terms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line">{pagerBar}</div>
      </div>
      <div className="card md:hidden">{pagerBar}</div>

      <Modal open={modal === "docs"} onClose={close} title={L(...plural(s.sel.length, "בקשת מסמכים מספק אחד", "בקשת מסמכים מ־{n} ספקים", "Request documents from 1 supplier", "Request documents from {n} suppliers"))}>
        <ActionForm action={bulkRequestDocsAction} onDone={done} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="ids" value={ids} />
              <label className="block"><span className="lbl">{L("סוג מסמך", "Document type")}</span>
                <select name="type" className="sel" required defaultValue="">
                  <option value="" disabled>{L("בחירה", "Choose")}</option>
                  {docTypes.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
                {st.fieldErrors?.type && <div className="err">{st.fieldErrors.type}</div>}
              </label>
              <label className="block"><span className="lbl">{L("תקופה (אופציונלי)", "Period (optional)")}</span><input type="month" name="period" className="inp ltr" /></label>
              <label className="block"><span className="lbl">{L("הערה לספק", "Note to supplier")}</span><textarea name="note" className="txt" rows={3} /></label>
              <p className="hint">{L("כל ספק יקבל מייל עם קישור אישי להעלאת המסמך.", "Each supplier gets an email with a personal upload link.")}</p>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שליחת בקשות", "Send requests")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      </Modal>

      <Modal open={modal === "owner"} onClose={close} title={L(...plural(s.sel.length, "שיוך אחראי לספק אחד", "שיוך אחראי ל־{n} ספקים", "Assign owner to 1 supplier", "Assign owner to {n} suppliers"))}>
        <ActionForm action={bulkAssignOwnerAction} onDone={done} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="ids" value={ids} />
              <label className="block"><span className="lbl">{L("אחראי", "Owner")}</span>
                <select name="ownerId" className="sel" required defaultValue="">
                  <option value="" disabled>{L("בחירה", "Choose")}</option>
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                {st.fieldErrors?.ownerId && <div className="err">{st.fieldErrors.ownerId}</div>}
              </label>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שיוך", "Assign")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      </Modal>
    </>
  );
}

/** Phone: the filter form folds behind a "סינון" button (with the number of active filters); from md up it is always shown. */
export function FilterDisclosure({ active, children }: { active: number; children: React.ReactNode }) {
  const { L } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <button type="button" className="btn btn-sm md:hidden" aria-expanded={open} aria-controls="supplier-filters" onClick={() => setOpen((o) => !o)}>
        <SlidersHorizontal size={15} strokeWidth={1.6} />{L("סינון", "Filter")}{active > 0 && <span className="num rounded-full bg-accent-100 px-1.5 text-[11px]">{active}</span>}<span aria-hidden="true" className="text-ink-3">{open ? "▴" : "▾"}</span>
      </button>
      <div id="supplier-filters" className={open ? "" : "hidden md:block"}>{children}</div>
    </div>
  );
}

export function SavedViews({ views, current }: { views: { id: string; name: string; href: string }[]; current: Record<string, string> }) {
  const { L } = useI18n();
  const [open, setOpen] = useState(false);
  const [save, setSave] = useState(false);
  return (
    <div className="relative">
      <button type="button" className="btn btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Bookmark size={15} strokeWidth={1.6} />{L("תצוגות שמורות", "Saved views")}{views.length > 0 && <span className="num text-ink-3">{views.length}</span>}
      </button>
      {open && (
        <div className="card-raised absolute end-0 top-full z-30 mt-1.5 w-72 p-2">
          {views.length === 0 && <div className="px-2 py-2 text-[12.5px] text-ink-3">{L("אין עדיין תצוגות שמורות. שמרו את הסינון הנוכחי כדי לחזור אליו בלחיצה.", "No saved views yet. Save the current filter to return to it in one click.")}</div>}
          <ul>
            {views.map((v) => (
              <li key={v.id} className="flex items-center gap-1 rounded-md hover:bg-fill">
                <Link href={v.href} className="min-w-0 flex-1 truncate px-2 py-1.5 text-[13px]" onClick={() => setOpen(false)}>{v.name}</Link>
                <ActionButton action={deleteViewAction} fields={{ id: v.id }} variant="ghost" size="sm" className="btn-icon" confirm={L(`למחוק את ״${v.name}״?`, `Delete “${v.name}”?`)}><Trash2 size={14} strokeWidth={1.6} /></ActionButton>
              </li>
            ))}
          </ul>
          <div className="mt-1 border-t border-line pt-2">
            <button type="button" className="btn btn-sm w-full" onClick={() => { setSave(true); setOpen(false); }}>{L("שמירת התצוגה הנוכחית", "Save current view")}</button>
          </div>
        </div>
      )}
      <Modal open={save} onClose={() => setSave(false)} title={L("שמירת תצוגה", "Save view")}>
        <ActionForm action={saveViewAction} onDone={() => setSave(false)} className="space-y-3">
          {(st) => (
            <>
              {Object.entries(current).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              <label className="block"><span className="lbl">{L("שם התצוגה", "View name")}</span><input name="name" className="inp" required maxLength={60} autoFocus placeholder={L("לדוגמה: שיווק · ממתינים לאישור", "e.g. Marketing · pending review")} />
                {st.fieldErrors?.name && <div className="err">{st.fieldErrors.name}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={() => setSave(false)}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      </Modal>
    </div>
  );
}
