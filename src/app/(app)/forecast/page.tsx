import { requireUser, canView, sees } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, ym, addMonths, ago } from "@/lib/format";
import { Card, Kpi, PageHeader, Denied, Notice, ButtonLink } from "@/components/ui";
import { ForecastLine } from "@/components/charts2";
import { buildForecast, reqScope, toIls, quarterOf } from "@/lib/insight";
import { Simulator, type Baseline, type Params } from "./Simulator";

export default async function ForecastPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "forecast")) return <Denied screen={L("תחזית וסימולציה", "Forecast & simulation")} locale={locale} />;
  const fc = await buildForecast(ctx, 6);
  const cur = ym();
  const short = (m: string) => { const s = monthLabel(m, locale); return locale === "en" ? s.slice(0, 3) + " " + m.slice(2, 4) : s.split(" ")[0]; };

  const next = fc.months[0];
  const nq = quarterOf(next.month);
  const qMonths = fc.months.filter((m) => { const q = quarterOf(m.month); return q.y === nq.y && q.q === nq.q; });
  const qSum = qMonths.reduce((a, m) => a + m.forecast, 0);
  const half = fc.months.reduce((a, m) => a + m.forecast, 0);
  const hist = fc.history.slice(-6);
  const points = [
    ...hist.map((h) => ({ label: short(h.month), actual: Math.round(h.paid) })),
    ...fc.months.map((m) => ({ label: short(m.month), forecast: Math.round(m.forecast), lo: Math.round(m.lo), hi: Math.round(m.hi) })),
  ];

  // ───── simulator baseline (only for users who may see revenue / profit) ─────
  const showSim = sees(ctx, "profit");
  let baseline: Baseline | null = null;
  let saved: { id: string; name: string; params: Params; cash: number | null; when: string; by: string; mine: boolean }[] = [];
  if (showSim) {
    const O = ctx.org.id;
    const from3 = new Date(new Date().getFullYear(), new Date().getMonth() - 3, 1), to3 = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const [clients, tx, mb, paid, sc] = await Promise.all([
      db.client.findMany({ where: { organizationId: O, status: "active" } }),
      db.cardcomTransaction.findMany({ where: { organizationId: O, status: "ok", date: { gte: from3, lt: to3 } } }),
      db.mediaBudget.findMany({ where: { organizationId: O, month: { in: [cur, addMonths(cur, -1)] } } }),
      db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: "paid", paidAt: { gte: from3, lt: to3 } }, select: { total: true, currency: true, rateAtPayment: true, rateAtApproval: true } }),
      db.savedScenario.findMany({ where: { organizationId: O }, orderBy: { createdAt: "desc" }, take: 12 }),
    ]);
    // per active client: average monthly Cardcom charges over the last 3 complete months, else the contracted retainer
    const baseIn = clients.reduce((a, c) => { const s = tx.filter((t) => t.clientId === c.id).reduce((x, t) => x + t.amount, 0); return a + (s > 0 ? s / 3 : c.retainer); }, 0);
    const activeIds = new Set(clients.map((c) => c.id));
    const mbMonth = mb.some((b) => b.month === cur) ? cur : addMonths(cur, -1);
    const mediaFee = mb.filter((b) => b.month === mbMonth && activeIds.has(b.clientId)).reduce((a, b) => a + (b.approved * b.feePct) / 100, 0);
    const costIls = paid.filter((r) => r.currency !== "USD").reduce((a, r) => a + toIls(r, ctx.org.usdRate), 0) / 3;
    const costUsd = paid.filter((r) => r.currency === "USD").reduce((a, r) => a + r.total, 0) / 3;
    baseline = { baseIn, mediaFee: Math.min(mediaFee, baseIn), costIls, costUsd, usdRate: ctx.org.usdRate, clients: clients.length, monthLabels: Array.from({ length: 12 }, (_, i) => monthLabel(addMonths(cur, i + 1), locale)) };
    const users = await db.user.findMany({ where: { id: { in: sc.map((s) => s.createdBy ?? "") } }, select: { id: true, name: true } });
    saved = sc.map((s) => ({ id: s.id, name: s.name, params: j<Params>(s.params, {} as Params), cash: j<{ cash?: number }>(s.result, {}).cash ?? null, when: ago(s.createdAt, locale), by: users.find((u) => u.id === s.createdBy)?.name ?? "—", mine: s.createdBy === ctx.user.id || ctx.role === "admin" }));
  }
  const defaults: Params = { newClients: 2, retainer: 15000, churn: 4, supGrowth: 2, mediaChange: 0, usd: Math.round((ctx.org.usdRate) * 20) / 20, delay: 0, months: 6 };
  const tone = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", info: "var(--accent)" } as const;

  return (
    <div className="space-y-6">
      <PageHeader kicker={L("תכנון פיננסי", "Financial planning")} title={L("תחזית וסימולציה", "Forecast & simulation")}
        subtitle={L("התחזית נבנית מהיסטוריית התשלומים, התחייבויות קבועות, תקציבים פתוחים ודרישות בתור", "Built from payment history, recurring commitments, open budgets and queued requests")}
        actions={canView(ctx, "analytics") ? <ButtonLink href="/calendar">{L("יומן פיננסי", "Financial calendar")}</ButtonLink> : undefined} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi label={`${L("צפוי לצאת בחודש הבא", "Expected next month")} · ${monthLabel(next.month, locale)}`} value={money(next.forecast)} sub={`${L("מתוכם מחויב", "committed")} ${money(next.committed)}`} />
        <Kpi label={`${L("רבעון", "Q")}${locale === "en" ? "" : " "}${nq.q} · ${nq.y}`} value={money(qSum)} sub={`${qMonths.length} ${L("חודשים בטווח התחזית", "months in the forecast window")}`} />
        <Kpi label={L("חצי שנה קדימה", "Next six months")} value={money(half)} sub={`${monthLabel(fc.months[0].month, locale)} – ${monthLabel(fc.months[fc.months.length - 1].month, locale)}`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card title={L("תשלומי ספקים צפויים", "Expected supplier payments")} subtitle={L("שולם בפועל ב־6 החודשים האחרונים, ותחזית ל־6 הבאים עם טווח ביטחון", "Actually paid in the last 6 months, and the forecast for the next 6 with a confidence range")}>
          <ForecastLine points={points} labels={{ actual: L("שולם בפועל", "Actually paid"), forecast: L("תחזית", "Forecast"), band: L("טווח ביטחון", "Confidence range") }} />
          <div className="scroll-x mt-4 rounded-[10px] border border-line">
            <table className="tbl">
              <thead><tr><th>{L("חודש", "Month")}</th><th className="text-end">{L("תחזית", "Forecast")}</th><th className="text-end">{L("טווח", "Range")}</th><th className="text-end">{L("מחויב", "Committed")}</th><th className="text-end">{L("קצב שוטף", "Run-rate")}</th></tr></thead>
              <tbody>
                {fc.months.map((m) => (
                  <tr key={m.month}>
                    <td>{monthLabel(m.month, locale)}</td>
                    <td className="text-end"><span className="num font-medium">{money(m.forecast)}</span></td>
                    <td className="text-end"><span className="num text-ink-3">{money(m.lo)} – {money(m.hi)}</span></td>
                    <td className="text-end"><span className="num">{money(m.committed)}</span></td>
                    <td className="text-end"><span className="num text-ink-2">{money(m.runRate)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 text-[12px] text-ink-3">{L("לכל ספק: הגבוה מבין המחויב (דרישות פתוחות לפי מועד, התחייבויות קבועות, יתרות תקציב פתוחות) לבין הקצב השוטף (ממוצע משוקלל של 3 ו־6 חודשים).", "Per supplier: the higher of committed (open requests by due date, recurring commitments, open budget remainders) and run-rate (weighted 3- and 6-month average).")}</div>
        </Card>
        <Card title={L("תובנות חיזוי", "Forecast insights")}>
          <ul className="space-y-3">
            {fc.insights.map((x, i) => (
              <li key={i} className="flex gap-2.5 text-[13.5px] leading-relaxed">
                <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ background: tone[x.tone] }} />
                <span>{locale === "en" ? x.en : x.he}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title={L("סימולטור תרחישים", "Scenario simulator")}
        subtitle={baseline ? `${L("בסיס", "Baseline")}: ${money(baseline.baseIn)} ${L("הכנסה חודשית מ־", "monthly inflow from ")}${baseline.clients} ${L("לקוחות פעילים", "active clients")} · ${money(baseline.costIls + baseline.costUsd * baseline.usdRate)} ${L("עלות ספקים חודשית", "monthly supplier cost")}${baseline.costUsd ? ` (${L("מתוכה", "incl.")} $${Math.round(baseline.costUsd).toLocaleString("en-US")})` : ""}` : undefined}>
        {baseline ? (
          <>
            <Simulator baseline={baseline} defaults={defaults} saved={saved} />
            <div className="mt-4 text-[12px] text-ink-3">{L("הסימולציה אינה משנה נתונים במערכת. היא מבוססת על לקוחות פעילים (חיובי קארדקום ב־3 החודשים האחרונים, או הריטיינר), עמלות מדיה, ותשלומי ספקים בפועל; עלות ישירה ללקוח חדש מוערכת ב־42% מהריטיינר.", "The simulation does not change any data. It is based on active clients (Cardcom charges over the last 3 months, or the retainer), media fees and actual supplier payments; direct cost per new client is assumed at 42% of its retainer.")}</div>
          </>
        ) : (
          <Notice tone="info" title={L("הסימולטור כולל נתוני הכנסות ורווחיות", "The simulator includes revenue and margin data")}>{L("נתוני רווחיות גלויים לתפקידי כספים והנהלה בלבד. לבקשת הרשאה פנו למנהל המערכת.", "Profit data is visible to finance and management roles only. Ask your admin for access.")}</Notice>
        )}
      </Card>
    </div>
  );
}
