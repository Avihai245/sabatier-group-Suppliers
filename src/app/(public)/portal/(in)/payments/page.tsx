import Link from "next/link";
import { db } from "@/lib/db";
import { money, date, monthLabel } from "@/lib/format";
import { PageHeader, Kpi, Pill, Empty } from "@/components/ui";
import { portalCtx } from "../../_lib/ctx";
import { ReceiptButton } from "./ReceiptForm";

export default async function PortalPayments() {
  const { sup, L, locale } = await portalCtx();
  const payments = await db.payment.findMany({ where: { request: { supplierId: sup.id } }, include: { request: { select: { id: true, number: true, invoiceNumber: true, billingMonth: true } }, batch: { select: { executeDate: true } } }, orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }] });
  const paid = payments.filter((p) => p.status === "paid");
  const planned = payments.filter((p) => p.status === "planned");
  const missing = paid.filter((p) => p.receiptStatus === "missing");
  const sum = (xs: typeof payments) => xs.reduce((s, p) => s + (p.currency === sup.currency ? p.amount : 0), 0);
  const ymNow = new Date().getFullYear();

  const status = (p: (typeof payments)[number]) =>
    p.status === "paid" ? <Pill tone="ok" shape="solid">{L("שולם", "Paid")}</Pill>
      : p.status === "failed" ? <Pill tone="bad" shape="cross">{L("נכשל", "Failed")}</Pill>
        : <Pill tone="info" shape="half">{L("מתוזמן", "Scheduled")}</Pill>;
  const receipt = (p: (typeof payments)[number]) =>
    p.status !== "paid" ? <span className="text-ink-3">—</span>
      : p.receiptStatus === "received" ? <Pill tone="ok" shape="solid">{L("התקבל", "Received")}{p.receiptDocNo ? <span className="ltr"> · {p.receiptDocNo}</span> : null}</Pill>
        : p.receiptStatus === "not_required" ? <Pill tone="neutral">{L("לא נדרש", "Not required")}</Pill>
          : <Pill tone="warn" shape="hollow">{L("חסר", "Missing")}</Pill>;
  const upload = (p: (typeof payments)[number]) => p.status === "paid" && p.receiptStatus === "missing" ? <ReceiptButton paymentId={p.id} number={p.number} amount={p.amount} currency={p.currency} /> : null;

  return (
    <div>
      <PageHeader kicker={L("פורטל ספקים", "Supplier portal")} title={L("תשלומים", "Payments")} subtitle={L("תשלומים שהתקבלו ומתוכננים. אחרי כל תשלום יש להעלות חשבונית מס / קבלה.", "Payments received and scheduled. After each payment, upload a tax invoice / receipt.")} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label={L(`שולם ב־${ymNow}`, `Paid in ${ymNow}`)} value={money(sum(paid.filter((p) => p.paidAt && p.paidAt.getFullYear() === ymNow)), sup.currency)} sub={`${paid.length} ${L("תשלומים בסך הכל", "payments overall")}`} />
        <Kpi label={L("מתוזמן לתשלום", "Scheduled")} value={money(sum(planned), sup.currency)} sub={`${planned.length} ${L("תשלומים", "payments")}`} />
        <div className="col-span-2 md:col-span-1"><Kpi label={L("קבלות חסרות", "Missing receipts")} value={missing.length} tone={missing.length ? "warn" : undefined} sub={missing.length ? L("יש להעלות חשבונית מס / קבלה", "Upload a tax invoice / receipt") : L("הכל התקבל", "All received")} /></div>
      </div>
      {payments.length === 0 ? (
        <div className="card"><Empty title={L("עוד לא בוצעו תשלומים", "No payments yet")} body={L("כשדרישה תאושר ותשולם, התשלום יופיע כאן עם האסמכתא.", "When a request is approved and paid, the payment appears here with its reference.")} /></div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {payments.map((p) => (
              <li key={p.id} id={`p-${p.id}`} className="card card-pad">
                <div className="flex items-center gap-2">
                  <span className="num text-[13px] text-ink-3">{date(p.paidAt ?? p.batch?.executeDate ?? p.createdAt)}</span><span className="flex-1" />{status(p)}
                </div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <Link href={`/portal/requests/${p.request.id}`} className="min-w-0 flex-1 truncate text-[13.5px]"><span className="ltr">{p.request.number}</span> · {L("חשבונית", "Invoice")} <span className="ltr">{p.request.invoiceNumber}</span></Link>
                  <span className="num text-[16px] font-semibold">{money(p.amount, p.currency, { decimals: true })}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
                  {p.reference && <span>{L("אסמכתא", "Ref")} <span className="ltr text-ink-2">{p.reference}</span></span>}
                  <span className="flex-1" />{receipt(p)}
                </div>
                {upload(p) && <div className="mt-3">{upload(p)}</div>}
              </li>
            ))}
          </ul>
          <div className="card hidden md:block"><div className="scroll-x"><table className="tbl">
            <thead><tr><th>{L("תאריך", "Date")}</th><th>{L("דרישה", "Request")}</th><th>{L("חודש חיוב", "Billing month")}</th><th>{L("אסמכתא", "Reference")}</th><th>{L("סטטוס", "Status")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("חשבונית מס / קבלה", "Tax invoice / receipt")}</th><th /></tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} id={`p-${p.id}`}>
                  <td className="num">{date(p.paidAt ?? p.batch?.executeDate ?? p.createdAt)}</td>
                  <td><Link href={`/portal/requests/${p.request.id}`} className="ltr hover:text-accent">{p.request.number}</Link><div className="text-[12px] text-ink-3">{L("חשבונית", "Invoice")} <span className="ltr">{p.request.invoiceNumber}</span></div></td>
                  <td>{monthLabel(p.request.billingMonth, locale)}</td>
                  <td><span className="ltr">{p.reference ?? "—"}</span></td>
                  <td>{status(p)}</td>
                  <td className="text-end"><span className="num font-medium">{money(p.amount, p.currency, { decimals: true })}</span></td>
                  <td>{receipt(p)}</td>
                  <td className="text-end">{upload(p)}</td>
                </tr>
              ))}
            </tbody>
          </table></div></div>
        </>
      )}
    </div>
  );
}
