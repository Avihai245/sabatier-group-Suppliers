"use client";
import { useI18n } from "@/i18n/client";

const sym = (cur: string) => (cur === "ILS" ? "₪" : cur === "USD" ? "$" : `${cur} `);

/** Receipt amount ≠ the invoice's gross (tax withheld included): say so before sending. The receipt can still be sent. */
export function AmountGap({ amount, gross, currency, invoiceNumber }: { amount: string; gross: number; currency: string; invoiceNumber?: string }) {
  const { L } = useI18n();
  const n = Number(String(amount).replace(/[,\s₪$]/g, ""));
  if (!amount.trim() || !isFinite(n) || n <= 0 || !(gross > 0) || Math.abs(n - gross) <= 1) return null;
  const g = <bdi dir="ltr" className="num font-medium">{sym(currency)}{gross.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</bdi>;
  const inv = invoiceNumber ? <> <bdi dir="ltr">{invoiceNumber}</bdi></> : null;
  return (
    <div className="notice notice-warn" role="status" data-testid="amount-gap">
      <div>
        {L("הסכום שונה מסכום החשבונית", "The amount differs from invoice")}{inv}: {g}.{" "}
        {L("הקבלה צריכה לכסות את מלוא החשבונית, כולל הסכום שנוכה במקור. אם הסכום נכון, אפשר לשלוח.", "The receipt should cover the full invoice, including the tax withheld. If the amount is right, you can still send it.")}
      </div>
    </div>
  );
}
