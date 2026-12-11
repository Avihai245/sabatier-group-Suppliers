"use client";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton, FileDrop } from "@/components/ui/client";
import { updateBatchAction, markBatchPaidAction } from "../actions";

export function BatchSettings({ id, name, executeDate, sourceAccount, accounts, editable }: { id: string; name: string; executeDate: string; sourceAccount: string; accounts: { v: string; l: string }[]; editable: boolean }) {
  const { L } = useI18n();
  return (
    <ActionForm action={updateBatchAction} className="space-y-3">
      {(st) => (
        <>
          <input type="hidden" name="id" value={id} />
          <label className="block"><span className="lbl">{L("שם המרוכז", "Batch name")}</span><input name="name" className="inp" defaultValue={name} disabled={!editable} aria-invalid={!!st.fieldErrors?.name} />{st.fieldErrors?.name && <div className="err">{st.fieldErrors.name}</div>}</label>
          <label className="block"><span className="lbl">{L("תאריך ביצוע", "Execution date")}</span><input type="date" name="executeDate" className="inp ltr" defaultValue={executeDate} disabled={!editable} aria-invalid={!!st.fieldErrors?.executeDate} />{st.fieldErrors?.executeDate && <div className="err">{st.fieldErrors.executeDate}</div>}</label>
          <label className="block"><span className="lbl">{L("חשבון מקור", "Source account")}</span>
            <select name="sourceAccount" className="sel" defaultValue={sourceAccount} disabled={!editable}><option value="">—</option>{accounts.map((a) => <option key={a.v} value={a.v}>{a.l}</option>)}</select>
            {st.fieldErrors?.sourceAccount && <div className="err">{st.fieldErrors.sourceAccount}</div>}
          </label>
          {editable && <SubmitButton size="sm">{L("שמירה", "Save")}</SubmitButton>}
        </>
      )}
    </ActionForm>
  );
}

export function BatchPayButton({ id, title, sum, count }: { id: string; title: string; sum: string; count: number }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("סימון המרוכז כשולם", "Mark batch paid")} title={`${L("סימון תשלום", "Record payment")} · ${title}`} variant="ok">
      {(close) => (
        <ActionForm action={markBatchPaidAction} onDone={close} className="space-y-4">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <p className="text-[13px] text-ink-2">{L(`${count} העברות · ${sum}. כל דרישה נבדקת בשרת (הפרדת סמכויות, חסימות תשלום), עוברת ל״שולם״ והספק מקבל הודעה ובקשה לחשבונית מס / קבלה.`, `${count} transfers · ${sum}. Each request is checked on the server (segregation of duties, payment blockers), moves to "Paid", and the supplier gets a notice and a tax invoice / receipt request.`)}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("תאריך תשלום", "Payment date")}</span><input type="date" name="date" className="inp ltr" defaultValue={new Date().toISOString().slice(0, 10)} max={new Date().toISOString().slice(0, 10)} /></label>
                <label className="block"><span className="lbl">{L("אסמכתת בנק", "Bank reference")} *</span><input name="reference" className="inp ltr" aria-invalid={!!st.fieldErrors?.reference} />{st.fieldErrors?.reference && <div className="err">{st.fieldErrors.reference}</div>}</label>
              </div>
              <div><span className="lbl">{L("אישור העברה", "Transfer confirmation")}</span><FileDrop name="proof" hint={L("PDF עד 10MB · רשות", "PDF up to 10MB · optional")} /></div>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="notify" defaultChecked className="chk" />{L("שליחת הודעת תשלום לספקים", "Send payment notice to suppliers")}</label>
              <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton variant="ok">{L("אישור וסימון כשולם", "Confirm & mark paid")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}
