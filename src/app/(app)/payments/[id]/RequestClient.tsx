"use client";
import { useState } from "react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton, FileDrop } from "@/components/ui/client";
import type { ActionResult } from "@/lib/action";
import { decideAction, messageAction, resubmitInternalAction } from "../actions";
import { ApproveButton, type Warn } from "../ApproveConfirm";

type FormAction = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

/** Approve with optional comment. */
export function ApproveForm({ id, label, disabled }: { id: string; label: string; disabled?: boolean }) {
  const { L } = useI18n();
  return (
    <ActionForm action={decideAction} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" value="approved" />
      <textarea name="comment" className="txt" rows={2} placeholder={L("הערה לאישור (רשות)", "Approval note (optional)")} disabled={disabled} />
      <SubmitButton variant="ok" size="lg" className="w-full" disabled={disabled}>{label}</SubmitButton>
    </ActionForm>
  );
}

/** Reject / return for changes — the reason is mandatory and goes to whoever fixes the request (supplier or the staff member who entered it). */
export function ReasonDecision({ id, decision, label, title, body, variant, size, className, to }: { id: string; decision: "rejected" | "changes"; label: string; title: string; body: string; variant?: "secondary" | "danger" | "ghost"; size?: "sm" | "lg"; className?: string; to?: string | null }) {
  const { L } = useI18n();
  return (
    <ModalButton label={label} title={title} variant={variant ?? (decision === "rejected" ? "danger" : "ghost")} size={size} className={className}>
      {(close) => (
        <ActionForm action={decideAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="decision" value={decision} />
              <p className="text-[13px] text-ink-2">{body}</p>
              <label className="block">
                <span className="lbl">{to ? L(`נימוק — נשלח אל ${to} ונשמר ביומן הביקורת (חובה)`, `Reason — sent to ${to} and stored in the audit log (required)`) : L("נימוק — נשלח לספק ונשמר ביומן הביקורת (חובה)", "Reason — sent to the supplier and stored in the audit log (required)")}</span>
                <textarea name="comment" className="txt" rows={3} required aria-invalid={!!st.fieldErrors?.comment} />
                {st.fieldErrors?.comment && <div className="err">{st.fieldErrors.comment}</div>}
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button>
                <SubmitButton variant={decision === "rejected" ? "danger" : "primary"}>{decision === "rejected" ? L("דחיית הדרישה", "Reject request") : L("החזרה לתיקון", "Return for changes")}</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Admin-only override of a blocking check, with a mandatory documented note. */
export function OverrideForm({ id }: { id: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("אישור חריג (מנהל המערכת)", "Override approve (admin)")} title={L("אישור חריג מתועד", "Documented override approval")} variant="danger" size="sm">
      {(close) => (
        <ActionForm action={decideAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="decision" value="approved" />
              <input type="hidden" name="override" value="1" />
              <div className="notice notice-warn">{L("הדרישה נושאת בדיקה חוסמת. אישור חריג נרשם ביומן הביקורת עם הנימוק ושמך.", "The request carries a blocking check. An override is recorded in the audit log with your note and name.")}</div>
              <label className="block"><span className="lbl">{L("נימוק לאישור החריג (חובה)", "Override justification (required)")}</span><textarea name="comment" className="txt" rows={3} aria-invalid={!!st.fieldErrors?.comment} />{st.fieldErrors?.comment && <div className="err">{st.fieldErrors.comment}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button><SubmitButton variant="danger">{L("אישור חריג", "Override & approve")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Generic "action with a mandatory reason" (cancel, hold). */
export function ReasonAction({ action, id, label, title, body, confirm, variant = "secondary", danger }: { action: FormAction; id: string; label: string; title: string; body: string; confirm: string; variant?: "secondary" | "ghost" | "danger"; danger?: boolean }) {
  const { L } = useI18n();
  return (
    <ModalButton label={label} title={title} variant={variant} size="sm">
      {(close) => (
        <ActionForm action={action} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <p className="text-[13px] text-ink-2">{body}</p>
              <label className="block"><span className="lbl">{L("נימוק (חובה)", "Reason (required)")}</span><textarea name="reason" className="txt" rows={2} aria-invalid={!!st.fieldErrors?.reason} />{st.fieldErrors?.reason && <div className="err">{st.fieldErrors.reason}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button><SubmitButton variant={danger ? "danger" : "primary"}>{confirm}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

type Msg = { id: string; channel: string; who: string; initials: string; role: string; when: string; text: string; fromSupplier: boolean };

export function Thread({ id, messages, canWrite, supplierName, initial = "supplier" }: { id: string; messages: Msg[]; canWrite: boolean; supplierName: string; initial?: "supplier" | "internal" }) {
  const { L } = useI18n();
  const [ch, setCh] = useState<"supplier" | "internal">(initial);
  const list = messages.filter((m) => m.channel === ch);
  return (
    <div>
      <div className="seg mb-3">
        <button type="button" aria-pressed={ch === "supplier"} onClick={() => setCh("supplier")}>{L("מול הספק", "With supplier")} <span className="ms-1 num text-ink-3">{messages.filter((m) => m.channel === "supplier").length}</span></button>
        <button type="button" aria-pressed={ch === "internal"} onClick={() => setCh("internal")}>{L("פנימי", "Internal")} <span className="ms-1 num text-ink-3">{messages.filter((m) => m.channel === "internal").length}</span></button>
      </div>
      {list.length === 0 ? (
        <div className="py-4 text-[13px] text-ink-3">{ch === "supplier" ? L(`אין עדיין הודעות מול ${supplierName}.`, `No messages with ${supplierName} yet.`) : L("אין הערות פנימיות.", "No internal notes.")}</div>
      ) : (
        <ul className="mb-3 space-y-3">
          {list.map((m) => (
            <li key={m.id} className="flex gap-2.5">
              <span className={clsx("avatar", m.fromSupplier && "bg-warn-bg text-warn-ink")}>{m.initials}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px]"><span className="font-medium text-ink">{m.who}</span><span className="text-ink-3">{m.role}</span><span className="text-ink-3">· {m.when}</span></div>
                <div dir="auto" className="mt-0.5 whitespace-pre-wrap text-start text-[13.5px] text-ink-2">{m.text}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <ActionForm action={messageAction} reset className="flex items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="channel" value={ch} />
          <textarea name="text" className="txt min-h-[40px] flex-1" rows={1} placeholder={ch === "supplier" ? L("הודעה לספק — נשלחת באימייל ומופיעה בפורטל", "Message to the supplier — emailed and shown in the portal") : L("הערה פנימית — אינה נראית לספק", "Internal note — not visible to the supplier")} />
          <SubmitButton size="sm">{L("שליחה", "Send")}</SubmitButton>
        </ActionForm>
      )}
      <div className="mt-2 text-[12px] text-ink-3">{L("הודעות ״מול הספק״ נשלחות באימייל ומופיעות בפורטל. הערות פנימיות נראות לצוות בלבד.", "\"With supplier\" messages are emailed and shown in the portal. Internal notes are visible to the team only.")}</div>
    </div>
  );
}

/** Phone only: the decision stays in reach — a sticky bar with approve · return for changes · reject. */
export function MobileDecisionBar({ id, number, warnings, approveDisabled, changes, reject }: {
  id: string; number: string; warnings: Warn[]; approveDisabled: boolean;
  changes: { title: string; body: string; to: string | null }; reject: { title: string; body: string };
}) {
  const { L } = useI18n();
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[var(--surface)] px-3 py-2.5 shadow-[0_-4px_16px_rgba(0,0,0,.12)] md:hidden" style={{ paddingBottom: "calc(10px + env(safe-area-inset-bottom, 0px))" }}>
      <div className="grid grid-cols-3 gap-2">
        <ApproveButton id={id} number={number} warnings={warnings} disabled={approveDisabled} className="w-full" />
        <ReasonDecision id={id} decision="changes" label={L("החזרה לתיקון", "Return for changes")} title={changes.title} body={changes.body} to={changes.to} className="w-full px-1" />
        <ReasonDecision id={id} decision="rejected" label={L("דחייה", "Reject")} title={reject.title} body={reject.body} className="w-full" />
      </div>
    </div>
  );
}

type Opt = { v: string; l: string };

/** An internally entered request returned for changes: the person who entered it edits it and resubmits (fresh checks and chain). */
export function ResubmitInternalForm({ id, values, months, budgets, budgetOn, vatRate, noVat, currency }: {
  id: string; values: { invoiceNumber: string; billingMonth: string; amountBeforeVat: number; vatAmount: number; description: string; budgetId: string };
  months: Opt[]; budgets: Opt[]; budgetOn: boolean; vatRate: number; noVat: boolean; currency: string;
}) {
  const { L } = useI18n();
  const calc = (amount: number) => (noVat ? 0 : Math.round(amount * vatRate) / 100);
  const [before, setBefore] = useState(String(values.amountBeforeVat));
  // as on /payments/new: VAT follows the amount until the user types a VAT figure of their own. A stored VAT that
  // already differs from the rate was such an override, so it stays until "Compute" is pressed.
  // (within the same 0.6-point tolerance the server's VAT-rate check allows, so a VAT rounded to whole shekels still follows)
  const [vatTouched, setVatTouched] = useState(!noVat && values.amountBeforeVat > 0 && Math.abs((values.vatAmount / values.amountBeforeVat) * 100 - vatRate) > 0.6);
  const [vat, setVat] = useState(String(values.vatAmount));
  const [sent, setSent] = useState(false);
  const b = Number(before.replace(/,/g, "")) || 0;
  const v = noVat ? 0 : vatTouched ? Number(vat.replace(/,/g, "")) || 0 : calc(b);
  const sym = currency === "USD" ? "$" : "₪";
  return (
    <ModalButton label={sent ? L("נשלח…", "Sent…") : L("עריכה והגשה מחדש", "Edit & resubmit")} title={L("עריכה והגשה מחדש", "Edit & resubmit")} variant="primary" wide disabled={sent}>
      {(close) => (
        <ActionForm action={resubmitInternalAction} onDone={() => { setSent(true); close(); }} reset={false} className="space-y-4">
          {(st) => {
            const fe = st.fieldErrors ?? {};
            const Err = ({ k }: { k: string }) => (fe[k] ? <div className="err">{fe[k]}</div> : null);
            return (
              <>
                <input type="hidden" name="id" value={id} />
                <p className="text-[13px] text-ink-2">{L("בהגשה החוזרת הדרישה נבדקת מחדש ומקבלת שרשרת אישורים חדשה. אפשר לצרף קובץ חשבונית מתוקן.", "On resubmission the request is checked again and gets a fresh approval chain. You can attach a corrected invoice file.")}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block"><span className="lbl">{L("מספר חשבונית", "Invoice number")} *</span><input name="invoiceNumber" className="inp ltr" defaultValue={values.invoiceNumber} required aria-invalid={!!fe.invoiceNumber} /><Err k="invoiceNumber" /></label>
                  <label className="block"><span className="lbl">{L("חודש חיוב", "Billing month")} *</span>
                    <select name="billingMonth" className="sel" defaultValue={values.billingMonth} aria-invalid={!!fe.billingMonth}>{months.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</select><Err k="billingMonth" />
                  </label>
                  <label className="block"><span className="lbl">{L("סכום לפני מע״מ", "Amount before VAT")} *</span><input name="amountBeforeVat" inputMode="decimal" className="inp num ltr" value={before} onChange={(e) => setBefore(e.target.value)} aria-invalid={!!fe.amountBeforeVat} /><Err k="amountBeforeVat" /></label>
                  <label className="block"><span className="lbl">{L("מע״מ", "VAT")}{noVat ? ` · ${L("פטור", "exempt")}` : ` · ${vatRate}%`}</span>
                    <div className="flex gap-2"><input name="vatAmount" inputMode="decimal" className="inp num ltr min-w-0 flex-1" value={vatTouched ? vat : String(v)} onChange={(e) => { setVatTouched(true); setVat(e.target.value); }} disabled={noVat} aria-invalid={!!fe.vatAmount} />
                      {!noVat && vatTouched && <button type="button" className="btn btn-sm shrink-0 self-center" onClick={() => setVatTouched(false)}>{L("חישוב לפי השיעור", "Compute at rate")}</button>}</div>
                    {fe.vatAmount ? <Err k="vatAmount" /> : vatTouched && !noVat && b > 0 && Math.abs((v / b) * 100 - vatRate) > 0.6 ? <div className="hint text-warn-ink">{L(`שיעור מע״מ ${((v / b) * 100).toFixed(1)}% שונה מ־${vatRate}% — תסומן אזהרה`, `VAT rate ${((v / b) * 100).toFixed(1)}% differs from ${vatRate}% — will be flagged`)}</div> : null}
                  </label>
                  {budgetOn && (
                    <label className="block sm:col-span-2"><span className="lbl">{L("פרויקט ותקציב", "Project budget")}</span>
                      <select name="budgetId" className="sel" defaultValue={values.budgetId} aria-invalid={!!fe.budgetId}><option value="">{L("בחירת תקציב…", "Choose a budget…")}</option>{budgets.map((x) => <option key={x.v} value={x.v}>{x.l}</option>)}</select><Err k="budgetId" />
                    </label>
                  )}
                  <div className="sm:col-span-2"><span className="lbl">{L("סה״כ", "Total")}</span><div className="inp num ltr flex items-center bg-fill">{sym}{(Math.round((b + v) * 100) / 100).toLocaleString("en-US")}</div></div>
                  <label className="block sm:col-span-2"><span className="lbl">{L("תיאור", "Description")}</span><textarea name="description" className="txt" rows={2} defaultValue={values.description} /></label>
                  <div className="sm:col-span-2"><span className="lbl">{L("קובץ חשבונית מתוקן (רשות)", "Corrected invoice file (optional)")}</span><FileDrop name="file" /><Err k="file" /></div>
                </div>
                {!st.ok && st.error && <div className="notice notice-bad">{st.error}</div>}
                <div className="flex justify-end gap-2 border-t border-line pt-3">
                  <button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button>
                  <SubmitButton>{L("הגשה מחדש", "Resubmit")}</SubmitButton>
                </div>
              </>
            );
          }}
        </ActionForm>
      )}
    </ModalButton>
  );
}
