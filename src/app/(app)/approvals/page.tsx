import { requireUser, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, date, ago, daysBetween } from "@/lib/format";
import { PageHeader, Card, Empty, ButtonLink, Denied } from "@/components/ui";
import { deptLabel } from "@/lib/status";
import { parseFlags, hasBlock } from "@/lib/engine/validation";
import { ApprovalQueue, type QItem } from "./ApprovalsClient";

export default async function ApprovalsPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "approvals")) return <Denied screen={L("האישורים שלי", "My approvals")} locale={locale} />;
  const O = ctx.org.id;
  const rate = ctx.org.usdRate;
  const pending = await db.approvalStep.findMany({
    where: { decision: "pending", request: { organizationId: O, status: { in: ["manager", "finance"] } } },
    include: { request: { include: { supplier: true } } },
    orderBy: [{ order: "asc" }],
  });
  // only the CURRENT step of each request, assigned to me (or to my role when unassigned)
  const first = new Map<string, (typeof pending)[number]>();
  for (const s of pending) { const f = first.get(s.requestId); if (!f || s.order < f.order) first.set(s.requestId, s); }
  const mine = [...first.values()].filter((s) => s.approverId === ctx.user.id || (!s.approverId && s.approverRole === ctx.role))
    .sort((a, b) => (a.slaDueAt?.getTime() ?? Infinity) - (b.slaDueAt?.getTime() ?? Infinity));
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const approvedToday = await db.approvalStep.count({ where: { decidedById: ctx.user.id, decision: "approved", decidedAt: { gte: today } } });
  const now = new Date();
  const kindLabel: Record<string, string> = { manager: L("אישור מנהל", "Manager approval"), finance: L("אישור כספים", "Finance approval"), cfo: L("אישור CFO", "CFO approval"), ceo: L("אישור מנכ״ל", "CEO approval"), legal: L("אישור משפטי", "Legal approval") };
  const total = mine.reduce((s, x) => s + (x.request.currency === "USD" ? x.request.total * rate : x.request.total), 0);
  const waits = mine.map((s) => (now.getTime() - (s.request.submittedAt ?? s.request.createdAt).getTime()) / 86400000);
  const avgWait = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;

  const items: QItem[] = mine.map((s) => {
    const r = s.request;
    const flags = parseFlags(r.flags);
    const ils = r.currency === "USD" ? r.total * rate : r.total;
    const overLimit = ctx.role !== "admin" && ctx.approvalLimit != null && ctx.approvalLimit > 0 && ils > ctx.approvalLimit;
    return {
      id: r.id, number: r.number, supplier: r.supplier.name, invoice: r.invoiceNumber, dept: deptLabel(r.department, locale), desc: r.description ?? "", month: monthLabel(r.billingMonth, locale),
      amount: money(r.total, r.currency), stage: kindLabel[s.kind] ?? s.kind, waiting: ago(r.submittedAt ?? r.createdAt, locale), due: date(r.dueDate),
      sla: s.slaDueAt ? (s.slaDueAt < now ? L(`חריגת SLA · ${-daysBetween(now, s.slaDueAt)} ימים`, `SLA breached · ${-daysBetween(now, s.slaDueAt)}d`) : L(`SLA עד ${date(s.slaDueAt)}`, `SLA by ${date(s.slaDueAt)}`)) : "",
      late: !!s.slaDueAt && s.slaDueAt < now,
      flags: flags.map((f) => ({ text: locale === "en" ? f.en : f.he, block: f.severity === "block" })),
      blocked: hasBlock(flags), overLimit, delegate: s.reason?.includes("delegate:") ? s.reason.split("delegate:")[1] : null,
    };
  });

  return (
    <div className="space-y-5">
      <PageHeader kicker={L("האישורים שלי", "My approvals")} title={L("תור האישורים", "Approval queue")}
        subtitle={mine.length ? <><span className="num">{mine.length}</span> {mine.length === 1 ? L("דרישה", "request") : L("דרישות", "requests")} · <span className="num">{money(total)}</span> · {L("ממוצע המתנה", "avg. wait")} <span className="num">{avgWait.toFixed(1)}</span> {L("ימים", "days")}</> : L("אין דרישות ממתינות", "Nothing waiting")} />
      {items.length === 0 ? (
        <Card><Empty tone="positive" title={L("אין מה לאשר", "Nothing to approve")} body={approvedToday === 1 ? L("אישרת היום דרישה אחת. ההגשה הבאה תופיע כאן אוטומטית.", "You approved 1 request today. The next submission will appear here automatically.") : L(`${approvedToday} דרישות אושרו על ידך היום. ההגשה הבאה תופיע כאן אוטומטית.`, `You approved ${approvedToday} requests today. The next submission will appear here automatically.`)} action={<ButtonLink href="/">{L("חזרה ללוח הבקרה", "Back to dashboard")}</ButtonLink>} /></Card>
      ) : <ApprovalQueue items={items} />}
    </div>
  );
}
