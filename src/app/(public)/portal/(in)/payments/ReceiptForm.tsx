"use client";
import { ModalButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../../_components/PForm";
import { uploadPaymentReceipt } from "../actions";

export function ReceiptButton({ paymentId, number, amount, currency }: { paymentId: string; number: string; amount: number; currency: string }) {
  const { L } = useI18n();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <ModalButton size="sm" variant="primary" label={L("העלאת קבלה", "Upload receipt")} title={`${L("העלאת חשבונית מס / קבלה", "Upload tax invoice / receipt")} · ${number}`}>
      {(close) => (
        <PForm action={uploadPaymentReceipt} onDone={close} className="space-y-3">
          {(s) => (
            <>
              <p className="text-[13px] text-ink-2">{L("להשלמת הרישום בהנהלת החשבונות נדרשת חשבונית מס או קבלה עבור התשלום.", "To complete the bookkeeping, a tax invoice or receipt for this payment is required.")}</p>
              <input type="hidden" name="paymentId" value={paymentId} />
              <label className="block"><span className="lbl">{L("סוג המסמך", "Document type")}</span>
                <select name="type" className="sel" defaultValue="tax_invoice_receipt">
                  <option value="tax_invoice_receipt">{L("חשבונית מס / קבלה", "Tax invoice / receipt")}</option>
                  <option value="receipt">{L("קבלה", "Receipt")}</option>
                  <option value="tax_invoice">{L("חשבונית מס", "Tax invoice")}</option>
                </select></label>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block"><span className="lbl">{L("מספר מסמך", "Document no.")}</span><input name="docNo" className="inp ltr" required maxLength={40} />{s.fieldErrors?.docNo && <div className="err">{s.fieldErrors.docNo}</div>}</label>
                <label className="block"><span className="lbl">{L("תאריך", "Date")}</span><input name="docDate" type="date" className="inp ltr" defaultValue={today} required />{s.fieldErrors?.docDate && <div className="err">{s.fieldErrors.docDate}</div>}</label>
                <label className="block"><span className="lbl">{L("סכום", "Amount")} ({currency})</span><input name="amount" inputMode="decimal" className="inp ltr num" defaultValue={amount.toFixed(2)} required />{s.fieldErrors?.amount && <div className="err">{s.fieldErrors.amount}</div>}</label>
              </div>
              <div><FileDrop name="file" required />{s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}</div>
              {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><PSubmit pending={s.pending}>{L("שליחה", "Submit")}</PSubmit></div>
            </>
          )}
        </PForm>
      )}
    </ModalButton>
  );
}
