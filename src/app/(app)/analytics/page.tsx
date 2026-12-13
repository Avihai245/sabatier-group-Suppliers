import { InsightsTabs } from "@/components/SectionTabs";
import Link from "next/link";
import { requireUser, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, ym, addMonths, pct, num } from "@/lib/format";
import { Card, Kpi, PageHeader, ButtonLink, Empty, Denied, Notice, clsx } from "@/components/ui";
import { Bars, Share, Ranked } from "@/components/charts";
import { catLabel, deptLabel, pair, EXCEPTION_TYPES } from "@/lib/status";
import { reqScope, deptLimit, toIls, rangeOf, RANGE_KEYS, RANGE_LABEL, READY, stepDurations, STEP_LABEL, type RangeKey } from "@/lib/insight";

const DIMS = ["category", "department", "supplier", "currency"] as const;
type Dim = (typeof DIMS)[number];

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "analytics")) return <Denied screen={L("אנליטיקה", "Analytics")} locale={locale} />;
  const sp = await searchParams;
  const range = (RANGE_KEYS.includes(sp.range as RangeKey) ? sp.range : "ytd") as RangeKey;
  const by = (DIMS.includes(sp.by as Dim) ? sp.by : "category") as Dim;
  const { from, to, months: rangeMonths } = rangeOf(range);
  const rate = ctx.org.usdRate;
  const scope = reqScope(ctx);
  const limit = deptLimit(ctx);
  const cur = ym();
  const trendMonths = rangeMonths.length >= 6 ? rangeMonths : Array.from({ length: 6 }, (_, i) => addMonths(cur, i - 5));
  const trendFrom = new Date(Number(trendMonths[0].slice(0, 4)), Number(trendMonths[0].slice(5)) - 1, 1);

  const [paid, submitted, approvedOpen, decided, exceptions] = await Promise.all([
    db.paymentRequest.findMany({ where: { ...scope, status: "paid", paidAt: { gte: trendFrom < from ? trendFrom : from, lt: to } }, include: { supplier: { select: { id: true, name: true, category: true, number: true } } } }),
    db.paymentRequest.findMany({ where: { ...scope, kind: "invoice", status: { not: "draft" }, submittedAt: { gte: from, lt: to } }, select: { id: true, submittedAt: true, approvedAt: true } }),
    db.paymentRequest.findMany({ where: { ...scope, status: { in: READY } }, select: { total: true, currency: true, rateAtApproval: true, approvedAt: true, createdAt: true } }),
    db.paymentRequest.findMany({ where: { ...scope, submittedAt: { not: null }, steps: { some: { decidedAt: { gte: from, lt: to } } } }, select: { submittedAt: true, steps: { select: { kind: true, order: true, decision: true, decidedAt: true, slaDueAt: true } } } }),
    db.exception.findMany({ where: { organizationId: ctx.org.id, createdAt: { gte: from, lt: to }, ...(limit ? { OR: [{ supplier: { department: { in: limit } } }] } : {}) }, select: { type: true, requestId: true, status: true } }),
  ]);

  const inRange = paid.filter((r) => r.paidAt! >= from && r.paidAt! < to);
  const paidSum = inRange.reduce((s, r) => s + toIls(r, rate), 0);
  const approvalDays = submitted.filter((r) => r.approvedAt && r.submittedAt).map((r) => (r.approvedAt!.getTime() - r.submittedAt!.getTime()) / 86400000);
  const avgApproval = approvalDays.length ? approvalDays.reduce((a, b) => a + b, 0) / approvalDays.length : null;
  const reqWithEx = new Set(exceptions.filter((e) => e.requestId).map((e) => e.requestId));
  const exRate = submitted.length ? (submitted.filter((r) => reqWithEx.has(r.id)).length / submitted.length) * 100 : null;

  // breakdown
  const keyOf = (r: (typeof inRange)[number]): [string, string, string?] => {
    if (by === "category") return [r.supplier.category ?? "-", catLabel(r.supplier.category, locale)];
    if (by === "department") return [r.department ?? "-", deptLabel(r.department, locale)];
    if (by === "supplier") return [r.supplier.id, r.supplier.name, `/suppliers/${r.supplier.id}`];
    return [r.currency, r.currency];
  };
  const groups = new Map<string, { label: string; value: number; n: number; orig: number; href?: string }>();
  for (const r of inRange) {
    const [k, lab, href] = keyOf(r);
    const g = groups.get(k) ?? { label: lab, value: 0, n: 0, orig: 0, href };
    g.value += toIls(r, rate); g.n += 1; g.orig += r.total;
    groups.set(k, g);
  }
  const rows = [...groups.values()].sort((a, b) => b.value - a.value);

  // monthly trend: paid vs approved-not-paid (by approval month)
  const paidByMonth = trendMonths.map((m) => paid.filter((r) => ym(r.paidAt!) === m).reduce((s, r) => s + toIls(r, rate), 0));
  const openByMonth = trendMonths.map((m) => approvedOpen.filter((r) => ym(r.approvedAt ?? r.createdAt) === m).reduce((s, r) => s + toIls(r, rate), 0));
  const openTotal = approvedOpen.reduce((s, r) => s + toIls(r, rate), 0);

  // top suppliers
  const topMap = new Map<string, { label: string; value: number; n: number; cat: string | null }>();
  for (const r of inRange) {
    const t = topMap.get(r.supplierId) ?? { label: r.supplier.name, value: 0, n: 0, cat: r.supplier.category };
    t.value += toIls(r, rate); t.n += 1; topMap.set(r.supplierId, t);
  }
  const top = [...topMap.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 8);

  // exceptions by type
  const exByType = Object.entries(exceptions.reduce<Record<string, number>>((a, e) => ((a[e.type] = (a[e.type] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);

  // approval time by step vs SLA
  const durs = stepDurations(decided, from, to);
  const steps = Object.keys(STEP_LABEL).map((k) => {
    const xs = durs.filter((d) => d.kind === k);
    return { k, n: xs.length, avg: xs.length ? xs.reduce((a, b) => a + b.days, 0) / xs.length : null, late: xs.filter((x) => x.late).length };
  }).filter((s) => s.n > 0);
  const sla = ctx.org.slaDays;

  const rangeText = `${monthLabel(rangeMonths[0], locale)}${rangeMonths.length > 1 ? ` – ${monthLabel(rangeMonths[rangeMonths.length - 1], locale)}` : ""}`;
  const q = (o: Record<string, string>) => `/analytics?${new URLSearchParams({ range, by, ...o })}`;
  const dimLabel: Record<Dim, string> = { category: L("קטגוריה", "Category"), department: L("מחלקה", "Department"), supplier: L("ספק", "Supplier"), currency: L("מטבע", "Currency") };
  const reportRange = range === "month" ? "cur" : range === "quarter" ? "q" : range;

  return (
    <div className="space-y-6">
      <InsightsTabs current="/analytics" />
      <PageHeader
        kicker={L("דוחות ותובנות", "Reports & insights")}
        title={L("אנליטיקה", "Analytics")}
        subtitle={`${L("הוצאה על ספקים: פילוחים, מגמות, ספקים מובילים וזמני אישור", "Supplier spend: breakdowns, trends, top suppliers and approval times")} · ${rangeText}`}
        actions={<>
          <nav className="seg" aria-label={L("טווח", "Range")}>
            {RANGE_KEYS.map((k) => <Link key={k} href={q({ range: k })} scroll={false} aria-current={k === range ? "page" : undefined}>{L(...RANGE_LABEL[k])}</Link>)}
          </nav>
          {canView(ctx, "reports") && <ButtonLink href={`/reports?type=payments&range=${reportRange}`} variant="primary">{L("בניית דוח", "Build report")}</ButtonLink>}
        </>}
      />
      {limit && <Notice tone="info">{L("מוצגים נתוני המחלקות שלך בלבד", "Showing your departments only")}: {limit.map((d) => deptLabel(d, locale)).join(", ")}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("שולם בתקופה", "Paid in period")} value={money(paidSum)} sub={`${inRange.length} ${L("תשלומים", "payments")}`} />
        <Kpi label={L("זמן אישור ממוצע", "Avg approval time")} value={avgApproval == null ? "—" : `${num(avgApproval, 1)} ${L("ימים", "days")}`} tone={avgApproval != null && avgApproval > sla ? "warn" : undefined} sub={`${L("יעד SLA לשלב", "SLA per step")} ${sla} ${L("ימים", "days")}`} />
        <Kpi label={L("חשבוניות שהוגשו", "Invoices submitted")} value={num(submitted.length)} sub={`${approvalDays.length} ${L("אושרו", "approved")}`} />
        <Kpi label={L("שיעור חריגות", "Exception rate")} value={pct(exRate, 0)} tone={exRate != null && exRate > 15 ? "warn" : undefined} sub={`${submitted.filter((r) => reqWithEx.has(r.id)).length}/${submitted.length} ${L("חשבוניות עם חריגה", "invoices with an exception")} · ${exceptions.length} ${L("חריגות נפתחו", "opened")}`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card title={L("פילוח הוצאה", "Spend breakdown")} subtitle={`${L("שולם בפועל לפי", "Actually paid by")} ${dimLabel[by]} · ${L("בש״ח", "in ILS")}`}
          actions={<nav className="seg">{DIMS.map((d) => <Link key={d} href={q({ by: d })} scroll={false} aria-current={d === by ? "page" : undefined}>{dimLabel[d]}</Link>)}</nav>}>
          {rows.length === 0 ? <Empty title={L("אין תשלומים בטווח", "No payments in this range")} body={L("נסו טווח רחב יותר.", "Try a wider range.")} action={range !== "12m" ? <ButtonLink href={q({ range: "12m" })} size="sm">{L("12 חודשים", "12 months")}</ButtonLink> : undefined} /> : (
            <div className="grid gap-6 lg:grid-cols-2">
              <Share parts={rows.map((r) => ({ label: r.label, value: r.value }))} unit="ils" otherLabel={L("אחר", "Other")} />
              <div className="scroll-x -mx-2">
                <table className="tbl">
                  <thead><tr><th>{dimLabel[by]}</th><th className="text-end">{L("תשלומים", "Payments")}</th><th className="text-end">{L("סכום", "Amount")}</th><th className="text-end">%</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <td className="max-w-[180px] truncate">{r.href && canView(ctx, "suppliers") ? <Link className="hover:text-accent" href={r.href}>{r.label}</Link> : r.label}</td>
                        <td className="text-end"><span className="num">{r.n}</span></td>
                        <td className="text-end"><span className="num">{money(r.value)}</span>{by === "currency" && r.label !== "ILS" && <div className="num text-[11.5px] text-ink-3">{money(r.orig, r.label)}</div>}</td>
                        <td className="text-end"><span className="num text-ink-3">{pct((r.value / (paidSum || 1)) * 100)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
        <Card title={L("ספקים מובילים", "Top suppliers")} subtitle={L("לפי סכום ששולם בתקופה", "By amount paid in period")}>
          {top.length === 0 ? <Empty title={L("אין תשלומים בטווח", "No payments in this range")} /> : (
            <Ranked unit="ils" rows={top.map(([id, t]) => ({ label: t.label, value: t.value, sub: `${catLabel(t.cat, locale)} · ${t.n} ${L("חשבוניות", "invoices")}`, href: canView(ctx, "suppliers") ? `/suppliers/${id}` : undefined }))} />
          )}
        </Card>
      </div>

      <Card title={L("מגמה חודשית", "Monthly trend")} subtitle={`${L("שולם מול מאושר וטרם שולם (לפי חודש אישור)", "Paid vs approved-not-paid (by approval month)")} · ${L("ממתין לתשלום כעת", "awaiting payment now")} ${money(openTotal)}`}>
        <Bars labels={trendMonths.map((m) => monthLabel(m, locale).split(" ")[0].slice(0, locale === "en" ? 3 : 6))}
          series={[{ name: L("שולם", "Paid"), values: paidByMonth }, { name: L("מאושר וטרם שולם", "Approved, not paid"), values: openByMonth }]} unit="ils-compact" height={200} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={L("חריגות לפי סוג", "Exceptions by type")} subtitle={`${exceptions.length} ${L("חריגות שנפתחו בתקופה", "exceptions opened in period")} · ${exceptions.filter((e) => e.status === "open").length} ${L("עדיין פתוחות", "still open")}`}
          actions={canView(ctx, "exceptions") ? <ButtonLink href="/exceptions" size="sm" variant="ghost">{L("מרכז חריגות", "Exception center")}</ButtonLink> : undefined}>
          {exByType.length === 0 ? <Empty tone="positive" title={L("לא נפתחו חריגות בתקופה", "No exceptions in this period")} /> : (
            <ul className="space-y-3">
              {exByType.map(([t, n]) => (
                <li key={t}>
                  <div className="mb-1 flex items-baseline gap-2 text-[13px]"><span className="flex-1 text-ink-2">{pair(EXCEPTION_TYPES, t, locale)}</span><span className="num text-ink-3">{pct((n / exceptions.length) * 100)}</span><span className="num w-8 text-end">{n}</span></div>
                  <div className="h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${(n / exByType[0][1]) * 100}%`, background: "var(--series-1)" }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={L("זמן החלטה בכל שלב", "Decision time per step")} subtitle={`${L("ממוצע ימים להחלטה בכל שלב, מול יעד האישור", "Average days to decision vs SLA target")} ${sla} ${L("ימים", "days")}`}>
          {steps.length === 0 ? <Empty title={L("לא התקבלו החלטות בתקופה", "No decisions in this period")} /> : (
            <ul className="space-y-4">
              {steps.map((s) => {
                const over = (s.avg ?? 0) > sla;
                const scale = Math.max(sla * 2, ...steps.map((x) => x.avg ?? 0));
                return (
                  <li key={s.k}>
                    <div className="mb-1 flex items-baseline gap-2 text-[13px]">
                      <span className="flex-1 text-ink-2">{L(...STEP_LABEL[s.k])} <span className="text-[12px] text-ink-3">· {s.n} {L("החלטות", "decisions")}{s.late ? ` · ${s.late} ${L("מעל SLA", "over SLA")}` : ""}</span></span>
                      <span className={clsx("num", over && "text-warn-ink")}>{num(s.avg ?? 0, 1)} {L("ימים", "days")}</span>
                    </div>
                    <div className="relative h-[6px] rounded-[4px] bg-fill">
                      <div className="h-full rounded-[4px]" style={{ width: `${Math.min(100, ((s.avg ?? 0) / scale) * 100)}%`, background: over ? "var(--warn)" : "var(--series-1)" }} />
                      <div className="absolute -top-1 h-[14px] w-[2px] bg-ink-3" style={{ insetInlineStart: `${(sla / scale) * 100}%` }} title={`SLA ${sla}`} />
                    </div>
                  </li>
                );
              })}
              <li className="flex items-center gap-2 text-[12px] text-ink-3"><span className="inline-block h-3 w-[2px] bg-ink-3" /> {L("קו יעד האישור", "SLA target line")}</li>
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
