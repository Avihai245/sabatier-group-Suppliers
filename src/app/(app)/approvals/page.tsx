import { requireUser, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, date, ago, daysBetween } from "@/lib/format";
import { PageHeader, Card, Empty, ButtonLink, Denied } from "@/components/ui";
import { deptLabel } from "@/lib/status";
import { parseFlags, hasBlock, validateMany } from "@/lib/engine/validation";
import { EXCEPTION_TYPES, pair } from "@/lib/status";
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
  const kindLabel: Record<string, string> = { manager: L("אישור מנהל", "Manager approval"), finance: L("אישור כספים", "Finance approval"), cfo: L("אישור סמנכ״ל כספים", "CFO approval"), ceo: L("אישור מנכ״ל", "CEO approval"), legal: L("אישור משפטי", "Legal approval") };
  const total = mine.reduce((s, x) => s + (x.request.currency === "USD" ? x.request.total * rate : x.request.total), 0);
  const waits = mine.map((s) => (now.getTime() - (s.request.submittedAt ?? s.request.createdAt).getTime()) / 86400000);
  const avgWait = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;

  // live re-check of every request in the queue (one batch of queries), open exceptions on the request or its supplier,
  // and who gets a request back when it is returned for changes (internal entry → whoever entered it)
  const reqs = mine.map((s) => s.request);
  const [live, openEx, creators] = await Promise.all([
    validateMany(reqs),
    reqs.length ? db.exception.findMany({ where: { organizationId: O, status: "open", OR: [{ requestId: { in: reqs.map((r) => r.id) } }, { supplierId: { in: reqs.map((r) => r.supplierId) } }] }, select: { id: true, number: true, type: true, requestId: true, supplierId: true } }) : Promise.resolve([]),
    db.user.findMany({ where: { id: { in: reqs.filter((r) => r.source === "internal" && r.createdById).map((r) => r.createdById!) }, status: "active" }, select: { id: true, name: true } }),
  ]);

  const items: QItem[] = mine.map((s) => {
    const r = s.request;
    const stored = parseFlags(r.flags);
    const current = live.get(r.id) ?? [];
    // what is true now, plus any blocking flag recorded on the request itself (e.g. pulled from a batch)
    const flags = [...current, ...stored.filter((f) => f.severity === "block" && !current.some((x) => x.code === f.code))];
    const ex = openEx.filter((e) => e.requestId === r.id || (!e.requestId && e.supplierId === r.supplierId));
    const ils = r.currency === "USD" ? r.total * rate : r.total;
    const overLimit = ctx.role !== "admin" && ctx.approvalLimit != null && ils > ctx.approvalLimit;
    const creator = r.source === "internal" ? creators.find((u) => u.id === r.createdById) : undefined;
    const lateDays = s.slaDueAt && s.slaDueAt < now ? Math.max(1, -daysBetween(now, s.slaDueAt)) : 0;
    return {
      id: r.id, number: r.number, supplier: r.supplier.name, invoice: r.invoiceNumber, dept: deptLabel(r.department, locale), desc: r.description ?? "", month: monthLabel(r.billingMonth, locale),
      amount: money(r.total, r.currency), amountIls: ils, stage: kindLabel[s.kind] ?? s.kind, waiting: ago(r.submittedAt ?? r.createdAt, locale), due: date(r.dueDate),
      sla: s.slaDueAt ? (lateDays ? (lateDays === 1 ? L("באיחור של יום אחד מיעד האישור", "1 day past the approval target") : L(`באיחור של ${lateDays} ימים מיעד האישור`, `${lateDays} days past the approval target`)) : L(`יעד אישור: ${date(s.slaDueAt).slice(0, 5)}`, `Approval target: ${date(s.slaDueAt).slice(0, 5)}`)) : "",
      late: lateDays > 0,
      flags: flags.map((f) => ({ text: locale === "en" ? f.en : f.he, block: f.severity === "block" })),
      exceptions: ex.map((e) => ({ id: e.id, text: `${L("חריגה פתוחה", "Open exception")}: ${pair(EXCEPTION_TYPES, e.type, locale)} · ${e.number}` })),
      blocked: hasBlock(flags), overLimit, delegate: s.reason?.includes("delegate:") ? s.reason.split("delegate:")[1] : null,
      returnTo: creator?.name ?? null,
    };
  });

  return (
    <div className="space-y-5">
      <PageHeader title={L("האישורים שלי", "My approvals")}
        subtitle={mine.length ? <>{mine.length === 1 ? L("דרישה אחת", "1 request") : <><span className="num">{mine.length}</span> {L("דרישות", "requests")}</>} · <span className="num">{money(total)}</span> · {L("ממוצע המתנה", "avg. wait")} <span className="num">{avgWait.toFixed(1)}</span> {L("ימים", "days")}</> : L("אין דרישות ממתינות", "Nothing waiting")} />
      {items.length === 0 ? (
        <Card><Empty tone="positive" title={L("אין מה לאשר", "Nothing to approve")} body={approvedToday === 0 ? L("ההגשה הבאה תופיע כאן אוטומטית.", "The next submission will appear here automatically.") : approvedToday === 1 ? L("אישרת היום דרישה אחת. ההגשה הבאה תופיע כאן אוטומטית.", "You approved 1 request today. The next submission will appear here automatically.") : L(`${approvedToday} דרישות אושרו על ידך היום. ההגשה הבאה תופיע כאן אוטומטית.`, `You approved ${approvedToday} requests today. The next submission will appear here automatically.`)} action={<ButtonLink href="/">{L("חזרה ללוח הבקרה", "Back to dashboard")}</ButtonLink>} /></Card>
      ) : <ApprovalQueue items={items} />}
    </div>
  );
}
