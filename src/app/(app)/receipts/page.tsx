import Link from "next/link";
import { requireUser, canView, canEdit, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, date, ago } from "@/lib/format";
import { PageHeader, Card, Kpi, Pill, Empty, Denied } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { RECEIPT_RULES, ESCALATE_AT } from "@/lib/receipts";
import { remindReceiptAction, reminderRoundAction } from "./actions";
import { ReceivedButton } from "./ReceiptsClient";
import { Pager, pageOf } from "@/components/Pager";

const VIEWS = ["all", "missing", "received", "escalated"] as const;

const PAGE = 50;

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "receipts")) return <Denied screen={L("קבלות אחרי תשלום", "Receipts after payment")} locale={locale} />;
  const sp = await searchParams;
  const view = VIEWS.includes(sp.view as never) ? sp.view! : "all";
  const page = pageOf(sp.page);
  const O = ctx.org.id;
  // counts in SQL, one page of rows: the list grows with every payment ever made
  const base = { organizationId: O, status: "paid", receiptStatus: { not: "not_required" } };
  const WHERE: Record<string, object> = {
    all: base,
    missing: { ...base, receiptStatus: "missing" },
    received: { ...base, receiptStatus: "received" },
    escalated: { ...base, receiptStatus: "missing", receiptReminders: { gte: ESCALATE_AT } },
  };
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [counts, receivedThisMonth, list] = await Promise.all([
    Promise.all(VIEWS.map((v) => db.payment.count({ where: WHERE[v] }))).then((n) => Object.fromEntries(VIEWS.map((v, i) => [v, n[i]])) as Record<string, number>),
    db.payment.count({ where: { ...base, receiptStatus: "received", OR: [{ receiptDate: { gte: monthStart } }, { receiptDate: null, paidAt: { gte: monthStart } }] } }),
    db.payment.findMany({ where: WHERE[view], include: { request: { select: { number: true, billingMonth: true, supplier: { select: { name: true, number: true } } } } }, orderBy: { paidAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
  ]);
  const isEsc = (p: (typeof list)[number]) => p.receiptStatus === "missing" && p.receiptReminders >= ESCALATE_AT;
  const relevantN = counts.all, receivedN = counts.received, missingN = counts.missing;
  const coverage = relevantN ? Math.round((receivedN / relevantN) * 100) : 100;
  const anyToken = await db.documentRequest.findFirst({ where: { organizationId: O, status: "pending", type: { in: ["tax_invoice_receipt", "receipt"] } }, orderBy: { createdAt: "desc" } });
  const edit = canEdit(ctx, "receipts");
  const labels: Record<string, string> = { all: L("הכל", "All"), missing: L("חסרות קבלה", "Missing"), received: L("התקבלו", "Received"), escalated: L("הוסלמו", "Escalated") };
  const now = new Date();

  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הנהלת חשבונות", "Accounting")} title={L("קבלות אחרי תשלום", "Receipts after payment")}
        subtitle={L("אחרי שהעברנו כסף, הספק חייב להנפיק חשבונית מס / קבלה. כאן רואים על אילו תשלומים המסמך התקבל ועל אילו עוד לא.", "After we transfer money, the supplier must issue a tax invoice / receipt. See which payments have it and which don't.")}
        actions={<>
          {can(ctx, "export") && <a className="btn" href={`/receipts/export?view=${view}`}>{L("ייצוא להנה״ח", "Export for accounting")}</a>}
          {edit && <ActionButton action={reminderRoundAction} variant="primary" confirm={L("לשלוח תזכורת לכל הספקים שמועד התזכורת שלהם הגיע?", "Send a reminder to every supplier whose reminder is due?")}>{L("הרצת סבב תזכורות", "Run reminder round")}</ActionButton>}
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("כיסוי מסמכים", "Document coverage")} value={`${coverage}%`} sub={L(`${receivedN} מתוך ${relevantN} תשלומים`, `${receivedN} of ${relevantN} payments`)} tone={coverage < 80 ? "warn" : "ok"} />
        <Kpi label={L("חסרות קבלה", "Missing receipt")} value={missingN} tone={missingN ? "warn" : undefined} sub={L("תזכורת אוטומטית 3 ימים אחרי תשלום", "Automatic reminder 3 days after payment")} href="/receipts?view=missing" />
        <Kpi label={L("התקבלו החודש", "Received this month")} value={receivedThisMonth} sub={L("מסודר לפי ספק וחודש חיוב", "By supplier and billing month")} href="/receipts?view=received" />
        <div className="card card-pad">
          <div className="text-[12.5px] text-ink-3">{L("מסך הספק", "Supplier screen")}</div>
          <div className="mt-1.5 text-[13px] text-ink-2">{L("הקישור נשלח אוטומטית במייל התשלום", "The link is emailed automatically with the payment notice")}</div>
          {anyToken && <Link href={`/upload/${anyToken.token}`} target="_blank" className="btn btn-sm mt-2">{L("פתיחת מסך ההעלאה", "Open the upload screen")}</Link>}
        </div>
      </div>

      <Card title={L("תזכורות אוטומטיות לספק", "Automatic supplier reminders")} subtitle={L("כל תשלום שמסומן ״שולם״ פותח אוטומטית דרישה לחשבונית מס / קבלה. המערכת שולחת לספק מייל עם קישור ישיר להעלאה, ומזכירה עד שהמסמך מגיע.", "Every payment marked paid opens a tax invoice / receipt requirement. The supplier gets an email with a direct upload link and reminders until it arrives.")}>
        <ul className="flex flex-wrap gap-2">{RECEIPT_RULES.map((r, i) => <li key={i}><Pill tone="info" shape="solid">{locale === "en" ? r.en : r.he}</Pill></li>)}</ul>
      </Card>

      <nav className="flex flex-wrap gap-2">
        {VIEWS.map((v) => <Link key={v} href={`/receipts?view=${v}`} scroll={false} className="chip" aria-current={v === view ? "page" : undefined}>{labels[v]} <span className="n num">{counts[v]}</span></Link>)}
      </nav>

      <Card pad={false}>
        {relevantN === 0 ? <Empty title={L("אין עוד חשבוניות מס או קבלות", "No tax invoices or receipts yet")} body={L("מסמכים נדרשים רק לאחר תשלום.", "Documents are required only after payment.")} /> :
          list.length === 0 ? <Empty tone={view === "missing" || view === "escalated" ? "positive" : "neutral"} title={view === "missing" || view === "escalated" ? L("כל המסמכים התקבלו", "All documents received") : L("אין תשלומים בתצוגה הזו", "No payments in this view")} action={<Link className="btn" href="/receipts">{L("הצג הכל", "Show all")}</Link>} /> : (
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>{L("ספק", "Supplier")}</th><th>{L("תשלום", "Payment")}</th><th>{L("שולם", "Paid")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("חודש חיוב", "Billing month")}</th><th>{L("מסמך מס", "Tax document")}</th><th>{L("סטטוס", "Status")}</th><th>{L("תזכורות", "Reminders")}</th><th /></tr></thead>
                <tbody>
                  {list.map((p) => {
                    const esc = isEsc(p);
                    return (
                      <tr key={p.id}>
                        <td><div className="font-medium">{p.request.supplier.name}</div><div className="ltr text-[12px] text-ink-3">{p.request.supplier.number}</div></td>
                        <td><span className="ltr num">{p.number}</span><div className="text-[12px]"><Link href={`/payments/${p.requestId}`} className="ltr text-ink-3 hover:text-accent">{p.request.number}</Link></div></td>
                        <td className="num whitespace-nowrap">{date(p.paidAt)}</td>
                        <td className="num text-end whitespace-nowrap">{money(p.amount, p.currency, { decimals: p.amount % 1 !== 0 })}</td>
                        <td className="whitespace-nowrap text-ink-2">{monthLabel(p.request.billingMonth, locale)}</td>
                        <td>{p.receiptDocNo ? <><span className="ltr num">{p.receiptDocNo}</span><div className="text-[12px] text-ink-3">{L("חשבונית מס / קבלה", "Tax invoice / receipt")}{p.receiptDate && ` · ${date(p.receiptDate)}`}</div></> : <span className="text-ink-3">—</span>}</td>
                        <td>{p.receiptStatus === "received" ? <Pill tone="ok" shape="solid">{L("התקבלה", "Received")}</Pill> : esc ? <Pill tone="bad" shape="cross">{L("הוסלם", "Escalated")}</Pill> : <Pill tone="warn">{L("חסרה", "Missing")}</Pill>}</td>
                        <td className="text-[12.5px] text-ink-2">{p.receiptStatus === "received" ? L("הושלם · אין תזכורות", "Done · no reminders") : <><span className="num">{p.receiptReminders}</span> {L("נשלחו", "sent")}<div className="text-ink-3">{esc ? L("הסלמה · מרכז החריגות", "Escalated · exception center") : p.receiptNextAt ? (p.receiptNextAt <= now ? L("הבאה: מועדה הגיע", "Next: due now") : `${L("הבאה", "Next")} ${ago(p.receiptNextAt, locale)}`) : "—"}</div></>}</td>
                        <td className="whitespace-nowrap text-end">
                          <div className="flex justify-end gap-1.5">
                            {p.receiptDocId && <a className="btn btn-sm btn-ghost" href={`/api/files/${p.receiptDocId}`} target="_blank" rel="noreferrer">{L("מסמך", "Document")}</a>}
                            {p.receiptStatus === "missing" && edit && <ActionButton action={remindReceiptAction} fields={{ id: p.id }} size="sm">{L("תזכורת", "Remind")}</ActionButton>}
                            {p.receiptStatus === "missing" && edit && <ReceivedButton id={p.id} number={p.number} amount={p.amount} />}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <Pager page={page} total={counts[view]} size={PAGE} href={(n) => `/receipts?view=${view}&page=${n}`} prev={L("הקודם", "Previous")} next={L("הבא", "Next")} />
            </div>
          )}
      </Card>
    </div>
  );
}
