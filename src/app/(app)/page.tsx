import { hasMediaAccess } from "@/app/(app)/media-budgets/access";
import { myTurnSteps } from "@/lib/counts";
import { reqScope } from "@/lib/insight";
import Link from "next/link";
import { requireUser, canView, sees } from "@/lib/auth";
import { redirect } from "next/navigation";
import { NAV, NAV_BOTTOM } from "@/components/shell/nav";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, ym, addMonths, ago, date, daysBetween } from "@/lib/format";
import { Card, Kpi, Pill, StatusPill, Empty, Avatar, PageHeader, ButtonLink } from "@/components/ui";
import { Bars, Share } from "@/components/charts";
import { REQUEST_STATUS, SEVERITY, catLabel, label } from "@/lib/status";
import type { Flag } from "@/lib/engine/validation";
import { auditLabel } from "@/lib/auditLabels";

export default async function Dashboard() {
  const ctx = await requireUser();
  // a user whose dashboard is hidden starts on the first screen they may see
  if (!canView(ctx, "dashboard")) {
    const first = [...NAV.flatMap((g) => g.items), ...NAV_BOTTOM].find((i) => i.href !== "/" && canView(ctx, i.screen));
    redirect(first?.href ?? "/settings/profile");
  }
  const { L, locale } = await getI18n();
  const O = ctx.org.id;
  const rate = ctx.org.usdRate;
  const ils = (r: { total: number; currency: string }) => (r.currency === "USD" ? r.total * rate : r.total);
  const cur = ym();
  const months = Array.from({ length: 9 }, (_, i) => addMonths(cur, i - 8));
  const in14 = new Date(Date.now() + 14 * 86400000);

  const openExCount = await db.exception.count({ where: { organizationId: O, status: "open" } });
  const [mySteps, openEx, paidReqs, openReqs, dueSoon, activity, expiring, finCount, approvedToday, clients, cardcom, mediaCur] = await Promise.all([
    myTurnSteps(ctx),
    db.exception.findMany({ where: { organizationId: O, status: "open" }, orderBy: [{ severity: "asc" }, { createdAt: "asc" }], take: 5 }),
    // only what the charts need, from the earliest month any of them shows (9-month trend, year to date, 90 days)
    db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: "paid", paidAt: { gte: new Date(Math.min(new Date(new Date().getFullYear(), 0, 1).getTime(), new Date(new Date().getFullYear(), new Date().getMonth() - 8, 1).getTime())) } }, select: { paidAt: true, total: true, currency: true, supplier: { select: { category: true } } } }),
    db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: ["submitted", "manager", "finance", "approved", "scheduled", "exception", "changes"] } }, select: { total: true, currency: true, status: true } }),
    db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: ["approved", "scheduled", "finance", "manager"] }, dueDate: { lte: in14 } }, include: { supplier: true }, orderBy: { dueDate: "asc" } }),
    db.auditEvent.findMany({ where: { organizationId: O, action: { not: "seed" } }, orderBy: { createdAt: "desc" }, take: 7 }),
    db.document.findMany({ where: { organizationId: O, required: true, validUntil: { lte: new Date(Date.now() + 30 * 86400000) } }, include: { supplier: true }, orderBy: { validUntil: "asc" }, take: 5 }),
    db.paymentRequest.count({ where: { ...reqScope(ctx), status: { in: ["approved", "scheduled"] } } }),
    db.approvalStep.count({ where: { decidedById: ctx.user.id, decision: "approved", decidedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } } }),
    canView(ctx, "clients") ? db.client.findMany({ where: { organizationId: O, status: { not: "inactive" } } }) : Promise.resolve([]),
    canView(ctx, "clients") ? db.cardcomTransaction.findMany({ where: { organizationId: O, status: "ok", date: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } } }) : Promise.resolve([]),
    (canView(ctx, "media") && hasMediaAccess(ctx)) ? db.mediaBudget.findMany({ where: { organizationId: O, month: cur } }) : Promise.resolve([]),
  ]);

  const spendByMonth = months.map((m) => paidReqs.filter((r) => r.paidAt && ym(r.paidAt) === m).reduce((s, r) => s + ils(r), 0));
  const ytd = paidReqs.filter((r) => r.paidAt && r.paidAt.getFullYear() === new Date().getFullYear()).reduce((s, r) => s + ils(r), 0);
  const byCat: Record<string, number> = {};
  paidReqs.filter((r) => r.paidAt && Date.now() - r.paidAt.getTime() < 90 * 86400000).forEach((r) => { const k = catLabel(r.supplier.category, locale); byCat[k] = (byCat[k] ?? 0) + ils(r); });
  const pendingApproval = openReqs.filter((r) => ["manager", "finance", "submitted"].includes(r.status)).reduce((s, r) => s + ils(r), 0);
  const ready = openReqs.filter((r) => ["approved", "scheduled"].includes(r.status)).reduce((s, r) => s + ils(r), 0);
  const overdue = dueSoon.filter((r) => r.dueDate && r.dueDate < new Date());
  const flow14 = dueSoon.reduce((s, r) => s + ils(r), 0);
  const exHigh = openEx.filter((e) => e.severity === "high").length;

  // approval times (last 60 days) by step kind
  const decided = await db.approvalStep.findMany({ where: { decision: "approved", decidedAt: { gte: new Date(Date.now() - 60 * 86400000) }, request: { organizationId: O } }, select: { kind: true, decidedAt: true, request: { select: { submittedAt: true } } } });
  const sla = ["manager", "finance", "cfo"].map((k) => {
    const xs = decided.filter((d) => d.kind === k && d.request.submittedAt && d.decidedAt).map((d) => Math.max(0, (d.decidedAt!.getTime() - d.request.submittedAt!.getTime()) / 86400000));
    return { k, avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, n: xs.length };
  });

  const revenue = cardcom.reduce((s, t) => s + t.amount, 0);
  const mediaApproved = mediaCur.reduce((s, b) => s + b.approved, 0), mediaSpent = mediaCur.reduce((s, b) => s + b.spent, 0);
  const hour = new Date().getHours();
  const greet = hour < 12 ? L("בוקר טוב", "Good morning") : hour < 18 ? L("צהריים טובים", "Good afternoon") : L("ערב טוב", "Good evening");

  const tasks = [
    { n: mySteps.length, label: L("דרישות ממתינות לאישורך", "requests awaiting your approval"), href: "/approvals", show: canView(ctx, "approvals") },
    { n: finCount, label: L("תשלומים מוכנים לביצוע", "payments ready to execute"), href: "/finance", show: canView(ctx, "finance") },
    { n: openExCount, label: L("חריגות דורשות החלטה", "exceptions need a decision"), href: "/exceptions", show: canView(ctx, "exceptions") },
    { n: expiring.length, label: L("אישורים לקראת פקיעה", "certificates expiring"), href: "/documents", show: canView(ctx, "documents") },
  ].filter((t) => t.show);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`${L("לוח בקרה", "Dashboard")} · ${monthLabel(cur, locale)}`}
        title={`${greet}, ${ctx.user.name.split(" ")[0]}`}
        subtitle={tasks.map((t) => `${t.n} ${t.label}`).join(" · ")}
        actions={canView(ctx, "payments") ? <ButtonLink href="/payments" variant="primary">{L("כל הדרישות", "All requests")}</ButtonLink> : undefined}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tasks.map((t) => (
          <Link key={t.href} href={t.href} className="card card-pad group flex items-center gap-3 transition-colors hover:border-line-2">
            <span className="num font-[family-name:var(--font-display)] text-[28px] font-semibold leading-none" style={{ direction: "inherit" }}>{t.n}</span>
            <span className="text-[13px] leading-snug text-ink-2 group-hover:text-ink">{t.label}</span>
          </Link>
        ))}
      </div>

      {canView(ctx, "payments") && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label={L("ממתין לאישור", "Awaiting approval")} value={money(pendingApproval)} sub={`${openReqs.filter((r) => ["manager", "finance"].includes(r.status)).length} ${L("דרישות", "requests")}`} href="/payments?view=pending" />
          <Kpi label={L("מוכן לתשלום", "Ready to pay")} value={money(ready)} sub={`${finCount} ${L("דרישות", "requests")}`} href="/finance" />
          <Kpi label={L("תזרים 14 יום", "14-day outflow")} value={money(flow14)} sub={`${dueSoon.length} ${L("מועדי תשלום", "due payments")}`} href="/calendar" />
          <Kpi label={L("באיחור", "Overdue")} value={overdue.length} tone={overdue.length ? "bad" : undefined} sub={overdue.length ? money(overdue.reduce((s, r) => s + ils(r), 0)) : L("אין תשלומים באיחור", "Nothing overdue")} href="/payments?view=overdue" />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {canView(ctx, "approvals") && (
          <Card title={L("דורש טיפול ממני", "Needs my action")} subtitle={`${mySteps.length} ${L("ממתינות", "pending")}`} actions={<ButtonLink href="/approvals" size="sm" variant="ghost">{L("כל התור", "Full queue")}</ButtonLink>} pad={false}>
            {mySteps.length === 0 ? (
              <Empty tone="positive" title={L("התור ריק", "Queue is clear")} body={L(`${approvedToday} דרישות אושרו על ידך היום. ההגשה הבאה תופיע כאן אוטומטית.`, `You approved ${approvedToday} requests today. The next submission will appear here automatically.`)} />
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {mySteps.slice(0, 6).map((s, i) => {
                  const r = s.request;
                  const flags = j<Flag[]>(r.flags, []);
                  const late = s.slaDueAt && s.slaDueAt < new Date();
                  return (
                    <li key={s.id}>
                      <Link href={`/payments/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-fill/60">
                        <Avatar name={r.supplier.name} tone={i} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2"><span className="truncate font-medium">{r.supplier.name}</span>{flags[0] && <Pill tone={flags[0].severity === "block" ? "bad" : "warn"}>{locale === "en" ? flags[0].en : flags[0].he}</Pill>}</div>
                          <div className="truncate text-[12.5px] text-ink-3"><span className="ltr">{r.number}</span> · {L("חשבונית", "Invoice")} <span className="ltr">{r.invoiceNumber}</span> · {ago(r.submittedAt, locale)}{late && <span className="text-bad-ink"> · {L("חריגת SLA", "SLA breached")}</span>}</div>
                        </div>
                        <StatusPill map={REQUEST_STATUS} value={r.status} locale={locale} />
                        <div className="num w-28 text-end font-medium">{money(r.total, r.currency)}</div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}

        {canView(ctx, "exceptions") && (
          <Card title={L("חריגות", "Exceptions")} subtitle={`${exHigh} ${L("בחומרה גבוהה", "high severity")}`} actions={<ButtonLink href="/exceptions" size="sm" variant="ghost">{L("מרכז חריגות", "Exception center")}</ButtonLink>} pad={false}>
            {openEx.length === 0 ? <Empty tone="positive" title={L("אין חריגות פתוחות", "No open exceptions")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {openEx.map((e) => (
                  <li key={e.id}><Link href={`/exceptions/${e.id}`} className="flex items-start gap-3 px-5 py-3 hover:bg-fill/60">
                    <span className={`mt-1.5 dot ${e.severity === "high" ? "dot-cross text-bad" : e.severity === "medium" ? "dot-hollow text-warn" : "dot-hollow text-ink-3"}`} />
                    <div className="min-w-0 flex-1"><div className="truncate text-[13.5px]">{e.title}</div><div className="text-[12px] text-ink-3">{label(SEVERITY, e.severity, locale)} · {ago(e.createdAt, locale)}</div></div>
                    {e.amount != null && <span className="num text-[13px] text-ink-2">{money(e.amount, e.currency)}</span>}
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      {canView(ctx, "payments") && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Card title={L("הוצאה על ספקים", "Supplier spend")} subtitle={`${L("שולם בפועל לפי חודש", "Actually paid, by month")} · ${L("מתחילת השנה", "Year to date")} ${money(ytd)}`}>
            <Bars labels={months.map((m) => monthLabel(m, locale).split(" ")[0].slice(0, 3))} series={[{ name: L("שולם", "Paid"), values: spendByMonth, color: "var(--series-1)" }]} unit="ils-compact" highlightLast />
          </Card>
          <Card title={L("פילוח לפי קטגוריה", "By category")} subtitle={L("90 הימים האחרונים", "Last 90 days")}>
            {Object.keys(byCat).length ? <Share parts={Object.entries(byCat).map(([label, value]) => ({ label, value }))} unit="ils" otherLabel={L("אחר", "Other")} /> : <Empty title={L("אין תשלומים בתקופה", "No payments in period")} />}
          </Card>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {canView(ctx, "finance") && (
          <Card title={L("תזרים תשלומים", "Payment outflow")} subtitle={L("14 הימים הקרובים", "Next 14 days")} actions={<ButtonLink href="/calendar" size="sm" variant="ghost">{L("יומן", "Calendar")}</ButtonLink>} pad={false}>
            {dueSoon.length === 0 ? <Empty title={L("אין מועדי תשלום קרובים", "No upcoming due dates")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {dueSoon.slice(0, 6).map((r) => {
                  const d = r.dueDate ? daysBetween(new Date(), r.dueDate) : 0;
                  return (
                    <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
                      <span className={`num w-14 text-[12px] ${d < 0 ? "text-bad-ink" : "text-ink-3"}`}>{date(r.dueDate).slice(0, 5)}</span>
                      <Link href={`/payments/${r.id}`} className="min-w-0 flex-1 truncate text-[13px] hover:text-accent">{r.supplier.name}</Link>
                      <StatusPill map={REQUEST_STATUS} value={d < 0 ? "exception" : r.status} locale={locale} />
                      <span className="num text-[13px]">{money(r.total, r.currency)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
        <Card title={L("זמני אישור", "Approval times")} subtitle={`${L("ממוצע 60 יום · יעד SLA", "60-day average · SLA target")} ${ctx.org.slaDays} ${L("ימים", "days")}`}>
          <ul className="space-y-3">
            {sla.map((s) => {
              const name = { manager: L("אישור מנהל", "Manager approval"), finance: L("אישור כספים", "Finance approval"), cfo: L("אישור CFO", "CFO approval") }[s.k];
              const over = s.avg != null && s.avg > ctx.org.slaDays;
              return (
                <li key={s.k}>
                  <div className="mb-1 flex justify-between text-[13px]"><span className="text-ink-2">{name}</span><span className={`num ${over ? "text-warn-ink" : ""}`}>{s.avg == null ? "—" : `${s.avg.toFixed(1)} ${L("ימים", "days")}`}</span></div>
                  <div className="h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${Math.min(100, ((s.avg ?? 0) / (ctx.org.slaDays * 2)) * 100)}%`, background: over ? "var(--warn)" : "var(--series-1)" }} /></div>
                </li>
              );
            })}
          </ul>
        </Card>
        {canView(ctx, "documents") && (
          <Card title={L("מסמכים לקראת פקיעה", "Expiring documents")} actions={<ButtonLink href="/documents" size="sm" variant="ghost">{L("הכל", "All")}</ButtonLink>} pad={false}>
            {expiring.length === 0 ? <Empty tone="positive" title={L("כל האישורים בתוקף", "All certificates valid")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {expiring.map((d) => {
                  const days = d.validUntil ? daysBetween(new Date(), d.validUntil) : 0;
                  return (
                    <li key={d.id} className="flex items-center gap-3 px-5 py-2.5">
                      <div className="min-w-0 flex-1"><div className="truncate text-[13px]">{d.supplier?.name}</div><div className="truncate text-[12px] text-ink-3">{d.name}</div></div>
                      <Pill tone={days < 0 ? "bad" : "warn"} shape={days < 0 ? "cross" : "hollow"}>{days < 0 ? L(`פג לפני ${-days} ימים`, `expired ${-days}d ago`) : L(`עוד ${days} ימים`, `in ${days} days`)}</Pill>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {canView(ctx, "clients") && sees(ctx, "profit") && (
          <Card title={L("כניסות מול יציאות", "In vs out")} subtitle={monthLabel(cur, locale)}>
            <div className="grid grid-cols-3 gap-4">
              <div><div className="text-[12px] text-ink-3">{L("נכנס מלקוחות", "From clients")}</div><div className="num mt-1 text-[20px] font-semibold">{money(revenue)}</div><div className="text-[12px] text-ink-3">{clients.length} {L("לקוחות פעילים", "active clients")}</div></div>
              <div><div className="text-[12px] text-ink-3">{L("יצא לספקים", "To suppliers")}</div><div className="num mt-1 text-[20px] font-semibold">{money(spendByMonth[spendByMonth.length - 1])}</div></div>
              <div><div className="text-[12px] text-ink-3">{L("פער", "Gap")}</div><div className={`num mt-1 text-[20px] font-semibold ${revenue - spendByMonth[spendByMonth.length - 1] < 0 ? "text-bad-ink" : "text-ok-ink"}`}>{money(revenue - spendByMonth[spendByMonth.length - 1])}</div></div>
            </div>
            {(canView(ctx, "media") && hasMediaAccess(ctx)) && mediaApproved > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <div className="mb-1.5 flex justify-between text-[13px]"><span className="text-ink-2">{L("תקציב מדיה שנוצל · כספי לקוח", "Media budget used · client money")}</span><span className="num">{money(mediaSpent)} / {money(mediaApproved)}</span></div>
                <div className="h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${Math.min(100, (mediaSpent / mediaApproved) * 100)}%`, background: mediaSpent > mediaApproved ? "var(--bad)" : "var(--series-1)" }} /></div>
              </div>
            )}
          </Card>
        )}
        <Card title={L("פעילות אחרונה", "Recent activity")} actions={canView(ctx, "audit") ? <ButtonLink href="/audit" size="sm" variant="ghost">{L("יומן ביקורת", "Audit log")}</ButtonLink> : undefined} pad={false}>
          {activity.length === 0 ? <Empty title={L("עוד אין פעילות", "No activity yet")} /> : (
            <ul className="divide-y divide-[var(--line)]">
              {activity.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                  <span className="font-medium">{a.actorName}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-2">{auditLabel(a.action, locale)} · <span className="ltr">{a.entityLabel ?? ""}</span></span>
                  <span className="text-[12px] text-ink-3">{ago(a.createdAt, locale)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
