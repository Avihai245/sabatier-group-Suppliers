"use client";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { ModalButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../../_components/PForm";
import { AmountGap } from "../../_components/AmountGap";
import { uploadPaymentReceipt, readReceiptFile } from "../actions";

/** Receipt upload for one payment. The amount defaults to the invoice's gross share (withholding included). */
export function ReceiptButton({ paymentId, number, gross, currency, invoiceNumber }: { paymentId: string; number: string; gross: number; currency: string; invoiceNumber: string }) {
  const { L } = useI18n();
  return (
    <ModalButton size="sm" variant="primary" label={L("העלאת קבלה", "Upload receipt")} title={`${L("העלאת חשבונית מס / קבלה", "Upload tax invoice / receipt")} · ${number}`}>
      {(close) => <ReceiptForm paymentId={paymentId} gross={gross} currency={currency} invoiceNumber={invoiceNumber} close={close} />}
    </ModalButton>
  );
}

function ReceiptForm({ paymentId, gross, currency, invoiceNumber, close }: { paymentId: string; gross: number; currency: string; invoiceNumber: string; close: () => void }) {
  const { L } = useI18n();
  const today = new Date().toISOString().slice(0, 10);
  const [v, setV] = useState({ docNo: "", docDate: today, amount: gross.toFixed(2) });
  const [auto, setAuto] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const set = (k: keyof typeof v, x: string) => { setV((p) => ({ ...p, [k]: x })); setAuto((a) => a.filter((y) => y !== k)); };

  async function onFile(f: File | null) {
    setReadNote(null);
    if (!f) return;
    setReading(true);
    const fd = new FormData(); fd.set("paymentId", paymentId); fd.set("file", f);
    const r = await readReceiptFile(fd).catch(() => null);
    setReading(false);
    const d = r?.ok ? r.data : null;
    if (!d?.read) { setReadNote(L("לא זוהו פרטים מהקובץ — יש למלא ידנית", "No details could be read from the file. Please fill them in")); return; }
    const got: string[] = [];
    setV((p) => {
      const n = { ...p };
      if (d.docNo) { n.docNo = d.docNo; got.push("docNo"); }
      if (d.docDate) { n.docDate = d.docDate; got.push("docDate"); }
      if (d.amount) { n.amount = d.amount.toFixed(2); got.push("amount"); }
      return n;
    });
    setAuto(got);
    setReadNote(L("הפרטים זוהו מהקובץ — יש לוודא", "Details were read from the file. Please check them"));
  }
  const Tag = ({ k }: { k: string }) => (auto.includes(k) ? <span className="ms-1.5 inline-flex items-center gap-0.5 rounded bg-accent-100 px-1 text-[10.5px] font-normal text-accent"><Sparkles size={10} />{L("זוהה", "read")}</span> : null);

  return (
    <PForm action={uploadPaymentReceipt} onDone={close} className="space-y-3">
      {(s) => (
        <>
          <p className="text-[13px] text-ink-2">{L(`להשלמת הרישום בהנהלת החשבונות נדרשת חשבונית מס / קבלה על מלוא סכום החשבונית ${invoiceNumber} (כולל הסכום שנוכה במקור).`, `To complete the bookkeeping we need a tax invoice / receipt for the full amount of invoice ${invoiceNumber} (including the tax withheld).`)}</p>
          <input type="hidden" name="paymentId" value={paymentId} />
          <div data-field="file"><FileDrop name="file" required onFile={onFile} label={L("PDF מתוכנת החשבוניות ימולא אוטומטית · בצילום ממלאים ידנית", "A PDF from your invoicing software fills in automatically · for a photo, fill in by hand")} />{s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}</div>
          {reading && <div className="flex items-center gap-2 text-[13px] text-ink-2"><span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />{L("קורא את הקובץ…", "Reading the file…")}</div>}
          {readNote && <div className="hint">{readNote}</div>}
          <label className="block"><span className="lbl">{L("סוג המסמך", "Document type")}</span>
            <select name="type" className="sel h-11" defaultValue="tax_invoice_receipt">
              <option value="tax_invoice_receipt">{L("חשבונית מס / קבלה", "Tax invoice / receipt")}</option>
              <option value="receipt">{L("קבלה", "Receipt")}</option>
              <option value="tax_invoice">{L("חשבונית מס", "Tax invoice")}</option>
            </select></label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="lbl">{L("מספר מסמך", "Document no.")}<Tag k="docNo" /></span><input name="docNo" className="inp ltr h-11" maxLength={40} value={v.docNo} onChange={(e) => set("docNo", e.target.value)} />{s.fieldErrors?.docNo && <div className="err">{s.fieldErrors.docNo}</div>}</label>
            <label className="block"><span className="lbl">{L("תאריך", "Date")}<Tag k="docDate" /></span><input name="docDate" type="date" className="inp ltr h-11" value={v.docDate} onChange={(e) => set("docDate", e.target.value)} />{s.fieldErrors?.docDate && <div className="err">{s.fieldErrors.docDate}</div>}</label>
            <label className="block"><span className="lbl">{L("סכום", "Amount")} ({currency === "ILS" ? "₪" : currency === "USD" ? "$" : currency})<Tag k="amount" /></span><input name="amount" inputMode="decimal" className="inp ltr num h-11" value={v.amount} onChange={(e) => set("amount", e.target.value)} />{s.fieldErrors?.amount && <div className="err">{s.fieldErrors.amount}</div>}</label>
          </div>
          {!s.fieldErrors?.amount && <AmountGap amount={v.amount} gross={gross} currency={currency} invoiceNumber={invoiceNumber} />}
          {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
          <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t border-line bg-raised px-5 py-3">
            <button type="button" className="btn min-h-11 sm:min-h-0" onClick={close}>{L("חזרה", "Back")}</button>
            <PSubmit pending={s.pending} className="btn btn-primary min-h-11 sm:min-h-0">{L("שליחה", "Submit")}</PSubmit>
          </div>
        </>
      )}
    </PForm>
  );
}
