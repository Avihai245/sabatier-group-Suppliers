"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Copy, Check } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton, ActionButton, FileDrop, Modal, useToast } from "@/components/ui/client";
import type { ActionResult } from "@/lib/action";
import { DupList, IL_BANKS } from "../new/NewSupplierForm";
import type { DupHit } from "../_lib/server";
import { termsLabel } from "@/lib/format";
import {
  changeStatusAction, reviewDecisionAction, updateSupplierAction, saveContactAction, bankChangeAction, uploadDocAction,
  requestDocAction, openBudgetAction, saveRecurringAction, addNoteAction, reviewDocAction,
} from "./actions";

type FormAction = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
type Opt = { value: string; label: string };

/** Controlled values so React's post-action form reset never wipes what the user typed when validation fails. */
function useVals(init: Record<string, string>) {
  const [v, setV] = useState(init);
  const bind = (k: string) => ({ name: k, value: v[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value })) });
  return { v, setV, bind };
}

const Err = ({ e, k }: { e?: Record<string, string>; k: string }) => (e?.[k] ? <div className="err">{e[k]}</div> : null);
const dupsOf = (s: ActionResult) => (!s.ok ? (s.data as { duplicates?: DupHit[] } | undefined)?.duplicates : undefined);

export function CopyButton({ text, label, size = "sm" }: { text: string; label: string; size?: "sm" }) {
  const [ok, setOk] = useState(false);
  const toast = useToast();
  const { L } = useI18n();
  return (
    <button type="button" className={`btn btn-${size}`} onClick={async () => {
      try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
      setOk(true); setTimeout(() => setOk(false), 1600); toast({ tone: "ok", title: L("הקישור הועתק", "Link copied"), body: text });
    }}>
      {ok ? <Check size={15} strokeWidth={1.6} /> : <Copy size={15} strokeWidth={1.6} />}{label}
    </button>
  );
}

// ───────── status ─────────
type StatusOpt = { to: string; label: string; variant: "secondary" | "danger" | "ok"; reason: boolean; confirm?: string; blocked?: string };

/** "⋯ Change status": the status transitions live in a menu; each one is confirmed in a dialog (with a reason where required). */
export function StatusMenu({ id, options }: { id: string; options: StatusOpt[] }) {
  const { L } = useI18n();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<StatusOpt | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc); };
  }, [open]);
  if (!options.length) return null;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn btn-sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="status-menu">⋯ {L("שינוי סטטוס", "Change status")}</button>
      {open && (
        <div role="menu" className="card-raised fade-in absolute end-0 top-full z-30 mt-1 min-w-[210px] p-1">
          {options.map((o) => (
            <button key={o.to} type="button" role="menuitem" disabled={!!o.blocked} onClick={() => { setOpen(false); setPick(o); }}
              className={clsx("block w-full rounded-md px-3 py-2 text-start text-[13px] hover:bg-fill disabled:cursor-not-allowed disabled:opacity-60", o.variant === "danger" && "text-bad-ink", o.variant === "ok" && "text-ok-ink")}>
              {o.label}
              {o.blocked && <span className="block text-[11.5px] text-ink-3">{o.blocked}</span>}
            </button>
          ))}
        </div>
      )}
      <Modal open={!!pick} onClose={() => setPick(null)} title={pick?.label ?? ""}>
        {pick && (
          <ActionForm action={changeStatusAction} onDone={() => setPick(null)} className="space-y-3">
            {(st) => (
              <>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="to" value={pick.to} />
                {pick.reason ? (
                  <label className="block"><span className="lbl">{L("סיבה (נשמרת ביומן ומוצגת בפרופיל)", "Reason (logged and shown on the profile)")}</span>
                    <textarea name="reason" className="txt" required minLength={3} rows={3} autoFocus /><Err e={st.fieldErrors} k="reason" /></label>
                ) : <p className="text-[13.5px] text-ink-2">{pick.confirm || L(`לבצע: ${pick.label}?`, `Confirm: ${pick.label}?`)}</p>}
                {pick.to === "hold" && <p className="hint">{L("בזמן השהיה לא ניתן לשלם לספק או לאשר דרישות חדשות שלו.", "While on hold the supplier can't be paid and new requests can't be approved.")}</p>}
                {(pick.to === "archived" || pick.to === "inactive") && <p className="hint">{L("הגישה של הספק לפורטל תיסגר מיד.", "The supplier's portal access is closed at once.")}</p>}
                <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={() => setPick(null)}>{L("ביטול", "Cancel")}</button><SubmitButton variant={pick.variant === "danger" ? "danger" : pick.variant === "ok" ? "ok" : "primary"}>{pick.label}</SubmitButton></div>
              </>
            )}
          </ActionForm>
        )}
      </Modal>
    </div>
  );
}

/** Set by ReviewGate: called once a review decision succeeded, so the panel goes away at once (before the refresh lands). */
const ReviewDone = createContext<(message: string) => void>(() => {});

/** Wraps the onboarding review panel: after a decision succeeds the panel (and its buttons) is replaced by a short
 *  "updating" line until the refreshed page — where the supplier is no longer in review — arrives. */
export function ReviewGate({ children }: { children: React.ReactNode }) {
  const [done, setDone] = useState<string | null>(null);
  if (done) return (
    <div className="notice notice-ok items-center" role="status" aria-live="polite" data-testid="review-done">
      <span className="inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-e-transparent" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">{done}</span>
    </div>
  );
  return <ReviewDone.Provider value={setDone}>{children}</ReviewDone.Provider>;
}

export function ReviewButtons({ id, gaps, agreementNote, supplierName }: { id: string; gaps: string[]; agreementNote?: string; supplierName: string }) {
  const { L } = useI18n();
  const finished = useContext(ReviewDone);
  const [approve, setApprove] = useState<null | "confirm" | "return">(null);
  const close = () => setApprove(null);
  const after = (message: string) => (r: ActionResult) => { if (r.ok) finished(message); };
  const UPDATING = { changes: L("הוחזר לספק · מעדכן…", "Returned to the supplier · updating…"), reject: L("נדחה · מעדכן…", "Rejected · updating…") } as Record<string, string>;
  // eslint-disable-next-line react/display-name
  const reasonForm = (decision: string, cta: string, hint: string, variant: "primary" | "danger", initial = "") => (close: () => void) => (
    <ActionForm action={reviewDecisionAction} onDone={(r) => { close(); after(UPDATING[decision])(r); }} className="space-y-3">
      {(st) => (
        <>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="decision" value={decision} />
          <label className="block"><span className="lbl">{hint}</span><textarea name="reason" className="txt" rows={4} required minLength={3} autoFocus defaultValue={initial} /><Err e={st.fieldErrors} k="reason" /></label>
          <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton variant={variant}>{cta}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
  const returnHint = L("מה הספק צריך להשלים או לתקן? (יישלח אליו במייל)", "What should the supplier complete or fix? (emailed to them)");
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn btn-primary" onClick={() => setApprove("confirm")} data-testid="approve-supplier">{L("אישור ספק ושליחת מייל", "Approve & send email")}</button>
      <Modal open={!!approve} onClose={close} title={approve === "return" ? L("החזרה לספק להשלמה", "Return to supplier for completion") : gaps.length ? L(`לאשר את ${supplierName} למרות החוסרים?`, `Approve ${supplierName} despite the gaps?`) : L(`אישור ${supplierName}`, `Approve ${supplierName}`)}>
        {approve === "return" ? reasonForm("changes", L("שליחה לספק", "Send to supplier"), returnHint, "primary", gaps.join("\n"))(close) : (
          <ActionForm action={reviewDecisionAction} onDone={(r) => { close(); after(L("אושר · מעדכן…", "Approved · updating…"))(r); }} className="space-y-3">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="decision" value="approve" />
            {gaps.length > 0 ? (
              <>
                <p className="text-[13.5px] text-ink-2">{L("הספק השלים את השאלון, אבל חסרים:", "The supplier completed the form, but these are missing:")}</p>
                <ul className="space-y-1.5" data-testid="approve-gaps">
                  {gaps.map((g) => <li key={g} className="flex items-start gap-2 text-[13.5px]"><i className="dot dot-cross mt-1.5 text-bad" />{g}</li>)}
                </ul>
                {agreementNote && <p className="text-[13.5px] text-ink-2" data-testid="approve-agreement">{agreementNote} — {L("אחרי האישור הספק ימתין לחתימה ויופעל כשכל הצדדים יחתמו.", "after approval the supplier waits for that signature and becomes active once every party has signed.")}</p>}
                <p className="hint">{L("אישור פותח לספק גישה לפורטל ושולח מייל ברוכים הבאים. אפשר במקום זאת להחזיר לו את הרשימה להשלמה.", "Approving opens portal access and sends a welcome email. Alternatively, send the list back to the supplier to complete.")}</p>
              </>
            ) : (
              <>
                <p className="text-[13.5px] text-ink-2">{L("כל הבדיקות עברו. האישור פותח לספק גישה לפורטל ושולח מייל ברוכים הבאים.", "All checks passed. Approving opens portal access and sends a welcome email.")}</p>
                {agreementNote && <p className="flex items-start gap-2 text-[13.5px] text-ink-2" data-testid="approve-agreement"><i className="dot dot-hollow mt-1.5 text-warn" />{agreementNote} — {L("אחרי האישור הספק ימתין לחתימה ויופעל כשכל הצדדים יחתמו.", "after approval the supplier waits for that signature and becomes active once every party has signed.")}</p>}
              </>
            )}
            <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
              {gaps.length > 0 ? <button type="button" className="btn" onClick={() => setApprove("return")}>{L("החזרה להשלמה", "Return for completion")}</button> : <button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button>}
              <SubmitButton variant={gaps.length ? "secondary" : "primary"}>{gaps.length ? L("לאשר בכל זאת", "Approve anyway") : L("אישור ושליחת מייל", "Approve & send email")}</SubmitButton>
            </div>
          </ActionForm>
        )}
      </Modal>
      <ModalButton label={L("החזרה להשלמה", "Return for completion")} title={L("החזרה לספק להשלמה", "Return to supplier for completion")}>
        {reasonForm("changes", L("שליחה לספק", "Send to supplier"), returnHint, "primary", gaps.join("\n"))}
      </ModalButton>
      <ModalButton label={L("דחייה", "Reject")} title={L("דחיית בקשת הספק", "Reject supplier application")} variant="danger">
        {reasonForm("reject", L("דחייה והעברה לארכיון", "Reject & archive"), L("סיבת הדחייה (פנימית, הספק מקבל הודעה כללית)", "Rejection reason (internal; the supplier gets a generic notice)"), "danger")}
      </ModalButton>
    </div>
  );
}

// ───────── edit details ─────────
export type SupplierEdit = Record<string, string>;
export function EditSupplier({ s, owners, cats, depts, entities }: { s: SupplierEdit; owners: Opt[]; cats: Opt[]; depts: Opt[]; entities: Opt[] }) {
  const { L } = useI18n();
  const { bind, v } = useVals(s);
  const I = (k: string, label: string, type = "text", ltr = false) => (
    <label className="block" key={k}><span className="lbl">{label}</span><input {...bind(k)} type={type} className={`inp ${ltr ? "ltr" : ""}`} /></label>
  );
  const S = (k: string, label: string, opts: Opt[], empty = true) => (
    <label className="block" key={k}><span className="lbl">{label}</span><select {...bind(k)} className="sel">{empty && <option value="">—</option>}{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
  );
  return (
    <ModalButton label={L("עריכת פרטים", "Edit details")} title={L("עריכת פרטי ספק", "Edit supplier details")} size="sm" wide>
      {(close) => (
        <ActionForm action={updateSupplierAction} onDone={close} className="space-y-3">
          {(st) => {
            const e = st.fieldErrors ?? {};
            const W = (node: React.ReactNode, k: string) => <div key={k}>{node}<Err e={e} k={k} /></div>;
            return (
              <>
                <input type="hidden" name="id" value={s.id} />
                {dupsOf(st) && <DupList dups={dupsOf(st)!} />}
                <div className="grid gap-3 sm:grid-cols-2">
                  {W(I("name", L("שם הספק", "Supplier name")), "name")}
                  {W(S("entityType", L("סוג ישות", "Entity type"), entities, false), "entityType")}
                  {W(I("legalId", v.entityType === "foreign" ? L("מספר רישום / EIN", "Registration no.") : L("ח.פ / ע.מ", "Company ID"), "text", true), "legalId")}
                  {W(I("taxFileNo", L("תיק ניכויים", "Withholding file no."), "text", true), "taxFileNo")}
                  {S("category", L("קטגוריה", "Category"), cats)}
                  {S("department", L("מחלקה", "Department"), depts)}
                  {S("ownerId", L("אחראי", "Owner"), owners)}
                  {I("contactName", L("איש קשר ראשי", "Primary contact"))}
                  {W(I("email", L("אימייל", "Email"), "email", true), "email")}
                  {W(I("phone", L("טלפון", "Phone"), "text", true), "phone")}
                  <div className="sm:col-span-2">{I("address", L("כתובת", "Address"))}</div>
                  {S("currency", L("מטבע", "Currency"), [{ value: "ILS", label: "ILS" }, { value: "USD", label: "USD" }, { value: "EUR", label: "EUR" }], false)}
                  {W(S("paymentTerms", L("תנאי תשלום", "Payment terms"), [0, 15, 30, 45, 60, 90].map((n) => ({ value: String(n), label: L(termsLabel(n, "he"), termsLabel(n, "en")) })), false), "paymentTerms")}
                  {W(I("withholdingRate", L("שיעור ניכוי במקור %", "Withholding rate %"), "number", true), "withholdingRate")}
                  {I("withholdingUntil", L("אישור ניכוי בתוקף עד", "Withholding certificate valid until"), "date", true)}
                </div>
                <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
              </>
            );
          }}
        </ActionForm>
      )}
    </ModalButton>
  );
}

// ───────── contacts ─────────
export function ContactModal({ id, c, label, variant = "secondary" }: { id: string; c?: { id: string; name: string; role: string; email: string; phone: string; isPrimary: boolean; notify: boolean }; label: React.ReactNode; variant?: "secondary" | "ghost" }) {
  const { L } = useI18n();
  const { bind } = useVals({ name: c?.name ?? "", role: c?.role ?? "", email: c?.email ?? "", phone: c?.phone ?? "" });
  const [primary, setPrimary] = useState(c?.isPrimary ?? false);
  const [nt, setNt] = useState(c?.notify ?? true);
  return (
    <ModalButton label={label} title={c ? L("עריכת איש קשר", "Edit contact") : L("איש קשר חדש", "New contact")} size="sm" variant={variant}>
      {(close) => (
        <ActionForm action={saveContactAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />{c && <input type="hidden" name="contactId" value={c.id} />}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("שם", "Name")} *</span><input {...bind("name")} className="inp" required /><Err e={st.fieldErrors} k="name" /></label>
                <label className="block"><span className="lbl">{L("תפקיד", "Role")}</span><input {...bind("role")} className="inp" placeholder={L("הנהלת חשבונות", "Billing")} /></label>
                <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input {...bind("email")} type="email" className="inp ltr" /><Err e={st.fieldErrors} k="email" /></label>
                <label className="block"><span className="lbl">{L("טלפון", "Phone")}</span><input {...bind("phone")} className="inp ltr" /><Err e={st.fieldErrors} k="phone" /></label>
              </div>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="isPrimary" className="chk" checked={primary} onChange={(e) => setPrimary(e.target.checked)} />{L("איש קשר ראשי", "Primary contact")}</label>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="notify" className="chk" checked={nt} onChange={(e) => setNt(e.target.checked)} />{L("מקבל הודעות תשלום", "Receives payment notices")}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

// ───────── bank change ─────────
export function BankChange({ id, foreign, needPassword, holder }: { id: string; foreign: boolean; needPassword: boolean; holder: string }) {
  const { L } = useI18n();
  const { bind } = useVals({ bankName: "", branch: "", accountNumber: "", iban: "", swift: "", holderName: holder, reason: "", password: "" });
  return (
    <ModalButton label={L("שינוי חשבון בנק", "Change bank account")} title={L("שינוי חשבון בנק", "Change bank account")} size="sm" wide>
      {(close) => (
        <ActionForm action={bankChangeAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              {dupsOf(st) && <DupList dups={dupsOf(st)!} />}
              <div className="notice notice-warn">{L("החשבון החדש נשמר כ״ממתין לאימות״ ונפתחת חריגת שינוי בנק. אימות יבוצע על ידי משתמש אחר (בקרה כפולה) — עד אז התשלומים לספק חסומים.", "The new account is saved as pending and a bank-change exception is opened. Another user must verify it (dual control) — until then payments are blocked.")}</div>
              <div className="grid gap-3 sm:grid-cols-2">
                {foreign ? (
                  <label className="block"><span className="lbl">{L("שם הבנק", "Bank name")} *</span><input {...bind("bankName")} className="inp" /><Err e={st.fieldErrors} k="bankName" /></label>
                ) : (
                  <label className="block"><span className="lbl">{L("בנק", "Bank")} *</span><select {...bind("bankName")} className="sel"><option value="">—</option>{IL_BANKS.map((b) => <option key={b}>{b}</option>)}</select><Err e={st.fieldErrors} k="bankName" /></label>
                )}
                {foreign ? (
                  <label className="block"><span className="lbl">IBAN *</span><input {...bind("iban")} className="inp ltr" /><Err e={st.fieldErrors} k="iban" /></label>
                ) : (
                  <label className="block"><span className="lbl">{L("סניף", "Branch")} *</span><input {...bind("branch")} className="inp ltr" inputMode="numeric" /><Err e={st.fieldErrors} k="branch" /></label>
                )}
                {foreign ? (
                  <label className="block"><span className="lbl">SWIFT</span><input {...bind("swift")} className="inp ltr" /></label>
                ) : (
                  <label className="block"><span className="lbl">{L("מספר חשבון", "Account number")} *</span><input {...bind("accountNumber")} className="inp ltr" inputMode="numeric" /><Err e={st.fieldErrors} k="accountNumber" /></label>
                )}
                <label className="block"><span className="lbl">{L("שם בעל החשבון", "Account holder")} *</span><input {...bind("holderName")} className="inp" /><Err e={st.fieldErrors} k="holderName" /></label>
                <label className="block sm:col-span-2"><span className="lbl">{L("סיבה / מקור הבקשה", "Reason / source of request")} *</span><input {...bind("reason")} className="inp" placeholder={L("לדוגמה: מכתב מהספק מ־12.11, אומת טלפונית", "e.g. letter from supplier dated 12.11")} /><Err e={st.fieldErrors} k="reason" /></label>
              </div>
              <div><span className="lbl">{L("אישור בעלות חשבון (מומלץ)", "Account ownership confirmation (recommended)")}</span><FileDrop name="file" /></div>
              {needPassword && (
                <label className="block"><span className="lbl">{L("סיסמה — אימות מחדש לפעולה רגישה", "Password — re-authenticate for a sensitive action")} *</span><input {...bind("password")} type="password" className="inp ltr" autoComplete="current-password" /><Err e={st.fieldErrors} k="password" /></label>
              )}
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה כממתין לאימות", "Save as pending verification")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

// ───────── documents ─────────
/** Internal check of a certificate the supplier uploaded from the portal. */
export function ReviewDoc({ id, docId }: { id: string; docId: string }) {
  const { L } = useI18n();
  return (
    <span className="inline-flex items-center gap-1.5" data-testid="review-doc">
      <ActionButton action={reviewDocAction} fields={{ id, docId, decision: "approve" }} size="sm" variant="ok" confirm={L("לאשר את המסמך? הוא יחליף את הגרסה הקודמת.", "Approve this document? It will replace the previous version.")}>{L("אישור", "Approve")}</ActionButton>
      <ModalButton label={L("דחייה", "Reject")} title={L("דחיית מסמך", "Reject document")} size="sm" variant="danger">
        {(close) => (
          <ActionForm action={reviewDocAction as FormAction} onDone={close} className="space-y-3">
            {(st) => (
              <>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="docId" value={docId} /><input type="hidden" name="decision" value="reject" />
                <label className="block"><span className="lbl">{L("נימוק (נשלח לספק)", "Reason (sent to the supplier)")}</span>
                  <textarea name="reason" className="txt" required minLength={3} rows={3} autoFocus /><Err e={st.fieldErrors} k="reason" /></label>
                <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton variant="danger">{L("דחייה", "Reject")}</SubmitButton></div>
              </>
            )}
          </ActionForm>
        )}
      </ModalButton>
    </span>
  );
}

export function UploadDoc({ id, types, replace, label, variant = "secondary" }: { id: string; types: Opt[]; replace?: { id: string; name: string; validUntil: string }; label: React.ReactNode; variant?: "secondary" | "ghost" | "primary" }) {
  const { L } = useI18n();
  const { bind } = useVals({ type: "", name: "", validUntil: replace?.validUntil ?? "" });
  return (
    <ModalButton label={label} title={replace ? L(`גרסה חדשה · ${replace.name}`, `New version · ${replace.name}`) : L("העלאת מסמך", "Upload document")} size="sm" variant={variant}>
      {(close) => (
        <ActionForm action={uploadDocAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />{replace && <input type="hidden" name="replaceId" value={replace.id} />}
              {!replace && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="lbl">{L("סוג מסמך", "Document type")} *</span><select {...bind("type")} className="sel" required><option value="">—</option>{types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select><Err e={st.fieldErrors} k="type" /></label>
                  <label className="block"><span className="lbl">{L("שם (אופציונלי)", "Name (optional)")}</span><input {...bind("name")} className="inp" /></label>
                </div>
              )}
              <label className="block"><span className="lbl">{L("בתוקף עד", "Valid until")}</span><input {...bind("validUntil")} type="date" className="inp ltr" /></label>
              {!replace && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="required" className="chk" />{L("מסמך חובה (פקיעה חוסמת תשלום)", "Required document (expiry blocks payment)")}</label>}
              <FileDrop name="file" required /><Err e={st.fieldErrors} k="file" />
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("העלאה", "Upload")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function RequestDoc({ id, types, paymentId, label, variant = "secondary", defaultType = "", period = "" }: { id: string; types: Opt[]; paymentId?: string; label: React.ReactNode; variant?: "secondary" | "ghost" | "primary"; defaultType?: string; period?: string }) {
  const { L } = useI18n();
  const { bind } = useVals({ type: defaultType, period, note: "" });
  return (
    <ModalButton label={label} title={L("בקשת מסמך מהספק", "Request a document from the supplier")} size="sm" variant={variant}>
      {(close) => (
        <ActionForm action={requestDocAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />{paymentId && <input type="hidden" name="paymentId" value={paymentId} />}
              <label className="block"><span className="lbl">{L("סוג מסמך", "Document type")} *</span><select {...bind("type")} className="sel" required><option value="">—</option>{types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select><Err e={st.fieldErrors} k="type" /></label>
              <label className="block"><span className="lbl">{L("לאיזו תקופה (רשות)", "For which period (optional)")}</span><input {...bind("period")} type="month" className="inp ltr" /></label>
              <label className="block"><span className="lbl">{L("הערה לספק", "Note to supplier")}</span><textarea {...bind("note")} className="txt" rows={3} /></label>
              <p className="hint">{L("הספק יקבל מייל עם קישור אישי להעלאה, בלי צורך בכניסה לפורטל.", "The supplier gets an email with a personal upload link — no portal login needed.")}</p>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שליחת בקשה", "Send request")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

// ───────── budgets ─────────
export function OpenBudget({ id, clients, month }: { id: string; clients: Opt[]; month: string }) {
  const { L } = useI18n();
  const { bind } = useVals({ clientId: "", project: "", month, amount: "" });
  return (
    <ModalButton label={L("פתיחת תקציב", "Open budget")} title={L("פתיחת תקציב פרויקט לספק", "Open a project budget for the supplier")} size="sm" variant="primary">
      {(close) => (
        <ActionForm action={openBudgetAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <label className="block"><span className="lbl">{L("לקוח (אופציונלי)", "Client (optional)")}</span><select {...bind("clientId")} className="sel"><option value="">{L("ללא לקוח · עלות פנימית", "No client · internal cost")}</option>{clients.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
              <label className="block"><span className="lbl">{L("שם הפרויקט", "Project name")} *</span><input {...bind("project")} className="inp" required /><Err e={st.fieldErrors} k="project" /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("חודש", "Month")} *</span><input {...bind("month")} type="month" className="inp ltr" required /><Err e={st.fieldErrors} k="month" /></label>
                <label className="block"><span className="lbl">{L("תקציב", "Budget")} *</span><input {...bind("amount")} type="number" min="1" step="any" className="inp ltr" required /><Err e={st.fieldErrors} k="amount" /></label>
              </div>
              <p className="hint">{L("כשהבקרה פעילה, הספק יוכל להגיש דרישת תשלום רק מול תקציב פתוח, ועד היתרה.", "When control is on, the supplier can only submit against an open budget, up to its remainder.")}</p>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("פתיחה", "Open")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

// ───────── recurring ─────────
export function RecurringModal({ id, r, currency, month, label, variant = "secondary" }: { id: string; r?: { id: string; name: string; amount: number; currency: string; dayOfMonth: number; startMonth: string; endMonth: string | null }; currency: string; month: string; label: React.ReactNode; variant?: "secondary" | "ghost" | "primary" }) {
  const { L } = useI18n();
  const { bind } = useVals({ name: r?.name ?? "", amount: r ? String(r.amount) : "", currency: r?.currency ?? currency, dayOfMonth: String(r?.dayOfMonth ?? 1), startMonth: r?.startMonth ?? month, endMonth: r?.endMonth ?? "" });
  return (
    <ModalButton label={label} title={r ? L("עריכת התחייבות חוזרת", "Edit recurring commitment") : L("התחייבות חוזרת חדשה", "New recurring commitment")} size="sm" variant={variant}>
      {(close) => (
        <ActionForm action={saveRecurringAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />{r && <input type="hidden" name="recId" value={r.id} />}
              <label className="block"><span className="lbl">{L("שם", "Name")} *</span><input {...bind("name")} className="inp" placeholder={L("ריטיינר חודשי", "Monthly retainer")} /><Err e={st.fieldErrors} k="name" /></label>
              <div className="grid grid-cols-3 gap-3">
                <label className="block"><span className="lbl">{L("סכום", "Amount")} *</span><input {...bind("amount")} type="number" step="any" className="inp ltr" /><Err e={st.fieldErrors} k="amount" /></label>
                <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span><select {...bind("currency")} className="sel"><option>ILS</option><option>USD</option><option>EUR</option></select></label>
                <label className="block"><span className="lbl">{L("יום בחודש", "Day of month")}</span><input {...bind("dayOfMonth")} type="number" min="1" max="28" className="inp ltr" /><Err e={st.fieldErrors} k="dayOfMonth" /></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("מחודש", "From month")} *</span><input {...bind("startMonth")} type="month" className="inp ltr" /><Err e={st.fieldErrors} k="startMonth" /></label>
                <label className="block"><span className="lbl">{L("עד חודש (אופציונלי)", "To month (optional)")}</span><input {...bind("endMonth")} type="month" className="inp ltr" /><Err e={st.fieldErrors} k="endMonth" /></label>
              </div>
              <p className="hint">{L("כל חודש נוצרת דרישת תשלום צפויה; מה שלא הוגש מופיע כפער.", "Each month an expected payment request is created; anything not submitted shows as a gap.")}</p>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

// ───────── notes ─────────
export function NoteForm({ id }: { id: string }) {
  const { L } = useI18n();
  const [t, setT] = useState("");
  return (
    <ActionForm action={addNoteAction as FormAction} onDone={() => setT("")} className="space-y-2">
      {(st) => (
        <>
          <input type="hidden" name="id" value={id} />
          <textarea name="text" className="txt" rows={3} value={t} onChange={(e) => setT(e.target.value)} placeholder={L("הערה פנימית — לא גלויה לספק", "Internal note — not visible to the supplier")} />
          <Err e={st.fieldErrors} k="text" />
          <div className="flex justify-end"><SubmitButton disabled={!t.trim()}>{L("הוספת הערה", "Add note")}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
