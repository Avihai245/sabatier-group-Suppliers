"use client";
import { useRouter } from "next/navigation";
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
          <label className="block"><span className="lbl">{L("שם האצווה", "Batch name")}</span><input name="name" className="inp" defaultValue={name} disabled={!editable} aria-invalid={!!st.fieldErrors?.name} />{st.fieldErrors?.name && <div className="err">{st.fieldErrors.name}</div>}</label>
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
    <ModalButton label={L("סימון האצווה כשולמה", "Mark batch paid")} title={`${L("סימון תשלום", "Record payment")} · ${title}`} variant="ok">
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
              <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button><SubmitButton variant="ok">{L("אישור וסימון כשולם", "Confirm & mark paid")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Downloads the bank file; the server marks the batch exported, so the page refreshes to show the new status and next step. */
export function ExportFileLink({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <a className="btn" href={href} download onClick={() => { setTimeout(() => router.refresh(), 900); setTimeout(() => router.refresh(), 2500); }}>{children}</a>
  );
}

export type PreviewRow = { payee: string; bank: string; branch: string; account: string; amount: string };

/** A readable preview of what goes to the bank — one row per transfer — instead of the raw fixed-width file. */
export function FilePreviewButton({ label, title, rows, total, note }: { label: string; title: string; rows: PreviewRow[]; total: string; note: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={label} title={title} variant="ghost" size="sm" wide>
      {(close) => (
        <div className="space-y-3">
          <p className="text-[12.5px] text-ink-3">{note}</p>
          <div className="scroll-x rounded-lg border border-line">
            <table className="tbl">
              <thead><tr><th>{L("מוטב", "Payee")}</th><th>{L("בנק", "Bank")}</th><th>{L("סניף", "Branch")}</th><th>{L("חשבון", "Account")}</th><th className="text-end">{L("סכום", "Amount")}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}><td className="font-medium">{r.payee}</td><td className="text-ink-2">{r.bank}</td><td className="num">{r.branch}</td><td className="num"><span className="ltr" dir="ltr">{r.account}</span></td><td className="num text-end">{r.amount}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4} className="font-medium">{rows.length === 1 ? L("העברה אחת", "1 transfer") : L(`${rows.length} העברות`, `${rows.length} transfers`)}</td><td className="num text-end font-semibold">{total}</td></tr></tfoot>
            </table>
          </div>
          <div className="flex justify-end"><button type="button" className="btn" onClick={close}>{L("סגירה", "Close")}</button></div>
        </div>
      )}
    </ModalButton>
  );
}
