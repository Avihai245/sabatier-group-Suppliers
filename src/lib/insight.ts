// Shared aggregations for the planning & insight module (analytics, calendar, reports, forecast, AI).
// Everything is computed from real rows, tenant-scoped, and narrowed to the user's departments for
// department managers (a dept manager sees spend of his own departments only).
import "server-only";
import type { Prisma, PaymentRequest } from "@prisma/client";
import { db, j } from "./db";
import type { Ctx } from "./auth";
import { ym, addMonths } from "./format";

/** Departments the user is limited to (null = no limit). */
export function deptLimit(ctx: Ctx): string[] | null {
  if (ctx.role !== "dept") return null;
  const d = j<string[]>(ctx.user.departments, []);
  return d.length ? d : null;
}

/** Base where-clause for payment requests the user may aggregate. */
export function reqScope(ctx: Ctx): Prisma.PaymentRequestWhereInput {
  const d = deptLimit(ctx);
  return { organizationId: ctx.org.id, ...(d ? { department: { in: d } } : {}) };
}

/** Supplier scope (department managers: suppliers of their departments). */
export function supScope(ctx: Ctx): Prisma.SupplierWhereInput {
  const d = deptLimit(ctx);
  return { organizationId: ctx.org.id, ...(d ? { department: { in: d } } : {}) };
}

/** Amount in ILS. USD uses the rate locked at payment / approval, else the org rate. */
export function toIls(r: { total: number; currency: string; rateAtPayment?: number | null; rateAtApproval?: number | null }, orgRate: number) {
  if (r.currency === "ILS") return r.total;
  if (r.currency === "USD") return r.total * (r.rateAtPayment ?? r.rateAtApproval ?? orgRate);
  return r.total;
}
export const amtIls = (amount: number, currency: string, orgRate: number) => (currency === "USD" ? amount * orgRate : amount);

export const IN_APPROVAL = ["submitted", "review", "manager", "finance", "exception", "changes", "hold"];
export const READY = ["approved", "scheduled"];
export const OPEN = [...IN_APPROVAL, ...READY, "failed"];

// ───────── Ranges ─────────
export type RangeKey = "month" | "quarter" | "ytd" | "12m";
export const RANGE_KEYS: RangeKey[] = ["month", "quarter", "ytd", "12m"];
export function rangeOf(key: RangeKey, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth();
  const from = key === "month" ? new Date(y, m, 1) : key === "quarter" ? new Date(y, Math.floor(m / 3) * 3, 1) : key === "ytd" ? new Date(y, 0, 1) : new Date(y, m - 11, 1);
  const to = new Date(y, m + 1, 1); // exclusive
  const months: string[] = [];
  for (let cur = ym(from); cur <= ym(now); cur = addMonths(cur, 1)) months.push(cur);
  return { from, to, months };
}
export const RANGE_LABEL: Record<RangeKey, [string, string]> = {
  month: ["החודש", "This month"], quarter: ["הרבעון", "This quarter"], ytd: ["מתחילת השנה", "Year to date"], "12m": ["12 חודשים", "12 months"],
};

export const quarterOf = (ymStr: string) => { const [y, m] = ymStr.split("-").map(Number); return { y, q: Math.floor((m - 1) / 3) + 1 }; };

// ───────── Approval times ─────────
type StepLite = { kind: string; order: number; decision: string; decidedAt: Date | null; slaDueAt: Date | null };
/** Days each decided step took (from the previous decision, or from submission for the first step). */
export function stepDurations(reqs: (Pick<PaymentRequest, "submittedAt"> & { steps: StepLite[] })[], from?: Date, to?: Date) {
  const out: { kind: string; days: number; late: boolean; decidedAt: Date }[] = [];
  for (const r of reqs) {
    if (!r.submittedAt) continue;
    let start = r.submittedAt;
    for (const s of [...r.steps].sort((a, b) => a.order - b.order)) {
      if (!s.decidedAt || !["approved", "rejected", "changes"].includes(s.decision)) continue;
      const days = Math.max(0, (s.decidedAt.getTime() - start.getTime()) / 86400000);
      if ((!from || s.decidedAt >= from) && (!to || s.decidedAt < to)) out.push({ kind: s.kind, days, late: !!s.slaDueAt && s.decidedAt > s.slaDueAt, decidedAt: s.decidedAt });
      start = s.decidedAt;
    }
  }
  return out;
}
export const STEP_LABEL: Record<string, [string, string]> = {
  manager: ["אישור מנהל", "Manager approval"], finance: ["אישור כספים", "Finance approval"], cfo: ["אישור CFO", "CFO approval"],
  ceo: ["אישור מנכ״ל", "CEO approval"], legal: ["אישור משפטי", "Legal approval"],
};

// ───────── Forecast ─────────
export type ForecastMonth = { month: string; forecast: number; committed: number; runRate: number; lo: number; hi: number; usd: number; bySupplier: Record<string, number> };
export type Forecast = {
  months: ForecastMonth[];
  history: { month: string; paid: number }[];
  insights: { tone: "ok" | "warn" | "bad" | "info"; he: string; en: string }[];
  suppliers: Record<string, string>;
};

/** Six-month supplier outflow forecast: per supplier max(known commitments, trailing run-rate). */
export async function buildForecast(ctx: Ctx, horizon = 6): Promise<Forecast> {
  const O = ctx.org.id, rate = ctx.org.usdRate;
  const now = new Date();
  const cur = ym(now);
  const histMonths = Array.from({ length: 12 }, (_, i) => addMonths(cur, i - 11));
  const fMonths = Array.from({ length: horizon }, (_, i) => addMonths(cur, i + 1));
  const scope = reqScope(ctx);
  const d = deptLimit(ctx);
  const [paid, open, recurring, budgets, docs] = await Promise.all([
    db.paymentRequest.findMany({ where: { ...scope, status: { in: ["paid"] }, paidAt: { gte: new Date(now.getFullYear(), now.getMonth() - 11, 1) } }, select: { supplierId: true, total: true, currency: true, rateAtPayment: true, rateAtApproval: true, paidAt: true, supplier: { select: { name: true } } } }),
    db.paymentRequest.findMany({ where: { ...scope, status: { in: OPEN } }, select: { id: true, supplierId: true, total: true, currency: true, rateAtApproval: true, dueDate: true, status: true, source: true, billingMonth: true, supplier: { select: { name: true } } } }),
    db.recurringCommitment.findMany({ where: { organizationId: O, active: true, ...(d ? { supplier: { department: { in: d } } } : {}) }, include: { supplier: { select: { name: true } } } }),
    db.supplierBudget.findMany({ where: { organizationId: O, status: "open", ...(d ? { supplier: { department: { in: d } } } : {}) }, include: { supplier: { select: { name: true } } } }),
    db.document.findMany({ where: { organizationId: O, required: true, validUntil: { lte: new Date(Date.now() + 45 * 86400000) }, supplierId: { not: null } }, select: { supplierId: true, validUntil: true } }),
  ]);
  const names: Record<string, string> = {};
  const hist: Record<string, Record<string, number>> = {}; // supplier → month → ILS
  for (const r of paid) {
    names[r.supplierId] = r.supplier.name;
    const m = ym(r.paidAt!);
    (hist[r.supplierId] ??= {})[m] = (hist[r.supplierId][m] ?? 0) + toIls(r, rate);
  }
  const usdShare: Record<string, number> = {};
  for (const r of paid) if (r.currency === "USD") usdShare[r.supplierId] = 1;

  // known amounts per supplier per forecast month
  const known: Record<string, Record<string, number>> = {};
  const add = (s: string, m: string, v: number) => { (known[s] ??= {})[m] = (known[s][m] ?? 0) + v; };
  const first = fMonths[0];
  for (const r of open) {
    names[r.supplierId] = r.supplier.name;
    let m = r.dueDate ? ym(r.dueDate) : first;
    if (m <= cur) {
      // due this month or overdue: lands in the current month, outside the forecast window — unless it is still in approval
      if (!READY.includes(r.status) && r.status !== "failed") m = first; else continue;
    }
    if (m > fMonths[fMonths.length - 1]) continue;
    add(r.supplierId, m, toIls(r, rate));
    if (r.currency === "USD") usdShare[r.supplierId] = 1;
  }
  const recurringBy: Record<string, string[]> = {};
  for (const c of recurring) {
    names[c.supplierId] = c.supplier.name;
    for (const m of fMonths) {
      if (c.startMonth > m || (c.endMonth && c.endMonth < m)) continue;
      // a request for this commitment already in the queue counts once
      const has = open.some((r) => r.supplierId === c.supplierId && r.billingMonth === m && r.source === "recurring");
      if (!has) add(c.supplierId, m, amtIls(c.amount, c.currency, rate));
      (recurringBy[c.supplierId] ??= []).push(m);
    }
  }
  for (const b of budgets) {
    names[b.supplierId] = b.supplier.name;
    const rem = Math.max(0, b.budget - b.used);
    if (!rem) continue;
    const m = b.month <= cur ? first : b.month;
    if (m <= fMonths[fMonths.length - 1]) add(b.supplierId, m, rem);
  }

  // trailing run-rate (seasonality-light): 60% last 3 months + 40% last 6 months, zeros included
  const runRate: Record<string, number> = {};
  for (const [s, byM] of Object.entries(hist)) {
    const last = (n: number) => Array.from({ length: n }, (_, i) => byM[addMonths(cur, -i)] ?? 0).reduce((a, b) => a + b, 0) / n;
    // the current month is partial: use the 3/6 complete months before it, plus this month only if already larger
    const prev = (n: number) => Array.from({ length: n }, (_, i) => byM[addMonths(cur, -1 - i)] ?? 0).reduce((a, b) => a + b, 0) / n;
    runRate[s] = Math.max(0.6 * prev(3) + 0.4 * prev(6), 0.6 * last(3) + 0.4 * last(6));
    // recurring suppliers are fully described by their commitment
    if (recurringBy[s]) runRate[s] = 0;
  }

  const sups = new Set([...Object.keys(known), ...Object.keys(runRate)]);
  const months: ForecastMonth[] = fMonths.map((m, i) => {
    const bySupplier: Record<string, number> = {};
    let committed = 0, rr = 0, usd = 0;
    for (const s of sups) {
      const k = known[s]?.[m] ?? 0, r = runRate[s] ?? 0;
      const v = Math.max(k, r);
      if (v > 0) bySupplier[s] = v;
      committed += k; rr += r;
      if (usdShare[s]) usd += v / rate;
    }
    const forecast = Object.values(bySupplier).reduce((a, b) => a + b, 0);
    const spread = 0.08 + i * 0.03;
    return { month: m, forecast, committed, runRate: rr, lo: forecast * (1 - spread), hi: forecast * (1 + spread), usd, bySupplier };
  });
  const history = histMonths.map((m) => ({ month: m, paid: Object.values(hist).reduce((a, byM) => a + (byM[m] ?? 0), 0) }));

  // ───── rule-based insights ─────
  const insights: Forecast["insights"] = [];
  const avg = months.reduce((a, b) => a + b.forecast, 0) / (months.length || 1);
  const big = [...months].sort((a, b) => b.forecast - a.forecast)[0];
  if (big && big.forecast > 0) {
    const p = avg ? Math.round(((big.forecast - avg) / avg) * 100) : 0;
    const top = Object.entries(big.bySupplier).sort((a, b) => b[1] - a[1])[0];
    insights.push({ tone: p > 10 ? "warn" : "info",
      he: `${monthHe(big.month)} צפוי להיות החודש הכבד: ₪${fmtN(big.forecast)}${p > 0 ? `, ${p}% מעל הממוצע` : ""}${top ? ` · הספק הגדול ${names[top[0]]}` : ""}.`,
      en: `${monthEn(big.month)} is expected to be the heaviest month: ₪${fmtN(big.forecast)}${p > 0 ? `, ${p}% above average` : ""}${top ? ` · largest supplier ${names[top[0]]}` : ""}.` });
  }
  const overdue = open.filter((r) => r.dueDate && r.dueDate < now);
  if (overdue.length) {
    const sum = overdue.reduce((a, r) => a + toIls(r, rate), 0);
    insights.push({ tone: "bad", he: `${overdue.length} דרישות באיחור בסך ₪${fmtN(sum)} — יוצאות לפני כל דבר אחר ועלולות לדחוס את התזרים.`, en: `${overdue.length} overdue requests totalling ₪${fmtN(sum)} — they go out first and may squeeze cash flow.` });
  }
  const openSup = new Set(open.map((r) => r.supplierId));
  const risky = new Set(docs.filter((x) => x.supplierId && openSup.has(x.supplierId)).map((x) => x.supplierId!));
  if (risky.size) {
    const sum = open.filter((r) => risky.has(r.supplierId)).reduce((a, r) => a + toIls(r, rate), 0);
    insights.push({ tone: "warn", he: `${risky.size} ספקים עם מסמך חובה שפג או יפוג בקרוב ודרישה פתוחה — סיכון לעיכוב של ₪${fmtN(sum)}.`, en: `${risky.size} suppliers with a required document expired or expiring soon and an open request — ₪${fmtN(sum)} at risk of delay.` });
  }
  // top growing supplier: last 3 complete months vs the 3 before
  let grow: { s: string; a: number; b: number } | null = null;
  for (const [s, byM] of Object.entries(hist)) {
    const a = [1, 2, 3].reduce((x, i) => x + (byM[addMonths(cur, -i)] ?? 0), 0) + (byM[cur] ?? 0);
    const b = [4, 5, 6].reduce((x, i) => x + (byM[addMonths(cur, -i)] ?? 0), 0);
    if (a > b && (!grow || a - b > grow.a - grow.b)) grow = { s, a, b };
  }
  if (grow) insights.push({ tone: "info",
    he: `הספק בצמיחה המהירה: ${names[grow.s]} — ₪${fmtN(grow.a)} בשלושת החודשים האחרונים${grow.b ? ` לעומת ₪${fmtN(grow.b)} לפניהם` : " (ספק חדש בתקופה)"}.`,
    en: `Fastest-growing supplier: ${names[grow.s]} — ₪${fmtN(grow.a)} in the last three months${grow.b ? ` vs ₪${fmtN(grow.b)} before` : " (new in the period)"}.` });
  const usdAvg = months.reduce((a, b) => a + b.usd, 0) / (months.length || 1);
  if (usdAvg > 0) insights.push({ tone: "info", he: `חשיפה לדולר: כ־$${fmtN(usdAvg)} בחודש. שינוי של 0.10 בשער משנה את התזרים בכ־₪${fmtN(usdAvg * 0.1)}.`, en: `USD exposure: about $${fmtN(usdAvg)} a month. A 0.10 rate move changes outflow by about ₪${fmtN(usdAvg * 0.1)}.` });
  if (!insights.length) insights.push({ tone: "ok", he: "אין עדיין מספיק היסטוריה או התחייבויות כדי לזהות מגמות.", en: "Not enough history or commitments yet to spot trends." });
  return { months, history, insights, suppliers: names };
}

const fmtN = (n: number) => Math.round(n).toLocaleString("en-US");
const HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthHe = (m: string) => `${HE[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const monthEn = (m: string) => `${EN[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
