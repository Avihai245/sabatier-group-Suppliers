import Link from "next/link";
import { requireUser, canView, canEdit, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, date, ym, addMonths } from "@/lib/format";
import { PageHeader, Card, ButtonLink, Empty, Denied } from "@/components/ui";
import { REQUEST_STATUS, DEPARTMENTS, deptLabel, label } from "@/lib/status";
import { parseFlags } from "@/lib/engine/validation";
import { buildWhere, orderBy, waitingOnMe, viewWhere, currentApprovers, VIEWS, type ListParams } from "./query";
import { FilterBar, RequestsTable, type Row } from "./PaymentsClient";

const PAGE = 50;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<ListParams> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "payments")) return <Denied screen={L("דרישות תשלום", "Payment requests")} locale={locale} />;
  const p = await searchParams;
  const view = VIEWS.includes((p.view ?? "all") as never) ? p.view ?? "all" : "all";
  const n = Math.min(2000, Math.max(PAGE, Number(p.n) || PAGE));
  const O = ctx.org.id;
  const rate = ctx.org.usdRate;
  const mine = await waitingOnMe(ctx);
  const where = await buildWhere(ctx, { ...p, view }, mine);

  const [total, rows, viewCounts, open, suppliers, orgCount] = await Promise.all([
    db.paymentRequest.count({ where }),
    db.paymentRequest.findMany({ where, include: { supplier: true }, orderBy: orderBy(p.sort), take: n }),
    Promise.all(VIEWS.map(async (v) => db.paymentRequest.count({ where: { AND: [{ organizationId: O }, await viewWhere(ctx, v, mine)] } }))),
    db.paymentRequest.findMany({ where: { organizationId: O, status: { in: ["submitted", "review", "manager", "finance", "approved", "scheduled"] } }, select: { status: true, total: true, currency: true, netAmount: true, paidAmount: true } }),
    db.supplier.findMany({ where: { organizationId: O, requests: { some: {} } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.paymentRequest.count({ where: { organizationId: O } }),
  ]);
  const ils = (x: { total: number; currency: string }) => (x.currency === "USD" ? x.total * rate : x.total);
  const awaiting = open.filter((x) => ["submitted", "review", "manager", "finance"].includes(x.status)).reduce((s, x) => s + ils(x), 0);
  const ready = open.filter((x) => ["approved", "scheduled"].includes(x.status)).reduce((s, x) => s + ils(x), 0);
  const appr = await currentApprovers(rows.map((r) => r.id));
  const now = new Date();

  const viewLabels: Record<string, string> = {
    all: L("הכל", "All"), pending: L("ממתין לאישור", "Pending approval"), mine: L("ממתין לי", "Waiting on me"), ready: L("מוכן לתשלום", "Ready to pay"),
    overdue: L("באיחור", "Overdue"), flagged: L("חריגות ודגלים", "Exceptions & flags"), changes: L("הוחזר לתיקון", "Changes requested"), paid: L("שולם", "Paid"), closed: L("נדחה / בוטל", "Rejected / cancelled"),
  };
  const qs = (patch: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const merged = { ...p, view, ...patch } as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(merged)) if (v && k !== "n") u.set(k, v);
    if (patch.n) u.set("n", patch.n);
    return `/payments?${u.toString()}`;
  };
  const exportQs = new URLSearchParams(Object.entries({ ...p, view }).filter(([k, v]) => v && k !== "n") as [string, string][]).toString();

  const data: Row[] = rows.map((r) => {
    const flags = parseFlags(r.flags);
    const s = appr.get(r.id);
    const isMine = !!s && ["manager", "finance"].includes(r.status) && (ctx.role === "admin" || s.approverId === ctx.user.id || (!s.approverId && s.approverRole === ctx.role));
    return {
      id: r.id, number: r.number, supplier: r.supplier.name, invoice: r.invoiceNumber, month: monthLabel(r.billingMonth, locale), amount: money(r.total, r.currency),
      dept: deptLabel(r.department, locale), status: r.status, statusLabel: label(REQUEST_STATUS, r.status, locale), tone: REQUEST_STATUS[r.status]?.tone ?? "neutral", shape: REQUEST_STATUS[r.status]?.shape ?? "hollow",
      flag: flags[0] ? (locale === "en" ? flags[0].en : flags[0].he) : null, flagBlock: flags.some((f) => f.severity === "block"), flagCount: flags.length,
      waiting: s && ["manager", "finance"].includes(r.status) ? s.approverName ?? "—" : "", due: date(r.dueDate), overdue: !!r.dueDate && r.dueDate < now && !["paid", "rejected", "cancelled", "credited"].includes(r.status),
      mine: isMine, kind: r.kind,
    };
  });

  const months = Array.from({ length: 12 }, (_, i) => addMonths(ym(), -i));
  const activeFilters = [
    p.status && `${L("סטטוס", "Status")}: ${label(REQUEST_STATUS, p.status, locale)}`,
    p.dept && `${L("מחלקה", "Department")}: ${deptLabel(p.dept, locale)}`,
    p.cur && `${L("מטבע", "Currency")}: ${p.cur}`,
    p.sup && `${L("ספק", "Supplier")}: ${suppliers.find((s) => s.id === p.sup)?.name ?? "—"}`,
    p.month && `${L("חודש", "Month")}: ${monthLabel(p.month, locale)}`,
    p.q && `${L("חיפוש", "Search")}: "${p.q}"`,
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-5">
      <PageHeader
        kicker={L("דרישות תשלום", "Payment requests")}
        title={L("כל הדרישות", "All requests")}
        subtitle={<><span className="num">{orgCount}</span> {L("דרישות", "requests")} · <span className="num">{money(awaiting)}</span> {L("ממתין לאישור", "awaiting approval")} · <span className="num">{money(ready)}</span> {L("מוכן לתשלום", "ready to pay")}</>}
        actions={<>
          {can(ctx, "export") && <a className="btn" href={`/payments/export?${exportQs}`}>{L("ייצוא CSV", "Export CSV")}</a>}
          {canEdit(ctx, "payments") && <ButtonLink href="/payments/new" variant="primary">{L("דרישה בשם ספק", "Request on behalf of supplier")}</ButtonLink>}
        </>}
      />

      <nav className="flex flex-wrap gap-2">
        {VIEWS.map((v, i) => (
          <Link key={v} href={qs({ view: v })} className="chip" aria-current={v === view ? "page" : undefined} scroll={false}>
            {viewLabels[v]} <span className="n num">{viewCounts[i]}</span>
          </Link>
        ))}
      </nav>

      <FilterBar
        values={{ status: p.status ?? "", dept: p.dept ?? "", cur: p.cur ?? "", sup: p.sup ?? "", month: p.month ?? "", q: p.q ?? "", sort: p.sort ?? "" }}
        statuses={Object.keys(REQUEST_STATUS).map((k) => ({ v: k, l: label(REQUEST_STATUS, k, locale) }))}
        depts={DEPARTMENTS.map(([k]) => ({ v: k, l: deptLabel(k, locale) }))}
        suppliers={suppliers.map((s) => ({ v: s.id, l: s.name }))}
        months={months.map((m) => ({ v: m, l: monthLabel(m, locale) }))}
      />

      {orgCount === 0 ? (
        <Card><Empty title={L("אין עוד דרישות תשלום", "No payment requests yet")} body={L("הדרישה הראשונה תופיע כאן עם הגשתה בפורטל הספק.", "The first request will appear here once a supplier submits it in the portal.")} action={canEdit(ctx, "payments") ? <ButtonLink href="/payments/new" variant="primary">{L("דרישה בשם ספק", "Request on behalf of supplier")}</ButtonLink> : undefined} /></Card>
      ) : data.length === 0 ? (
        <Card>
          <Empty title={L("אין דרישות בתצוגה הזו", "No requests in this view")}
            body={activeFilters.length ? <>{L("מסננים פעילים", "Active filters")}: {activeFilters.join(" · ")}</> : L("התצוגה שנבחרה אינה מכילה דרישות כרגע.", "The selected view has no requests right now.")}
            action={<ButtonLink href="/payments">{L("ניקוי מסננים · הצג הכל", "Clear filters · show all")}</ButtonLink>} />
        </Card>
      ) : (
        <>
          <RequestsTable rows={data} canBulk={can(ctx, "approve")} canExport={can(ctx, "export")} exportBase={`/payments/export?${exportQs}`} />
          <div className="flex items-center justify-between text-[12.5px] text-ink-3">
            <span><span className="num">{data.length}</span> {L("מתוך", "of")} <span className="num">{total}</span> {L("נטענו · טעינה מדורגת 50 שורות בכל פעם", "loaded · 50 rows at a time")}</span>
            {data.length < total && <Link className="btn btn-sm" href={qs({ n: String(n + PAGE) })} scroll={false}>{L("טעינת 50 נוספות", "Load 50 more")}</Link>}
          </div>
        </>
      )}
    </div>
  );
}
