// Payrail AI: a permission-scoped data context, a deterministic bilingual intent engine, and an optional
// Anthropic Messages API call (when ANTHROPIC_API_KEY is set) that answers from the same context only.
import "server-only";
import { db } from "./db";
import { canView, sees, type Ctx } from "./auth";
import { reqScope, toIls, OPEN, READY, buildForecast } from "./insight";
import { buildReport } from "./reports";
import { ym, date, daysBetween, monthLabel, termsLabel } from "./format";
import { REQUEST_STATUS, SUPPLIER_STATUS, EXCEPTION_TYPES, DOC_TYPES, SEVERITY, label, pair, catLabel } from "./status";
import type { Locale } from "@/i18n";

export type AiLink = { label: string; href: string };
export type AiAnswer = { text: string; bullets: string[]; link: AiLink | null; source?: "engine" | "model" };
type T = (he: string, en: string) => string;

const ils = (n: number) => "₪" + Math.round(n).toLocaleString("en-US");
const amt = (n: number, c: string) => (c === "USD" ? "$" : c === "EUR" ? "€" : "₪") + Math.round(n).toLocaleString("en-US");

export function detectLocale(q: string, fallback: Locale): Locale {
  if (/[֐-׿]/.test(q)) return "he";
  if (/[a-z]{3,}/i.test(q)) return "en";
  return fallback;
}

// ───────── data sections (each one only if the user may see that screen) ─────────
async function pending(ctx: Ctx) {
  const steps = await db.approvalStep.findMany({
    where: { decision: "pending", request: { organizationId: ctx.org.id, status: { in: ["manager", "finance", "review", "submitted"] } }, OR: [{ approverId: ctx.user.id }, ...(ctx.role === "admin" ? [] : [{ approverRole: ctx.role, approverId: null }])] },
    include: { request: { include: { supplier: { select: { name: true } } } } }, orderBy: { slaDueAt: "asc" }, take: 20,
  });
  return steps.map((s) => ({ id: s.request.id, number: s.request.number, supplier: s.request.supplier.name, amount: s.request.total, currency: s.request.currency, step: s.kind, waitingDays: s.request.submittedAt ? daysBetween(s.request.submittedAt, new Date()) : null, slaLate: !!s.slaDueAt && s.slaDueAt < new Date() }));
}
async function overdue(ctx: Ctx) {
  const rs = await db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: OPEN }, dueDate: { lt: new Date() } }, include: { supplier: { select: { name: true } } }, orderBy: { dueDate: "asc" }, take: 20 });
  return rs.map((r) => ({ id: r.id, number: r.number, supplier: r.supplier.name, amount: r.total, currency: r.currency, ils: toIls(r, ctx.org.usdRate), status: r.status, dueDate: r.dueDate!.toISOString().slice(0, 10), daysLate: daysBetween(r.dueDate!, new Date()) }));
}
async function exceptions(ctx: Ctx) {
  const ex = await db.exception.findMany({ where: { organizationId: ctx.org.id, status: "open" }, include: { supplier: { select: { name: true } } }, orderBy: [{ severity: "asc" }, { createdAt: "asc" }], take: 20 });
  return ex.map((e) => ({ id: e.id, number: e.number, type: e.type, severity: e.severity, title: e.title, supplier: e.supplier?.name ?? null, amount: e.amount, currency: e.currency, openDays: daysBetween(e.createdAt, new Date()) }));
}
async function expiring(ctx: Ctx) {
  const ds = await db.document.findMany({ where: { organizationId: ctx.org.id, required: true, validUntil: { lte: new Date(Date.now() + 30 * 86400000) } }, include: { supplier: { select: { id: true, name: true } } }, orderBy: { validUntil: "asc" }, take: 20 });
  return ds.map((d) => ({ supplierId: d.supplier?.id ?? null, supplier: d.supplier?.name ?? null, type: d.type, name: d.name, validUntil: d.validUntil!.toISOString().slice(0, 10), daysLeft: daysBetween(new Date(), d.validUntil!) }));
}
async function spend(ctx: Ctx) {
  const now = new Date();
  const paid = await db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: "paid", paidAt: { gte: new Date(now.getFullYear(), 0, 1) } }, include: { supplier: { select: { id: true, name: true, category: true } } } });
  const rate = ctx.org.usdRate;
  const month = paid.filter((r) => ym(r.paidAt!) === ym(now));
  const by = new Map<string, { id: string; name: string; category: string | null; ils: number; n: number; last: Date }>();
  for (const r of paid) {
    const x = by.get(r.supplierId) ?? { id: r.supplier.id, name: r.supplier.name, category: r.supplier.category, ils: 0, n: 0, last: r.paidAt! };
    x.ils += toIls(r, rate); x.n++; if (r.paidAt! > x.last) x.last = r.paidAt!;
    by.set(r.supplierId, x);
  }
  return { month: ym(now), paidThisMonth: month.reduce((a, r) => a + toIls(r, rate), 0), paymentsThisMonth: month.length, paidYtd: paid.reduce((a, r) => a + toIls(r, rate), 0), topSuppliersYtd: [...by.values()].sort((a, b) => b.ils - a.ils).slice(0, 5).map((x) => ({ ...x, last: x.last.toISOString().slice(0, 10) })) };
}
async function week(ctx: Ctx) {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const rs = await db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: OPEN }, dueDate: { gte: now, lt: new Date(now.getTime() + 8 * 86400000) } }, include: { supplier: { select: { name: true } } }, orderBy: { dueDate: "asc" } });
  return rs.map((r) => ({ id: r.id, number: r.number, supplier: r.supplier.name, amount: r.total, currency: r.currency, ils: toIls(r, ctx.org.usdRate), status: r.status, ready: READY.includes(r.status), dueDate: r.dueDate!.toISOString().slice(0, 10) }));
}

const GENERIC = new Set(["בע״מ", "בע\"מ", "בעמ", "ltd", "inc", "llc", "ושותפים", "group", "the", "ספק", "חברת", "משרד"]);
async function findSupplier(ctx: Ctx, q: string) {
  const ql = q.toLowerCase();
  const num = ql.match(/sup-\d+/i)?.[0]?.toUpperCase();
  const sups = await db.supplier.findMany({ where: { organizationId: ctx.org.id, status: { not: "archived" } }, select: { id: true, name: true, number: true } });
  if (num) return sups.find((s) => s.number.toUpperCase() === num) ?? null;
  let best: { id: string; score: number } | null = null;
  for (const s of sups) {
    const name = s.name.toLowerCase();
    let score = ql.includes(name) ? name.length + 100 : 0;
    if (!score) for (const w of name.split(/[\s·,.\-—–'"׳״()]+/)) {
      const ww = w.replace(/^[הבלמו](?=[֐-׿]{3,})/, "");
      if (w.length >= 4 && !GENERIC.has(w) && (ql.includes(w) || (ww.length >= 4 && ql.includes(ww)))) score = Math.max(score, w.length);
    }
    if (score && (!best || score > best.score)) best = { id: s.id, score };
  }
  return best ? sups.find((s) => s.id === best!.id) ?? null : null;
}
async function supplierCard(ctx: Ctx, id: string) {
  const now = new Date();
  const s = await db.supplier.findFirst({
    where: { id, organizationId: ctx.org.id },
    include: {
      requests: { where: reqScope(ctx), orderBy: { createdAt: "desc" }, take: 50 },
      documents: { where: { required: true }, select: { type: true, validUntil: true } },
      bankAccounts: { where: { status: "active" }, select: { accountNumber: true, bankName: true } },
    },
  });
  if (!s) return null;
  const rate = ctx.org.usdRate;
  const open = s.requests.filter((r) => OPEN.includes(r.status));
  const paid = s.requests.filter((r) => r.status === "paid" && r.paidAt).sort((a, b) => b.paidAt!.getTime() - a.paidAt!.getTime());
  return {
    id: s.id, number: s.number, name: s.name, status: s.status, category: s.category, currency: s.currency, terms: s.paymentTerms,
    openRequests: open.length, openIls: open.reduce((a, r) => a + toIls(r, rate), 0),
    paidYtdIls: paid.filter((r) => r.paidAt!.getFullYear() === now.getFullYear()).reduce((a, r) => a + toIls(r, rate), 0),
    lastPayment: paid[0] ? { date: paid[0].paidAt!.toISOString().slice(0, 10), amount: paid[0].total, currency: paid[0].currency, number: paid[0].number } : null,
    docsExpiring: s.documents.filter((d) => d.validUntil && d.validUntil < new Date(now.getTime() + 30 * 86400000)).map((d) => ({ type: d.type, validUntil: d.validUntil!.toISOString().slice(0, 10) })),
    // bank details only for roles that may see them, and even then only the last 4 digits
    bank: s.bankAccounts[0] ? (sees(ctx, "bank") ? { verified: true, bank: s.bankAccounts[0].bankName, last4: s.bankAccounts[0].accountNumber.slice(-4) } : { verified: true }) : { verified: false },
  };
}
async function findRequest(ctx: Ctx, q: string) {
  const n = q.match(/pay-\d{4}-\d+/i)?.[0]?.toUpperCase();
  if (!n) return null;
  const r = await db.paymentRequest.findFirst({ where: { ...reqScope(ctx), number: n }, include: { supplier: { select: { name: true } }, steps: { orderBy: { order: "asc" } } } });
  if (!r) return null;
  const step = r.steps.find((s) => s.decision === "pending");
  return { id: r.id, number: r.number, supplier: r.supplier.name, amount: r.total, currency: r.currency, status: r.status, dueDate: r.dueDate?.toISOString().slice(0, 10) ?? null, paidAt: r.paidAt?.toISOString().slice(0, 10) ?? null, pendingStep: step ? { kind: step.kind, approver: step.approverName } : null };
}

// ───────── intents ─────────
type Intent = "request" | "supplier" | "week" | "overdue" | "exceptions" | "docs" | "pending" | "forecast" | "profit" | "spend" | "help";
const KW: [Intent, string[]][] = [
  ["week", ["השבוע", "שבוע הקרוב", "this week", "upcoming", "next 7", "next week", "קרובים"]],
  ["overdue", ["באיחור", "איחור", "overdue", "late payment", "past due"]],
  ["exceptions", ["חריג", "exception", "כפיל", "duplicate"]],
  ["docs", ["מסמך", "מסמכים", "תוקף", "פג ", "פגי", "אישור ניהול", "expir", "document", "certificate"]],
  ["pending", ["מחכה", "ממתין", "ממתינות", "לאישור", "לאשר", "pending", "approve", "approval", "waiting", "my queue"]],
  ["forecast", ["תחזית", "צפוי", "חודש הבא", "forecast", "next month", "outlook", "תזרים"]],
  ["profit", ["רווח", "רווחיות", "הפסד", "profit", "margin"]],
  ["spend", ["הוצאה", "הוצאות", "שולם", "ששולם", "שילמנו", "שילמו", "תשלומים ששולמו", "הכי הרבה", "תשלום האחרון", "spend", "spent", "paid", "did we pay", "pay this month", "top supplier", "biggest", "last payment"]],
];
export function detectIntent(q: string): Intent {
  const ql = q.toLowerCase();
  for (const [i, ws] of KW) if (ws.some((w) => ql.includes(w))) return i;
  return "help";
}

const SCREEN_OF: Record<Intent, (ctx: Ctx) => boolean> = {
  request: (c) => canView(c, "payments"), supplier: (c) => canView(c, "suppliers"), week: (c) => canView(c, "payments") || canView(c, "finance"),
  overdue: (c) => canView(c, "payments"), exceptions: (c) => canView(c, "exceptions"), docs: (c) => canView(c, "documents"),
  pending: (c) => canView(c, "approvals"), forecast: (c) => canView(c, "forecast"), profit: (c) => canView(c, "clients") && sees(c, "profit"),
  spend: (c) => canView(c, "analytics") || canView(c, "payments"), help: () => true,
};

/** Everything the user may see, as one JSON-serializable context for the language model. */
export async function gatherContext(ctx: Ctx, q: string) {
  const out: Record<string, unknown> = { today: new Date().toISOString().slice(0, 10), organization: ctx.org.name, user: { name: ctx.user.name, role: ctx.role }, usdRate: ctx.org.usdRate, slaDays: ctx.org.slaDays };
  const links: AiLink[] = [];
  const tasks: Promise<void>[] = [];
  if (SCREEN_OF.pending(ctx)) { tasks.push(pending(ctx).then((x) => { out.pendingMyApproval = x; })); links.push({ label: "approvals", href: "/approvals" }); }
  if (SCREEN_OF.overdue(ctx)) { tasks.push(overdue(ctx).then((x) => { out.overdueRequests = x; })); links.push({ label: "payments", href: "/payments" }); }
  if (SCREEN_OF.week(ctx)) { tasks.push(week(ctx).then((x) => { out.dueNext7Days = x; })); links.push({ label: "calendar", href: "/calendar" }); }
  if (SCREEN_OF.exceptions(ctx)) { tasks.push(exceptions(ctx).then((x) => { out.openExceptions = x; })); links.push({ label: "exceptions", href: "/exceptions" }); }
  if (SCREEN_OF.docs(ctx)) { tasks.push(expiring(ctx).then((x) => { out.documentsExpiringIn30Days = x; })); links.push({ label: "documents", href: "/documents" }); }
  if (SCREEN_OF.spend(ctx)) { tasks.push(spend(ctx).then((x) => { out.spend = x; })); if (canView(ctx, "analytics")) links.push({ label: "analytics", href: "/analytics" }); }
  if (SCREEN_OF.forecast(ctx)) { tasks.push(buildForecast(ctx, 3).then((f) => { out.forecastNext3Months = f.months.map((m) => ({ month: m.month, forecastIls: Math.round(m.forecast), committedIls: Math.round(m.committed) })); })); links.push({ label: "forecast", href: "/forecast" }); }
  if (SCREEN_OF.profit(ctx)) { tasks.push(buildReport(ctx, { type: "profit", range: "cur" }, "en").then((r) => { out.clientProfitThisMonth = r.rows; })); links.push({ label: "clients", href: "/clients" }); }
  if (SCREEN_OF.supplier(ctx)) tasks.push(findSupplier(ctx, q).then(async (s) => { if (s) { out.supplierMentioned = await supplierCard(ctx, s.id); links.push({ label: s.name, href: `/suppliers/${s.id}` }); } }));
  if (SCREEN_OF.request(ctx)) tasks.push(findRequest(ctx, q).then((r) => { if (r) { out.requestMentioned = r; links.push({ label: r.number, href: `/payments/${r.id}` }); } }));
  await Promise.all(tasks);
  return { data: out, links };
}

// ───────── deterministic engine ─────────
export async function engineAnswer(ctx: Ctx, q: string, locale: Locale): Promise<AiAnswer> {
  const L: T = (he, en) => (locale === "en" ? en : he);
  const deny = (what: string): AiAnswer => ({ text: L(`אין לך הרשאה לצפות ב${what} בתפקיד ״${ctx.roleLabel[0]}״. אני עונה רק על מידע שמותר לך לראות במסכים עצמם.`, `You don't have access to ${what} as "${ctx.roleLabel[1]}". I only answer with information you can see on your own screens.`), bullets: [L("לבקשת הרשאה: פנייה למנהל המערכת", "To request access: contact your system admin")], link: null });
  const rate = ctx.org.usdRate;

  // explicit identifiers / names first
  if (/pay-\d{4}-\d+/i.test(q)) {
    if (!SCREEN_OF.request(ctx)) return deny(L("דרישות תשלום", "payment requests"));
    const r = await findRequest(ctx, q);
    if (!r) return { text: L("לא מצאתי דרישה עם המספר הזה (או שהיא מחוץ להרשאות שלך).", "I couldn't find a request with that number (or it's outside your access)."), bullets: [], link: { label: L("כל הדרישות", "All requests"), href: "/payments" } };
    return {
      text: L(`${r.number} · ${r.supplier} · ${amt(r.amount, r.currency)} — סטטוס: ${label(REQUEST_STATUS, r.status, "he")}.`, `${r.number} · ${r.supplier} · ${amt(r.amount, r.currency)} — status: ${label(REQUEST_STATUS, r.status, "en")}.`),
      bullets: [r.dueDate ? L(`מועד תשלום ${date(r.dueDate)}`, `Due ${date(r.dueDate)}`) : "", r.paidAt ? L(`שולם ב־${date(r.paidAt)}`, `Paid on ${date(r.paidAt)}`) : "", r.pendingStep ? L(`ממתין ל${r.pendingStep.kind === "finance" ? "אישור כספים" : "אישור " + r.pendingStep.kind}${r.pendingStep.approver ? ` · ${r.pendingStep.approver}` : ""}`, `Waiting for ${r.pendingStep.kind} approval${r.pendingStep.approver ? ` · ${r.pendingStep.approver}` : ""}`) : ""].filter(Boolean),
      link: { label: L("פתיחת הדרישה", "Open request"), href: `/payments/${r.id}` },
    };
  }
  let intent = detectIntent(q);
  const sup = /sup-\d+/i.test(q) || intent === "help" || intent === "spend" || intent === "docs" ? await findSupplier(ctx, q) : null;
  if (sup) intent = "supplier";
  if (!SCREEN_OF[intent](ctx)) {
    const what: Record<Intent, [string, string]> = { request: ["דרישות תשלום", "payment requests"], supplier: ["נתוני ספקים", "supplier data"], week: ["תשלומים קרובים", "upcoming payments"], overdue: ["דרישות תשלום", "payment requests"], exceptions: ["חריגות", "exceptions"], docs: ["מסמכי ספקים", "supplier documents"], pending: ["תור האישורים", "the approval queue"], forecast: ["תחזיות ותזרים", "forecasts and cash flow"], profit: ["רווחיות לקוחות", "client profitability"], spend: ["נתוני הוצאות", "spend data"], help: ["", ""] };
    return deny(L(...what[intent]));
  }

  switch (intent) {
    case "supplier": {
      const c = await supplierCard(ctx, sup!.id);
      if (!c) return { text: L("לא מצאתי את הספק.", "Supplier not found."), bullets: [], link: null };
      return {
        text: L(`${c.name} (${c.number}) · ${label(SUPPLIER_STATUS, c.status, "he")} · ${catLabel(c.category, "he")}. שולם מתחילת השנה ${ils(c.paidYtdIls)}; ${c.openRequests} דרישות פתוחות בסך ${ils(c.openIls)}.`,
          `${c.name} (${c.number}) · ${label(SUPPLIER_STATUS, c.status, "en")} · ${catLabel(c.category, "en")}. Paid year to date ${ils(c.paidYtdIls)}; ${c.openRequests} open requests totalling ${ils(c.openIls)}.`),
        bullets: [
          c.lastPayment ? L(`תשלום אחרון: ${date(c.lastPayment.date)} · ${amt(c.lastPayment.amount, c.lastPayment.currency)} · ${c.lastPayment.number}`, `Last payment: ${date(c.lastPayment.date)} · ${amt(c.lastPayment.amount, c.lastPayment.currency)} · ${c.lastPayment.number}`) : L("עוד לא שולם לספק", "No payments yet"),
          L(`תנאי תשלום ${termsLabel(c.terms, "he")} · ${c.currency}`, `Terms ${termsLabel(c.terms, "en")} · ${c.currency}`),
          c.bank.verified ? ("last4" in c.bank ? L(`חשבון בנק מאומת · ${c.bank.bank} ••••${c.bank.last4}`, `Verified bank account · ${c.bank.bank} ••••${c.bank.last4}`) : L("חשבון בנק מאומת", "Verified bank account")) : L("אין חשבון בנק מאומת — תשלום חסום", "No verified bank account — payment blocked"),
          ...c.docsExpiring.map((d) => L(`${pair(DOC_TYPES, d.type, "he")} בתוקף עד ${date(d.validUntil)}`, `${pair(DOC_TYPES, d.type, "en")} valid until ${date(d.validUntil)}`)),
        ],
        link: { label: L("פתיחת כרטיס הספק", "Open supplier"), href: `/suppliers/${c.id}` },
      };
    }
    case "pending": {
      const xs = await pending(ctx);
      if (!xs.length) return { text: L("אין שום דבר שמחכה לאישורך כרגע. התור ריק.", "Nothing is waiting for your approval right now. The queue is clear."), bullets: [], link: { label: L("האישורים שלי", "My approvals"), href: "/approvals" } };
      const sum = xs.reduce((a, x) => a + (x.currency === "USD" ? x.amount * rate : x.amount), 0);
      const late = xs.filter((x) => x.slaLate).length;
      return { text: L(`${xs.length === 1 ? "דרישה אחת ממתינה" : `${xs.length} דרישות ממתינות`} לאישורך בסך ${ils(sum)}${late ? `, ${late} מהן מעבר ליעד האישור` : ""}.`, `${xs.length} requests await your approval, totalling ${ils(sum)}${late ? `; ${late} are past SLA` : ""}.`),
        bullets: xs.slice(0, 5).map((x) => `${x.supplier} · ${amt(x.amount, x.currency)} · ${x.number}${x.waitingDays != null ? L(` · ממתין ${x.waitingDays} ימים`, ` · waiting ${x.waitingDays}d`) : ""}${x.slaLate ? L(" · עבר היעד", " · past deadline") : ""}`),
        link: { label: L("פתיחת תור האישורים", "Open approval queue"), href: "/approvals" } };
    }
    case "overdue": {
      const xs = await overdue(ctx);
      if (!xs.length) return { text: L("אין תשלומים באיחור. כל הדרישות הפתוחות בתוך המועד.", "Nothing is overdue. All open requests are within their due date."), bullets: [], link: { label: L("דרישות תשלום", "Payment requests"), href: "/payments" } };
      const lateSum = ils(xs.reduce((a, x) => a + x.ils, 0));
      // "how much do we owe … and what is late": answer both parts
      let owed = "", owedEn = "";
      if (/חייב|נותר לשלם|owe|outstanding/i.test(q)) {
        const open = await db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: OPEN } }, select: { total: true, currency: true, rateAtApproval: true } });
        const tot = ils(open.reduce((a, r) => a + toIls(r, ctx.org.usdRate), 0));
        owed = `סה״כ פתוח לספקים ${tot} (${open.length === 1 ? "דרישה אחת" : `${open.length} דרישות`}). `; owedEn = `Open to suppliers: ${tot} (${open.length} request${open.length === 1 ? "" : "s"}). `;
      }
      return { text: L(`${owed}${xs.length === 1 ? "דרישה אחת באיחור" : `${xs.length} דרישות באיחור`} בסך ${lateSum}.`, `${owedEn}${xs.length} overdue request${xs.length === 1 ? "" : "s"} totalling ${lateSum}.`),
        bullets: xs.slice(0, 5).map((x) => `${x.supplier} · ${amt(x.amount, x.currency)} · ${L(`באיחור ${x.daysLate} ימים`, `${x.daysLate}d late`)} · ${label(REQUEST_STATUS, x.status, locale)}`),
        link: { label: L("פתיחת הדרישות באיחור", "Open overdue requests"), href: "/payments?view=overdue" } };
    }
    case "exceptions": {
      const xs = await exceptions(ctx);
      if (!xs.length) return { text: L("אין חריגות פתוחות.", "There are no open exceptions."), bullets: [], link: { label: L("מרכז חריגות", "Exception center"), href: "/exceptions" } };
      const high = xs.filter((x) => x.severity === "high").length;
      return { text: L(`${xs.length} חריגות פתוחות, ${high} בחומרה גבוהה.`, `${xs.length} open exceptions, ${high} high severity.`),
        bullets: xs.slice(0, 5).map((x) => `${pair(EXCEPTION_TYPES, x.type, locale)} · ${x.title}${x.amount != null ? ` · ${amt(x.amount, x.currency)}` : ""} · ${label(SEVERITY, x.severity, locale)}`),
        link: { label: L("פתיחת מרכז החריגות", "Open exception center"), href: "/exceptions" } };
    }
    case "docs": {
      const xs = await expiring(ctx);
      if (!xs.length) return { text: L("כל מסמכי החובה בתוקף ל־30 הימים הקרובים.", "All required documents are valid for the next 30 days."), bullets: [], link: { label: L("אישורים ותוקף", "Certificates"), href: "/documents" } };
      const exp = xs.filter((x) => x.daysLeft < 0).length;
      return { text: L(`${xs.length} מסמכי חובה פגו או יפוגו ב־30 הימים הקרובים (${exp} כבר פגו).`, `${xs.length} required documents expired or expire within 30 days (${exp} already expired).`),
        bullets: xs.slice(0, 6).map((x) => `${x.supplier ?? "—"} · ${pair(DOC_TYPES, x.type, locale)} · ${x.daysLeft < 0 ? L(`פג לפני ${-x.daysLeft} ימים`, `expired ${-x.daysLeft}d ago`) : L(`עוד ${x.daysLeft} ימים`, `in ${x.daysLeft} days`)}`),
        link: { label: L("פתיחת מסמכי ספקים ותוקף", "Open supplier documents"), href: "/documents" } };
    }
    case "week": {
      const xs = await week(ctx);
      if (!xs.length) return { text: L("אין תשלומים שמועדם ב־7 הימים הקרובים.", "No payments are due in the next 7 days."), bullets: [], link: { label: L("יומן פיננסי", "Financial calendar"), href: "/calendar" } };
      const ready = xs.filter((x) => x.ready);
      return { text: L(`${xs.length} תשלומים ב־7 הימים הקרובים בסך ${ils(xs.reduce((a, x) => a + x.ils, 0))}; ${ready.length} כבר מאושרים לתשלום.`, `${xs.length} payments due in the next 7 days totalling ${ils(xs.reduce((a, x) => a + x.ils, 0))}; ${ready.length} already approved for payment.`),
        bullets: xs.slice(0, 6).map((x) => `${date(x.dueDate).slice(0, 5)} · ${x.supplier} · ${amt(x.amount, x.currency)} · ${x.ready ? L("מאושר", "approved") : L("באישור", "in approval")}`),
        link: { label: L("פתיחת היומן הפיננסי", "Open financial calendar"), href: "/calendar" } };
    }
    case "forecast": {
      const f = await buildForecast(ctx, 3);
      const m = f.months[0];
      return { text: L(`תחזית תשלומי ספקים ל${monthLabel(m.month, "he")}: ${ils(m.forecast)} (טווח ${ils(m.lo)}–${ils(m.hi)}), מתוכם ${ils(m.committed)} מחויב.`, `Supplier outflow forecast for ${monthLabel(m.month, "en")}: ${ils(m.forecast)} (range ${ils(m.lo)}–${ils(m.hi)}), of which ${ils(m.committed)} is committed.`),
        bullets: f.insights.slice(0, 3).map((x) => (locale === "en" ? x.en : x.he)), link: { label: L("פתיחת תחזית וסימולציה", "Open forecast & simulation"), href: "/forecast" } };
    }
    case "profit": {
      const r = await buildReport(ctx, { type: "profit", range: "cur" }, locale);
      const rows = [...r.rows].sort((a, b) => Number(a.pct ?? 999) - Number(b.pct ?? 999));
      const loss = rows.filter((x) => Number(x.margin) < 0);
      return { text: rows.length ? L(`${r.summary}. ${loss.length ? `${loss.length} לקוחות בהפסד החודש.` : "אין לקוחות בהפסד החודש."}`, `${r.summary}. ${loss.length ? `${loss.length} clients are loss-making this month.` : "No loss-making clients this month."}`) : L("אין עדיין הכנסות או עלויות ללקוחות החודש.", "No client revenue or cost recorded this month yet."),
        bullets: rows.slice(0, 5).map((x) => `${x.client} · ${L("רווח", "margin")} ${ils(Number(x.margin))}${x.pct != null ? ` (${x.pct}%)` : ""}`), link: { label: L("פתיחת רווחיות לקוחות", "Open client profitability"), href: "/clients" } };
    }
    case "spend": {
      const s = await spend(ctx);
      const top = s.topSuppliersYtd[0];
      return { text: L(`החודש שולמו ${ils(s.paidThisMonth)} ב־${s.paymentsThisMonth} תשלומים; מתחילת השנה ${ils(s.paidYtd)}.${top ? ` הספק ששולם לו הכי הרבה: ${top.name} (${ils(top.ils)}).` : ""}`, `This month ${ils(s.paidThisMonth)} was paid in ${s.paymentsThisMonth} payments; year to date ${ils(s.paidYtd)}.${top ? ` Top supplier: ${top.name} (${ils(top.ils)}).` : ""}`),
        bullets: s.topSuppliersYtd.map((x) => `${x.name} · ${ils(x.ils)} · ${x.n} ${L("תשלומים", "payments")} · ${L("אחרון", "last")} ${date(x.last)}`),
        link: canView(ctx, "analytics") ? { label: L("פתיחת אנליטיקה", "Open analytics"), href: "/analytics" } : { label: L("דרישות תשלום", "Payment requests"), href: "/payments" } };
    }
    default: {
      // "where is X / how do I do Y" → point at the screen, if the user may open it
      const NAV: { kw: string[]; screen: Parameters<typeof canView>[1]; href: string; he: string; en: string; tipHe: string; tipEn: string }[] = [
        { kw: ["חוז", "contract", "חתימ", "sign"], screen: "contracts", href: "/contracts", he: "חוזים וחתימות", en: "Contracts & signatures", tipHe: "החוזים נמצאים במסך ״חוזים וחתימות״ — בתוקף, ממתינים לחתימה ולחידוש.", tipEn: "Contracts live in \"Contracts & signatures\" — active, awaiting signature and due for renewal." },
        { kw: ["מרוכז", "אצווה", "batch", "קובץ בנק", "bank file"], screen: "finance", href: "/finance", he: "ביצוע תשלומים", en: "Payment execution", tipHe: "מרוכז תשלומים נוצר במסך ״ביצוע תשלומים״: בוחרים דרישות מאושרות, יוצרים מרוכז, מייצאים קובץ בנק ומסמנים כשולם.", tipEn: "Batches are created in \"Payment execution\": select approved requests, create a batch, export the bank file and mark it paid." },
        { kw: ["דוח", "report", "ייצוא", "export", "excel"], screen: "reports", href: "/reports", he: "דוחות", en: "Reports", tipHe: "במסך ״דוחות״ בוחרים סוג דוח וטווח ומייצאים ל־CSV, Excel או PDF.", tipEn: "In \"Reports\" pick a report type and range and export to CSV, Excel or PDF." },
        { kw: ["הזמנ", "invite", "ספק חדש", "new supplier", "onboard"], screen: "suppliers", href: "/suppliers", he: "ספקים", en: "Suppliers", tipHe: "ספק חדש מוזמן מהמסך ״ספקים״ ← ״הזמנת ספק״, שולח קישור קליטה ממותג.", tipEn: "Invite a new supplier from \"Suppliers\" → \"Invite supplier\"; it sends a branded onboarding link." },
        { kw: ["קבל", "receipt"], screen: "receipts", href: "/receipts", he: "קבלות אחרי תשלום", en: "Receipts after payment", tipHe: "קבלות וחשבוניות מס אחרי תשלום מנוהלות במסך ״קבלות אחרי תשלום״.", tipEn: "Receipts and tax invoices after payment are tracked in \"Receipts after payment\"." },
        { kw: ["יומן", "calendar", "לוח שנה"], screen: "analytics", href: "/calendar", he: "יומן פיננסי", en: "Financial calendar", tipHe: "מועדי התשלום לפי יום נמצאים ב״יומן פיננסי״.", tipEn: "Due dates by day are in the \"Financial calendar\"." },
      ];
      const ql = q.toLowerCase();
      const nav = NAV.find((n) => n.kw.some((k) => ql.includes(k)));
      if (nav) return canView(ctx, nav.screen) ? { text: L(nav.tipHe, nav.tipEn), bullets: [], link: { label: L(`פתיחת ${nav.he}`, `Open ${nav.en}`), href: nav.href } } : deny(L(nav.he, nav.en));
      const can: string[] = [];
      if (SCREEN_OF.pending(ctx)) can.push(L("מה מחכה לאישור שלי?", "What's waiting for my approval?"));
      if (SCREEN_OF.week(ctx)) can.push(L("אילו תשלומים יוצאים השבוע?", "Which payments go out this week?"));
      if (SCREEN_OF.overdue(ctx)) can.push(L("מה באיחור?", "What's overdue?"));
      if (SCREEN_OF.exceptions(ctx)) can.push(L("אילו חריגות פתוחות?", "Which exceptions are open?"));
      if (SCREEN_OF.docs(ctx)) can.push(L("אילו מסמכים פגים?", "Which documents are expiring?"));
      if (SCREEN_OF.spend(ctx)) can.push(L("כמה הוצאנו החודש?", "How much did we spend this month?"));
      if (SCREEN_OF.supplier(ctx)) can.push(L("ספק + שם או מספר SUP", "supplier name or SUP number"));
      if (SCREEN_OF.forecast(ctx)) can.push(L("מה התחזית לחודש הבא?", "What's next month's forecast?"));
      return { text: L("לא בטוח שהבנתי. אני מחובר לנתוני הארגון שמותר לך לראות — אפשר לשאול למשל:", "I'm not sure I understood. I'm connected to the organization data you're allowed to see — you can ask, for example:"), bullets: can, link: null };
    }
  }
}

// ───────── language model (optional) ─────────
export async function modelAnswer(ctx: Ctx, q: string, locale: Locale, history: { role: "user" | "ai"; text: string }[]): Promise<AiAnswer | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const { data, links } = await gatherContext(ctx, q);
  const system = [
    "You are Payrail AI, the internal assistant of Payrail — a vendor & payment operations system (suppliers, payment requests and approvals, payments, exceptions, documents, contracts, analytics, forecasts).",
    `Answer in ${locale === "en" ? "English" : "Hebrew"}, concisely (1–2 sentences plus up to 6 short bullets). Amounts in ILS use ₪ and Latin digits.`,
    "Use ONLY the JSON data context below. It already contains exactly what this user is permitted to see; if the question needs data that is not in the context, say you don't have access to it in their role and suggest asking an admin. Never invent numbers, suppliers or ids.",
    `Reply with a single JSON object and nothing else: {"text": string, "bullets": string[], "link": {"label": string, "href": string} | null}. "href" must be one of: ${JSON.stringify(links.map((l) => l.href))}.`,
    `DATA CONTEXT:\n${JSON.stringify(data)}`,
  ].join("\n\n");
  const msgs: { role: "user" | "assistant"; content: string }[] = [];
  for (const h of history.slice(-6)) msgs.push({ role: h.role === "user" ? "user" : "assistant", content: h.text.slice(0, 600) });
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  msgs.push({ role: "user", content: q });
  // merge consecutive same-role turns
  const merged = msgs.reduce<typeof msgs>((a, m) => { const last = a[a.length - 1]; if (last && last.role === m.role) last.content += "\n" + m.content; else a.push({ ...m }); return a; }, []);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 800, output_config: { effort: "low" }, system, messages: merged }),
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) { console.error("[ai] anthropic", r.status, (await r.text()).slice(0, 300)); return null; }
    const body = (await r.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (body.stop_reason === "refusal") return null;
    const text = (body.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
    if (!text) return null;
    const m = text.match(/\{[\s\S]*\}/);
    let parsed: Partial<AiAnswer> | null = null;
    try { parsed = m ? JSON.parse(m[0]) : null; } catch { parsed = null; }
    if (!parsed || typeof parsed.text !== "string") return { text: text.slice(0, 1500), bullets: [], link: null, source: "model" };
    const link = parsed.link && typeof parsed.link.href === "string" && links.some((l) => l.href === parsed!.link!.href) ? { label: String(parsed.link.label ?? "").slice(0, 60) || parsed.link.href, href: parsed.link.href } : null;
    return { text: parsed.text.slice(0, 1500), bullets: Array.isArray(parsed.bullets) ? parsed.bullets.slice(0, 8).map((b) => String(b).slice(0, 200)) : [], link, source: "model" };
  } catch (e) {
    console.error("[ai] anthropic call failed", e instanceof Error ? e.message : e);
    return null;
  }
}
