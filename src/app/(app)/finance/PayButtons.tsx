"use client";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton, FileDrop } from "@/components/ui/client";
import { markPaidAction, markFailedAction } from "./actions";

/** "Mark paid" modal: date, amount (partial allowed for a single request), reference, transfer proof, notify supplier. */
export function PayButton({ ids, title, supplier, sum, remaining, currency, label, size = "sm", variant = "ok", disabled, onDone }: {
  ids: string[]; title: string; supplier: string; sum: string; remaining?: number; currency?: string; label?: string; size?: "sm" | "lg"; variant?: "ok" | "primary" | "secondary"; disabled?: boolean; onDone?: () => void;
}) {
  const { L } = useI18n();
  const single = ids.length === 1;
  return (
    <ModalButton label={label ?? L("סימון כשולם", "Mark paid")} title={`${L("סימון תשלום", "Record payment")} · ${title}`} size={size} variant={variant} disabled={disabled}>
      {(close) => (
        <ActionForm action={markPaidAction} onDone={() => { close(); onDone?.(); }} className="space-y-4">
          {(st) => (
            <>
              <input type="hidden" name="ids" value={ids.join(",")} />
              <p className="text-[13px] text-ink-2">{supplier} · <span className="num">{sum}</span>. {L("הסימון מעביר את הדרישות ל״שולם״, שולח הודעה לספקים ופותח דרישה לחשבונית מס / קבלה.", "Marking moves the requests to \"Paid\", notifies the suppliers and opens a tax invoice / receipt requirement.")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("תאריך תשלום", "Payment date")}</span><input type="date" name="date" className="inp ltr" defaultValue={new Date().toISOString().slice(0, 10)} max={new Date().toISOString().slice(0, 10)} aria-invalid={!!st.fieldErrors?.date} />{st.fieldErrors?.date && <div className="err">{st.fieldErrors.date}</div>}</label>
                {single ? (
                  <label className="block"><span className="lbl">{L("סכום שולם", "Amount paid")}{currency ? ` (${({ ILS: "₪", USD: "$", EUR: "€" } as Record<string, string>)[currency] ?? currency})` : ""}</span><input name="amount" inputMode="decimal" className="inp num ltr" defaultValue={remaining != null ? String(remaining) : ""} aria-invalid={!!st.fieldErrors?.amount} />
                    {st.fieldErrors?.amount ? <div className="err">{st.fieldErrors.amount}</div> : <div className="hint">{L("סכום נמוך מהיתרה = תשלום חלקי, הדרישה נשארת פתוחה עם יתרה", "Less than the balance = partial payment; the request stays open with the rest")}</div>}
                  </label>
                ) : (
                  <div><span className="lbl">{L("סכום", "Amount")}</span><div className="inp num flex items-center bg-fill">{sum}</div><div className="hint">{L("כל דרישה משולמת במלוא היתרה", "Each request is paid in full")}</div></div>
                )}
                <label className="block sm:col-span-2"><span className="lbl">{L("אסמכתת בנק", "Bank reference")} *</span><input name="reference" className="inp ltr" placeholder="884200" aria-invalid={!!st.fieldErrors?.reference} />{st.fieldErrors?.reference && <div className="err">{st.fieldErrors.reference}</div>}</label>
              </div>
              <div><span className="lbl">{L("אישור העברה", "Transfer confirmation")}</span><FileDrop name="proof" hint={L("PDF עד 10MB · רשות", "PDF up to 10MB · optional")} />{st.fieldErrors?.proof && <div className="err">{st.fieldErrors.proof}</div>}</div>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="notify" defaultChecked className="chk" />{L("שליחת הודעת תשלום לספקים", "Send payment notice to suppliers")}</label>
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button>
                <SubmitButton variant="ok">{L("אישור וסימון כשולם", "Confirm & mark paid")}</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function FailButton({ id, number }: { id: string; number: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("סימון ככשל", "Mark failed")} title={`${L("תשלום נכשל", "Payment failed")} · ${number}`} size="sm" variant="ghost">
      {(close) => (
        <ActionForm action={markFailedAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <p className="text-[13px] text-ink-2">{L("ההעברה תסומן ככושלת, תוצא מהאצווה ותיפתח חריגה לטיפול. אפשר להחזיר לתור לאחר תיקון.", "The transfer is marked failed, removed from its batch and an exception is opened. It can be re-queued after fixing.")}</p>
              <label className="block"><span className="lbl">{L("סיבת הכשל", "Failure reason")} *</span><textarea name="reason" className="txt" rows={2} aria-invalid={!!st.fieldErrors?.reason} placeholder={L("למשל: הבנק החזיר — חשבון סגור", "e.g. bank returned — account closed")} />{st.fieldErrors?.reason && <div className="err">{st.fieldErrors.reason}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button><SubmitButton variant="danger">{L("סימון ככשל", "Mark failed")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}
