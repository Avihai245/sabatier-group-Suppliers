import Link from "next/link";
import { requireUser, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, date } from "@/lib/format";
import { PageHeader, Card, Pill, Empty, ButtonLink, Denied } from "@/components/ui";

export default async function BatchesPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "finance")) return <Denied screen={L("מרוכזי תשלומים", "Payment batches")} locale={locale} />;
  const batches = await db.paymentBatch.findMany({ where: { organizationId: ctx.org.id }, include: { payments: { select: { amount: true, currency: true, status: true } } }, orderBy: { createdAt: "desc" } });
  const users = await db.user.findMany({ where: { organizationId: ctx.org.id }, select: { id: true, name: true } });
  const meta: Record<string, [string, string, "info" | "ok" | "neutral"]> = { draft: ["טיוטה", "Draft", "neutral"], exported: ["קובץ יוצא", "File exported", "info"], paid: ["שולם", "Paid", "ok"], cancelled: ["בוטל", "Cancelled", "neutral"] };
  return (
    <div className="space-y-5">
      <PageHeader back={{ href: "/finance", label: L("ביצוע תשלומים", "Payment execution") }} kicker={L("חדר כספים", "Finance")} title={L("מרוכזי תשלומים", "Payment batches")}
        subtitle={L("קבוצות תשלומים שיוצאות יחד לבנק, עם סכום כולל וקובץ מס״ב / SWIFT", "Groups of payments sent to the bank together, with totals and a MASAV / SWIFT file")}
        actions={<ButtonLink href="/finance?q=ready" variant="primary">{L("יצירת מרוכז מתור ״מוכן לתשלום״", "Create from \"Ready to pay\"")}</ButtonLink>} />
      <Card pad={false}>
        {batches.length === 0 ? <Empty title={L("אין עוד מרוכזים", "No batches yet")} body={L("בחרו דרישות בתור ״מוכן לתשלום״ וצרו מרוכז ראשון.", "Select requests in \"Ready to pay\" and create the first batch.")} action={<ButtonLink href="/finance?q=ready">{L("לתור מוכן לתשלום", "Go to Ready to pay")}</ButtonLink>} /> : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>{L("מרוכז", "Batch")}</th><th>{L("שם", "Name")}</th><th>{L("העברות", "Transfers")}</th><th className="text-end">{L("סה״כ", "Total")}</th><th>{L("ביצוע", "Execution")}</th><th>{L("נוצר ע״י", "Created by")}</th><th>{L("סטטוס", "Status")}</th></tr></thead>
              <tbody>
                {batches.map((b) => {
                  const live = b.payments.filter((p) => p.status !== "failed");
                  const ils = live.filter((p) => p.currency !== "USD").reduce((a, p) => a + p.amount, 0);
                  const usd = live.filter((p) => p.currency === "USD").reduce((a, p) => a + p.amount, 0);
                  const m = meta[b.status] ?? [b.status, b.status, "neutral"];
                  return (
                    <tr key={b.id}>
                      <td><Link href={`/finance/batches/${b.id}`} className="ltr num hover:text-accent">{b.number}</Link></td>
                      <td><Link href={`/finance/batches/${b.id}`} className="font-medium hover:text-accent">{b.name}</Link></td>
                      <td className="num">{live.length}</td>
                      <td className="num text-end whitespace-nowrap">{money(ils)}{usd > 0 && <> · {money(usd, "USD")}</>}</td>
                      <td className="num whitespace-nowrap">{date(b.paidAt ?? b.executeDate)}</td>
                      <td className="text-ink-2">{users.find((u) => u.id === b.createdById)?.name ?? "—"}</td>
                      <td><Pill tone={m[2]} shape={b.status === "paid" ? "solid" : b.status === "cancelled" ? "cross" : "hollow"}>{L(m[0], m[1])}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
