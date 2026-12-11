import Link from "next/link";
import { db } from "@/lib/db";
import { money, date, monthLabel } from "@/lib/format";
import { PageHeader, StatusPill, Empty, ButtonLink, Tabs } from "@/components/ui";
import { REQUEST_STATUS, OPEN_REQUEST } from "@/lib/status";
import { portalCtx } from "../../_lib/ctx";

export default async function PortalRequests({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { sup, L, locale } = await portalCtx();
  const tab = (await searchParams).tab ?? "all";
  const all = await db.paymentRequest.findMany({ where: { supplierId: sup.id, status: { not: "draft" } }, orderBy: { createdAt: "desc" } });
  const groups: Record<string, (s: string) => boolean> = {
    all: () => true,
    open: (s) => OPEN_REQUEST.includes(s) && s !== "changes",
    changes: (s) => s === "changes",
    paid: (s) => s === "paid",
    closed: (s) => ["rejected", "cancelled", "credited"].includes(s),
  };
  const list = all.filter((r) => (groups[tab] ?? groups.all)(r.status));
  const n = (k: string) => all.filter((r) => groups[k](r.status)).length;
  return (
    <div>
      <PageHeader kicker={L("פורטל ספקים", "Supplier portal")} title={L("הדרישות שלי", "My requests")} subtitle={L("אותו מעקב שהחברה רואה — מהגשה ועד תשלום.", "The same tracking the company sees — from submission to payment.")}
        actions={<ButtonLink href="/portal/new" variant="primary">{L("דרישה חדשה", "New request")}</ButtonLink>} />
      <Tabs base="/portal/requests" current={tab} tabs={[
        { key: "all", label: L("הכל", "All"), count: all.length },
        { key: "open", label: L("בתהליך", "In progress"), count: n("open") },
        { key: "changes", label: L("לתיקון", "Needs changes"), count: n("changes") },
        { key: "paid", label: L("שולמו", "Paid"), count: n("paid") },
        { key: "closed", label: L("נסגרו", "Closed"), count: n("closed") },
      ]} />
      {all.length === 0 ? (
        <div className="card"><Empty title={L("עוד לא הוגשו דרישות", "No requests yet")} body={L("דרישה שתגישו תופיע כאן עם הסטטוס שלה בכל שלב.", "Requests you submit appear here with their status at every step.")} action={<ButtonLink href="/portal/new" variant="primary">{L("הגשת דרישת תשלום", "New payment request")}</ButtonLink>} /></div>
      ) : list.length === 0 ? (
        <div className="card"><Empty title={L("אין דרישות בתצוגה הזו", "No requests in this view")} action={<ButtonLink href="/portal/requests" size="sm">{L("הצגת הכל", "Show all")}</ButtonLink>} /></div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {list.map((r) => (
              <li key={r.id}>
                <Link href={`/portal/requests/${r.id}`} className="card card-pad block">
                  <div className="flex items-center gap-2">
                    <span className="ltr text-[13px] text-ink-3">{r.number}</span>
                    <span className="flex-1" />
                    <StatusPill map={REQUEST_STATUS} value={r.status} locale={locale} />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <div className="min-w-0 flex-1 truncate text-[14px]">{L("חשבונית", "Invoice")} <span className="ltr">{r.invoiceNumber}</span> · {monthLabel(r.billingMonth, locale)}</div>
                    <div className="num text-[15px] font-semibold">{money(r.total, r.currency)}</div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="card hidden md:block"><div className="scroll-x"><table className="tbl">
            <thead><tr><th>{L("דרישה", "Request")}</th><th>{L("חשבונית", "Invoice")}</th><th>{L("חודש חיוב", "Billing month")}</th><th>{L("הוגשה", "Submitted")}</th><th>{L("סטטוס", "Status")}</th><th className="text-end">{L("סכום", "Amount")}</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/portal/requests/${r.id}`} className="ltr font-medium hover:text-accent">{r.number}</Link></td>
                  <td><span className="ltr">{r.invoiceNumber}</span></td>
                  <td>{monthLabel(r.billingMonth, locale)}</td>
                  <td className="num">{date(r.submittedAt ?? r.createdAt)}</td>
                  <td><StatusPill map={REQUEST_STATUS} value={r.status} locale={locale} /></td>
                  <td className="text-end"><span className="num font-medium">{money(r.total, r.currency)}</span></td>
                </tr>
              ))}
            </tbody>
          </table></div></div>
        </>
      )}
    </div>
  );
}
