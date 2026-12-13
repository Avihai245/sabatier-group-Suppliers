// Report builder: one definition per report type, shared by the preview screen and the export route.
import "server-only";
import { hasMediaAccess } from "@/app/(app)/media-budgets/access";
import { db } from "./db";
import { canView, sees, type Ctx } from "./auth";
import { reqScope, supScope, toIls, OPEN, stepDurations, STEP_LABEL } from "./insight";
import { ym, addMonths, monthLabel, date, daysBetween } from "./format";
import { REQUEST_STATUS, DOC_STATUS, SUPPLIER_STATUS, DOC_TYPES, catLabel, deptLabel, label, pair } from "./status";
import type { Locale } from "@/i18n";
import { clientFinancials } from "./clients";
import { termsLabel } from "./format";

export const REPORT_TYPES = ["payments", "open", "receipts", "documents", "profit", "media", "sla", "suppliers"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_LABEL: Record<ReportType, [string, string]> = {
  payments: ["תשלומים לספקים", "Payments to suppliers"],
  open: ["דרישות תשלום פתוחות", "Open payment requests"],
  receipts: ["חשבוניות מס וקבלות", "Tax invoices & receipts"],
  documents: ["מסמכים ותוקף", "Documents & validity"],
  profit: ["רווחיות לקוחות", "Client profitability"],
  media: ["ניצול תקציב מדיה", "Media budget utilisation"],
  sla: ["זמני אישור ועמידה ביעד", "Approval times & deadlines"],
  suppliers: ["רשימת ספקים", "Supplier list"],
};

/** Which report types this user may run (screen + sensitive-data permissions). */
export function allowedTypes(ctx: Ctx): ReportType[] {
  return REPORT_TYPES.filter((t) => {
    switch (t) {
      case "payments": case "open": return canView(ctx, "payments");
      case "receipts": return canView(ctx, "receipts") || canView(ctx, "finance");
      case "documents": return canView(ctx, "documents");
      case "profit": return canView(ctx, "clients") && sees(ctx, "profit");
      case "media": return canView(ctx, "media") && hasMediaAccess(ctx); // named users only, like the screen itself
      case "sla": return canView(ctx, "approvals") || canView(ctx, "analytics");
      case "suppliers": return canView(ctx, "suppliers");
    }
  });
}

export type ReportParams = { type: ReportType; range: string; from?: string; to?: string; dept?: string; cat?: string; cur?: string };
export type ColKind = "text" | "ltr" | "date" | "ils" | "amt" | "num" | "pct" | "days" | "status";
export type Col = { key: string; he: string; en: string; kind: ColKind; width?: number };
export type Cell = string | number | null;
export type Row = Record<string, Cell>; // amt columns carry `${key}__cur`, status columns `${key}__tone`
export type Report = { type: ReportType; title: string; rangeLabel: string; cols: Col[]; rows: Row[]; totals: Row; summary: string; note?: string };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseParams(sp: Record<string, string | undefined>, allowed: ReportType[]): ReportParams {
  const type = (allowed.includes(sp.type as ReportType) ? sp.type : allowed[0]) as ReportType;
  return { type, range: sp.range || "cur", from: sp.from, to: sp.to, dept: sp.dept || undefined, cat: sp.cat || undefined, cur: sp.cur || undefined };
}

/** Range presets: cur (this month), prev, m:YYYY-MM, q (this quarter), pq (last quarter), ytd, 12m, custom (from/to). */
export function resolveRange(p: Pick<ReportParams, "range" | "from" | "to">, locale: Locale) {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  let from: Date, to: Date, lab: string;
  const r = p.range;
  if (r === "prev" || r.startsWith("m:")) {
    const k = r === "prev" ? addMonths(ym(now), -1) : /^\d{4}-(0[1-9]|1[0-2])$/.test(r.slice(2)) ? r.slice(2) : ym(now); // a malformed month falls back to the current one
    const [yy, mm] = k.split("-").map(Number);
    from = new Date(yy, mm - 1, 1); to = new Date(yy, mm, 1); lab = monthLabel(k, locale);
  } else if (r === "q" || r === "pq") {
    const q0 = Math.floor(m / 3) * 3 - (r === "pq" ? 3 : 0);
    from = new Date(y, q0, 1); to = new Date(y, q0 + 3, 1);
    lab = `${locale === "en" ? "Q" : "רבעון "}${Math.floor(from.getMonth() / 3) + 1} · ${from.getFullYear()}`;
  } else if (r === "ytd") {
    from = new Date(y, 0, 1); to = new Date(y, m + 1, 1); lab = locale === "en" ? `Year to date ${y}` : `מתחילת ${y}`;
  } else if (r === "12m") {
    from = new Date(y, m - 11, 1); to = new Date(y, m + 1, 1); lab = locale === "en" ? "Last 12 months" : "12 החודשים האחרונים";
  } else if (r === "custom" && p.from && p.to && !isNaN(Date.parse(p.from)) && !isNaN(Date.parse(p.to))) {
    from = new Date(p.from + "T00:00:00"); to = new Date(p.to + "T00:00:00"); to.setDate(to.getDate() + 1);
    if (to <= from) [from, to] = [to, from];
    lab = `${date(from)} – ${date(new Date(to.getTime() - 86400000))}`;
  } else {
    from = new Date(y, m, 1); to = new Date(y, m + 1, 1); lab = monthLabel(ym(now), locale);
  }
  return { from, to, label: lab };
}

export async function buildReport(ctx: Ctx, p: ReportParams, locale: Locale): Promise<Report> {
  const L = (he: string, en: string) => (locale === "en" ? en : he);
  const O = ctx.org.id, rate = ctx.org.usdRate;
  const { from, to, label: rangeLabel } = resolveRange(p, locale);
  const title = L(...REPORT_LABEL[p.type]);
  const supF = { ...(p.cat ? { category: p.cat } : {}), ...(p.dept ? { department: p.dept } : {}) };
  const reqF = { ...reqScope(ctx), ...(p.dept ? { department: p.dept } : {}), ...(p.cat ? { supplier: { category: p.cat } } : {}), ...(p.cur ? { currency: p.cur } : {}) };
  const st = (map: typeof REQUEST_STATUS, k: string) => ({ v: label(map, k, locale), tone: map[k]?.tone ?? "neutral" });
  const now = new Date();

  if (p.type === "payments" || p.type === "open") {
    const open = p.type === "open";
    const reqs = await db.paymentRequest.findMany({
      where: open ? { ...reqF, status: { in: OPEN }, OR: [{ dueDate: { lt: to } }, { dueDate: null }] } : { ...reqF, status: "paid", paidAt: { gte: from, lt: to } },
      include: { supplier: { select: { name: true, number: true, category: true } } },
      orderBy: open ? [{ dueDate: "asc" }] : [{ paidAt: "desc" }],
    });
    const cols: Col[] = [
      { key: "number", he: "מזהה", en: "ID", kind: "ltr", width: 18 },
      { key: "supplier", he: "ספק", en: "Supplier", kind: "text", width: 28 },
      { key: "invoice", he: "חשבונית", en: "Invoice", kind: "ltr", width: 12 },
      { key: "month", he: "חודש חיוב", en: "Billing month", kind: "text", width: 14 },
      { key: "dept", he: "מחלקה", en: "Department", kind: "text", width: 14 },
      open ? { key: "due", he: "מועד תשלום", en: "Due date", kind: "date", width: 12 } : { key: "paid", he: "תאריך תשלום", en: "Paid on", kind: "date", width: 12 },
      ...(open ? [{ key: "days", he: "ימים למועד", en: "Days to due", kind: "num" as ColKind, width: 10 }] : []),
      { key: "amount", he: "סכום", en: "Amount", kind: "amt", width: 14 },
      { key: "ils", he: "בש״ח", en: "In ILS", kind: "ils", width: 14 },
      { key: "status", he: "סטטוס", en: "Status", kind: "status", width: 16 },
    ];
    const rows: Row[] = reqs.map((r) => {
      const late = open && r.dueDate && r.dueDate < now;
      const s = late ? { v: L("באיחור", "Overdue"), tone: "bad" } : st(REQUEST_STATUS, r.status);
      return {
        number: r.number, supplier: r.supplier.name, invoice: r.invoiceNumber, month: monthLabel(r.billingMonth, locale), dept: deptLabel(r.department, locale),
        ...(open ? { due: r.dueDate ? iso(r.dueDate) : null, days: r.dueDate ? daysBetween(now, r.dueDate) : null } : { paid: r.paidAt ? iso(r.paidAt) : null }),
        amount: r.total, amount__cur: r.currency, ils: Math.round(toIls(r, rate)), status: s.v, status__tone: s.tone,
      };
    });
    const sum = rows.reduce((a, r) => a + Number(r.ils), 0);
    const byCur = reqs.reduce<Record<string, number>>((a, r) => ((a[r.currency] = (a[r.currency] ?? 0) + r.total), a), {});
    return {
      type: p.type, title, rangeLabel: open ? `${L("מועד עד", "Due by")} ${date(new Date(to.getTime() - 86400000))}` : rangeLabel, cols, rows,
      totals: { number: L("סה״כ", "Total"), ils: Math.round(sum) },
      summary: `${rows.length} ${L("דרישות", "requests")} · ₪${Math.round(sum).toLocaleString("en-US")}${Object.keys(byCur).length > 1 ? ` (${Object.entries(byCur).map(([c, v]) => `${c} ${Math.round(v).toLocaleString("en-US")}`).join(" · ")})` : ""}`,
      note: open ? L("דרישות פתוחות שמועד התשלום שלהן עד סוף הטווח, כולל באיחור וללא מועד", "Open requests due by the end of the range, including overdue and undated") : undefined,
    };
  }

  if (p.type === "receipts") {
    const pays = await db.payment.findMany({
      where: { organizationId: O, status: "paid", paidAt: { gte: from, lt: to }, request: { ...reqF } },
      include: { request: { include: { supplier: { select: { name: true } } } } }, orderBy: { paidAt: "desc" },
    });
    const RS: Record<string, [string, string, string]> = { missing: ["חסרה", "Missing", "warn"], received: ["התקבלה", "Received", "ok"], not_required: ["לא נדרשת", "Not required", "neutral"] };
    const cols: Col[] = [
      { key: "number", he: "תשלום", en: "Payment", kind: "ltr", width: 14 },
      { key: "req", he: "דרישה", en: "Request", kind: "ltr", width: 18 },
      { key: "supplier", he: "ספק", en: "Supplier", kind: "text", width: 28 },
      { key: "month", he: "חודש חיוב", en: "Billing month", kind: "text", width: 14 },
      { key: "paid", he: "שולם", en: "Paid on", kind: "date", width: 12 },
      { key: "amount", he: "סכום", en: "Amount", kind: "amt", width: 14 },
      { key: "doc", he: "מסמך", en: "Document no.", kind: "ltr", width: 14 },
      { key: "status", he: "קבלה", en: "Receipt", kind: "status", width: 14 },
    ];
    const rows: Row[] = pays.map((x) => {
      const s = RS[x.receiptStatus] ?? RS.missing;
      return { number: x.number, req: x.request.number, supplier: x.request.supplier.name, month: monthLabel(x.request.billingMonth, locale), paid: x.paidAt ? iso(x.paidAt) : null, amount: x.amount, amount__cur: x.currency, doc: x.receiptDocNo ?? "—", status: L(s[0], s[1]), status__tone: s[2] };
    });
    const got = pays.filter((x) => x.receiptStatus !== "missing").length;
    return { type: p.type, title, rangeLabel, cols, rows, totals: { number: L("סה״כ", "Total"), doc: `${got}/${pays.length}` }, summary: `${got} ${L("מתוך", "of")} ${pays.length} ${L("מסמכים התקבלו", "documents received")}` };
  }

  if (p.type === "documents") {
    const docs = await db.document.findMany({
      where: { organizationId: O, supplierId: { not: null }, type: { notIn: ["invoice", "proof", "receipt", "tax_invoice_receipt"] }, supplier: { ...supScope(ctx), ...supF } },
      include: { supplier: { select: { name: true } } }, orderBy: [{ validUntil: "asc" }],
    });
    const soon = new Date(now.getTime() + 30 * 86400000);
    const cols: Col[] = [
      { key: "supplier", he: "ספק", en: "Supplier", kind: "text", width: 28 },
      { key: "name", he: "מסמך", en: "Document", kind: "text", width: 30 },
      { key: "type", he: "סוג", en: "Type", kind: "text", width: 20 },
      { key: "req", he: "נדרש", en: "Required", kind: "text", width: 8 },
      { key: "until", he: "בתוקף עד", en: "Valid until", kind: "date", width: 12 },
      { key: "status", he: "סטטוס", en: "Status", kind: "status", width: 14 },
    ];
    const rows: Row[] = docs.map((d) => {
      const k = d.validUntil ? (d.validUntil < now ? "expired" : d.validUntil < soon ? "expiring" : d.status === "pending" || d.status === "rejected" ? d.status : "valid") : d.status;
      return { supplier: d.supplier?.name ?? "", name: d.name, type: pair(DOC_TYPES, d.type, locale), req: d.required ? L("כן", "Yes") : L("לא", "No"), until: d.validUntil ? iso(d.validUntil) : null, status: label(DOC_STATUS, k, locale), status__tone: DOC_STATUS[k]?.tone ?? "neutral" };
    });
    const bad = rows.filter((r) => r.status__tone === "bad" || r.status__tone === "warn").length;
    return { type: p.type, title, rangeLabel: `${L("תוקף נכון ל־", "Validity as of ")}${date(now)}`, cols, rows, totals: {}, summary: `${rows.length} ${L("מסמכים", "documents")} · ${bad} ${L("דורשים טיפול", "need attention")}`, note: L("הדוח מציג תוקף נכון להיום; הטווח אינו חל עליו", "Shows validity as of today; the range does not apply") };
  }

  if (p.type === "profit") {
    const months: string[] = [];
    for (let m = ym(from); m < ym(to) || (m === ym(from) && months.length === 0); m = addMonths(m, 1)) months.push(m);
    const [clients, fins] = await Promise.all([
      db.client.findMany({ where: { organizationId: O }, orderBy: { name: "asc" } }),
      Promise.all(months.map((m) => clientFinancials(O, m))),
    ]);
    const revOf: Record<string, number> = {}, cost: Record<string, number> = {};
    for (const f of fins) for (const [id, v] of Object.entries(f)) { revOf[id] = (revOf[id] ?? 0) + v.revenue; cost[id] = (cost[id] ?? 0) + v.cost; }
    const cols: Col[] = [
      { key: "number", he: "מזהה", en: "ID", kind: "ltr", width: 10 },
      { key: "client", he: "לקוח", en: "Client", kind: "text", width: 28 },
      { key: "revenue", he: "הכנסה", en: "Revenue", kind: "ils", width: 14 },
      { key: "cost", he: "עלות ספקים", en: "Supplier cost", kind: "ils", width: 14 },
      { key: "margin", he: "רווח", en: "Margin", kind: "ils", width: 14 },
      { key: "pct", he: "שיעור", en: "Margin %", kind: "pct", width: 10 },
    ];
    const rows: Row[] = clients.map((c) => {
      const rev = revOf[c.id] ?? 0, co = cost[c.id] ?? 0;
      return { number: c.number, client: c.name, revenue: Math.round(rev), cost: Math.round(co), margin: Math.round(rev - co), pct: rev ? Math.round(((rev - co) / rev) * 100) : null };
    }).filter((r) => Number(r.revenue) || Number(r.cost));
    const tot = rows.reduce<{ revenue: number; cost: number }>((a, r) => ({ revenue: a.revenue + Number(r.revenue), cost: a.cost + Number(r.cost) }), { revenue: 0, cost: 0 });
    return { type: p.type, title, rangeLabel, cols, rows, totals: { number: L("סה״כ", "Total"), revenue: tot.revenue, cost: tot.cost, margin: tot.revenue - tot.cost, pct: tot.revenue ? Math.round(((tot.revenue - tot.cost) / tot.revenue) * 100) : null }, summary: `${rows.length} ${L("לקוחות", "clients")} · ${L("רווח", "margin")} ₪${(tot.revenue - tot.cost).toLocaleString("en-US")}`, note: L("הכנסה מקארדקום; עלות ספקים לפי תקציב הלקוח (התקציב המחויב או בפועל, הגבוה מביניהם), כמו במסך הלקוחות", "Revenue from Cardcom; supplier cost per client budget (committed budget or actual, whichever is higher), as on the clients screen") };
  }

  if (p.type === "media") {
    const months: string[] = [];
    for (let m = ym(from); m < ym(to) || (m === ym(from) && months.length === 0); m = addMonths(m, 1)) months.push(m);
    const [mb, clients] = await Promise.all([
      db.mediaBudget.findMany({ where: { organizationId: O, month: { in: months } }, orderBy: [{ month: "asc" }] }),
      db.client.findMany({ where: { organizationId: O }, select: { id: true, name: true, number: true } }),
    ]);
    const cols: Col[] = [
      { key: "client", he: "לקוח", en: "Client", kind: "text", width: 28 },
      { key: "month", he: "חודש", en: "Month", kind: "text", width: 14 },
      { key: "approved", he: "מאושר", en: "Approved", kind: "ils", width: 14 },
      { key: "spent", he: "נוצל", en: "Spent", kind: "ils", width: 14 },
      { key: "pct", he: "ניצול", en: "Utilisation", kind: "pct", width: 10 },
      { key: "status", he: "מצב", en: "State", kind: "status", width: 14 },
    ];
    const rows: Row[] = mb.map((b) => {
      const c = clients.find((x) => x.id === b.clientId);
      const u = b.approved ? Math.round((b.spent / b.approved) * 100) : 0;
      const s: [string, string, string] = u > 100 ? ["חריגה", "Over budget", "bad"] : u >= 70 ? ["תקין", "On track", "ok"] : ["ניצול נמוך", "Under-used", "warn"];
      return { client: c?.name ?? "—", month: monthLabel(b.month, locale), approved: b.approved, spent: b.spent, pct: u, status: L(s[0], s[1]), status__tone: s[2] };
    });
    const a = mb.reduce((x, b) => x + b.approved, 0), s = mb.reduce((x, b) => x + b.spent, 0);
    return { type: p.type, title, rangeLabel, cols, rows, totals: { client: L("סה״כ", "Total"), approved: a, spent: s, pct: a ? Math.round((s / a) * 100) : null }, summary: `₪${Math.round(s).toLocaleString("en-US")} ${L("נוצל מתוך", "spent of")} ₪${Math.round(a).toLocaleString("en-US")}` };
  }

  if (p.type === "sla") {
    const reqs = await db.paymentRequest.findMany({ where: { ...reqF, submittedAt: { not: null }, steps: { some: { decidedAt: { gte: from, lt: to } } } }, select: { submittedAt: true, approvedAt: true, paidAt: true, steps: { select: { kind: true, order: true, decision: true, decidedAt: true, slaDueAt: true } } } });
    const d = stepDurations(reqs, from, to);
    const sla = ctx.org.slaDays;
    const cols: Col[] = [
      { key: "stage", he: "שלב", en: "Stage", kind: "text", width: 26 },
      { key: "n", he: "החלטות", en: "Decisions", kind: "num", width: 10 },
      { key: "avg", he: "ממוצע (ימים)", en: "Average (days)", kind: "days", width: 14 },
      { key: "target", he: "יעד (ימים)", en: "Target (days)", kind: "days", width: 12 },
      { key: "late", he: "חריגות מהיעד", en: "Past deadline", kind: "num", width: 12 },
      { key: "status", he: "מצב", en: "State", kind: "status", width: 14 },
    ];
    const rows: Row[] = Object.keys(STEP_LABEL).map((k) => {
      const xs = d.filter((x) => x.kind === k);
      if (!xs.length) return null;
      const avg = xs.reduce((a, b) => a + b.days, 0) / xs.length;
      return { stage: L(...STEP_LABEL[k]), n: xs.length, avg: Math.round(avg * 10) / 10, target: sla, late: xs.filter((x) => x.late || x.days > sla).length, status: avg > sla ? L("מעל היעד", "Above target") : L("בתוך היעד", "Within target"), status__tone: avg > sla ? "warn" : "ok" };
    }).filter(Boolean) as Row[];
    const e2e = reqs.filter((r) => r.paidAt && r.submittedAt && r.paidAt >= from && r.paidAt < to).map((r) => (r.paidAt!.getTime() - r.submittedAt!.getTime()) / 86400000);
    if (e2e.length) {
      const avg = e2e.reduce((a, b) => a + b, 0) / e2e.length;
      rows.push({ stage: L("מהגשה עד תשלום", "Submission to payment"), n: e2e.length, avg: Math.round(avg * 10) / 10, target: ctx.org.defaultTerms, late: e2e.filter((x) => x > ctx.org.defaultTerms).length, status: avg > ctx.org.defaultTerms ? L("מעל היעד", "Above target") : L("בתוך היעד", "Within target"), status__tone: avg > ctx.org.defaultTerms ? "warn" : "ok" });
    }
    return { type: p.type, title, rangeLabel, cols, rows, totals: {}, summary: `${rows.filter((r) => r.status__tone === "warn").length} ${L("שלבים מעל היעד", "stages above target")} · ${d.length} ${L("החלטות", "decisions")}` };
  }

  // suppliers
  const sups = await db.supplier.findMany({ where: { ...supScope(ctx), ...supF, ...(p.cur ? { currency: p.cur } : {}) }, orderBy: { name: "asc" } });
  const paidReqs = await db.paymentRequest.findMany({ where: { ...reqScope(ctx), supplierId: { in: sups.map((s) => s.id) }, OR: [{ status: "paid", paidAt: { gte: from, lt: to } }, { status: { in: OPEN } }] }, select: { supplierId: true, status: true, total: true, currency: true, rateAtPayment: true, rateAtApproval: true } });
  const cols: Col[] = [
    { key: "number", he: "מספר ספק", en: "Supplier no.", kind: "ltr", width: 14 },
    { key: "name", he: "שם", en: "Name", kind: "text", width: 28 },
    { key: "cat", he: "קטגוריה", en: "Category", kind: "text", width: 14 },
    { key: "dept", he: "מחלקה", en: "Department", kind: "text", width: 14 },
    { key: "cur", he: "מטבע", en: "Currency", kind: "ltr", width: 8 },
    { key: "terms", he: "תנאי תשלום", en: "Terms", kind: "text", width: 12 },
    { key: "paid", he: "שולם בטווח", en: "Paid in range", kind: "ils", width: 14 },
    { key: "open", he: "דרישות פתוחות", en: "Open requests", kind: "num", width: 10 },
    { key: "status", he: "סטטוס", en: "Status", kind: "status", width: 16 },
  ];
  const rows: Row[] = sups.map((s) => {
    const mine = paidReqs.filter((r) => r.supplierId === s.id);
    return { number: s.number, name: s.name, cat: catLabel(s.category, locale), dept: deptLabel(s.department, locale), cur: s.currency, terms: termsLabel(s.paymentTerms, locale), paid: Math.round(mine.filter((r) => r.status === "paid").reduce((a, r) => a + toIls(r, rate), 0)), open: mine.filter((r) => r.status !== "paid").length, status: label(SUPPLIER_STATUS, s.status, locale), status__tone: SUPPLIER_STATUS[s.status]?.tone ?? "neutral" };
  });
  const tp = rows.reduce((a, r) => a + Number(r.paid), 0);
  return { type: p.type, title, rangeLabel, cols, rows, totals: { number: L("סה״כ", "Total"), paid: tp, open: rows.reduce((a, r) => a + Number(r.open), 0) }, summary: `${rows.length} ${L("ספקים", "suppliers")} · ₪${tp.toLocaleString("en-US")} ${L("שולם בטווח", "paid in range")}` };
}

/** Plain-text cell for CSV/PDF. */
export function cellText(c: Col, r: Row, locale: Locale): string {
  const v = r[c.key];
  if (v === null || v === undefined || v === "") return "";
  switch (c.kind) {
    case "date": return date(String(v));
    case "ils": return "₪" + Math.round(Number(v)).toLocaleString("en-US");
    case "amt": { const cur = String(r[c.key + "__cur"] ?? "ILS"); const sym = cur === "USD" ? "$" : cur === "EUR" ? "€" : cur === "ILS" ? "₪" : cur + " "; return sym + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
    case "pct": return `${v}%`;
    case "days": return Number(v).toFixed(1);
    case "num": return Number(v).toLocaleString("en-US");
    default: return String(v);
  }
  void locale;
}

export function paramsToQuery(p: Partial<ReportParams>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v) q.set(k, String(v));
  return q.toString();
}
