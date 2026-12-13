// Submission & pre-payment validation (spec §7). Blocking checks stop the action; warnings travel as flags.
import "server-only";
import { db, j } from "../db";
import { addMonths } from "../format";
import { SUPPLIER_STATUS, label } from "../status";

export type Flag = { code: string; severity: "block" | "warn"; he: string; en: string; ref?: string };

export type ValidateInput = {
  orgId: string;
  supplierId: string;
  invoiceNumber: string;
  billingMonth: string; // YYYY-MM
  amountBeforeVat: number;
  vatAmount: number;
  total: number;
  currency: string;
  fileHash?: string | null;
  budgetId?: string | null;
  excludeRequestId?: string | null; // when re-validating an existing request
  invoiceDate?: Date | null;
};

const EXCLUDED = ["cancelled", "rejected", "draft"];

type Org = { lockedMonth: string | null; vatRate: number; budgetControl: boolean };
type Sup = {
  id: string; status: string; entityType: string | null; budgetMode: string;
  documents: { type: string; name: string; required: boolean; status: string; validUntil: Date | null }[];
  contracts: { status: string; validTo: Date | null }[];
  bankAccounts: { status: string; verifiedAt: Date | null }[];
};
const SUP_INCLUDE = { documents: true, contracts: true, bankAccounts: true } as const;

/** Checks that depend only on the supplier (and the organization): the same answer for every request of that supplier. */
function supplierChecks(sup: Sup): Flag[] {
  const flags: Flag[] = [];
  // 1 · supplier must be active
  if (sup.status !== "active")
    flags.push({ code: "supplier_inactive", severity: "block", he: `הספק אינו פעיל (${label(SUPPLIER_STATUS, sup.status, "he")}). פנו לאיש הקשר בחברה.`, en: `Supplier is not active (${label(SUPPLIER_STATUS, sup.status, "en")}). Contact your company representative.` });
  // 4 · required document missing or expired
  const now = new Date();
  const bad = sup.documents.filter((d) => d.required && (d.status === "expired" || (d.validUntil && d.validUntil < now)));
  for (const d of bad) flags.push({ code: "doc_expired", severity: "block", he: `מסמך חובה פג תוקף: ${d.name}`, en: `Required document expired: ${d.name}` });
  const needTypes = sup.entityType === "foreign" ? ["w8"] : ["books"];
  for (const t of needTypes) {
    if (!sup.documents.some((d) => d.type === t && d.status !== "rejected" && d.status !== "pending"))
      flags.push({ code: "doc_missing", severity: "block", he: t === "w8" ? "חסר מסמך W-8 / W-9" : "חסר אישור ניהול ספרים", en: t === "w8" ? "W-8 / W-9 form missing" : "Bookkeeping certificate missing" });
  }
  // 5 · contract expired or unsigned (only if the supplier works under contracts)
  if (sup.contracts.length) {
    const live = sup.contracts.some((c) => (c.status === "active" || c.status === "renew") && (!c.validTo || c.validTo >= now));
    if (!live) flags.push({ code: "contract", severity: "block", he: "אין חוזה בתוקף וחתום — נדרש חידוש או חתימה", en: "No signed, valid contract — renewal or signature required" });
  }
  // 6 · bank details missing / pending (warn at submission, blocks payment)
  const activeBank = sup.bankAccounts.find((b) => b.status === "active");
  const pendingBank = sup.bankAccounts.find((b) => b.status === "pending");
  if (!activeBank) flags.push({ code: "bank_missing", severity: "warn", he: "אין חשבון בנק מאומת — התשלום ייחסם עד לאימות", en: "No verified bank account — payment blocked until verified" });
  else if (pendingBank) flags.push({ code: "bank_pending", severity: "warn", he: "שינוי חשבון בנק ממתין לאימות", en: "Bank account change pending verification" });
  // 10 · bank changed in the last 30 days
  const recent = sup.bankAccounts.find((b) => b.status === "active" && b.verifiedAt && Date.now() - b.verifiedAt.getTime() < 30 * 86400000 && sup.bankAccounts.some((x) => x.status === "history"));
  if (recent) flags.push({ code: "bank_recent", severity: "warn", he: "חשבון הבנק שונה ב־30 הימים האחרונים", en: "Bank account changed in the last 30 days" });
  return flags;
}

/** What the request-level checks need from the database, already looked up. */
type Found = {
  dupInv: { id: string; number: string } | null;
  dupFile: { id: string; number: string } | null;
  hist: { total: number }[];
  twin: { id: string; number: string } | null;
};

/** Pure: request-level checks over the looked-up facts. Order of the flags matches the spec numbering. */
function requestChecks(i: ValidateInput, org: Org, sup: Sup, f: Found): Flag[] {
  const flags: Flag[] = [];
  const supFlags = supplierChecks(sup);
  const take = (...codes: string[]) => flags.push(...supFlags.filter((x) => codes.includes(x.code)));
  take("supplier_inactive");
  // 2 · duplicate invoice number for the same supplier
  if (f.dupInv) flags.push({ code: "duplicate_invoice", severity: "block", he: `חשבונית ${i.invoiceNumber} כבר הוגשה בדרישה ${f.dupInv.number}`, en: `Invoice ${i.invoiceNumber} was already submitted in ${f.dupInv.number}`, ref: f.dupInv.id });
  // 3 · same PDF (hash) submitted before
  if (f.dupFile) flags.push({ code: "duplicate_file", severity: "block", he: `אותו קובץ הוגש בעבר בדרישה ${f.dupFile.number}`, en: `The same file was submitted before in ${f.dupFile.number}`, ref: f.dupFile.id });
  take("doc_expired", "doc_missing", "contract", "bank_missing", "bank_pending");
  // 7 · locked accounting month
  if (org.lockedMonth && i.billingMonth <= org.lockedMonth)
    flags.push({ code: "locked_month", severity: "block", he: `חודש החיוב נעול. ניתן לשייך לחודש ${addMonths(org.lockedMonth, 1)}`, en: `Billing month is closed. Assign to ${addMonths(org.lockedMonth, 1)}` });
  // 8 · total ≠ before VAT + VAT
  if (Math.abs(i.amountBeforeVat + i.vatAmount - i.total) > 1)
    flags.push({ code: "total_mismatch", severity: "block", he: `הסה״כ אינו תואם: ${i.amountBeforeVat} + ${i.vatAmount} ≠ ${i.total}`, en: `Total mismatch: ${i.amountBeforeVat} + ${i.vatAmount} ≠ ${i.total}` });
  // VAT rate other than org rate (domestic only)
  if (i.currency === "ILS" && i.amountBeforeVat > 0 && sup.entityType !== "exempt") {
    const rate = (i.vatAmount / i.amountBeforeVat) * 100;
    if (Math.abs(rate - org.vatRate) > 0.6) flags.push({ code: "vat_rate", severity: "warn", he: `שיעור מע״מ ${rate.toFixed(1)}% שונה מ־${org.vatRate}%`, en: `VAT rate ${rate.toFixed(1)}% differs from ${org.vatRate}%` });
  }
  // 9 · amount above the 6-month average
  if (f.hist.length >= 2) {
    const avg = f.hist.reduce((s, r) => s + r.total, 0) / f.hist.length;
    if (avg > 0 && i.total > avg * 1.2) {
      const p = Math.round((i.total / avg - 1) * 100);
      flags.push({ code: "above_avg", severity: "warn", he: `${p}% מעל הממוצע של 6 חודשים`, en: `${p}% above the 6-month average` });
    }
  }
  take("bank_recent");
  // 11 · same amount + supplier + month as another invoice (a credit note of the same amount is not a twin)
  if (f.twin) flags.push({ code: "twin", severity: "warn", he: `סכום וחודש זהים לדרישה ${f.twin.number}`, en: `Same amount and month as ${f.twin.number}`, ref: f.twin.id });
  return flags;
}

const sixMonthsAgo = () => { const d = new Date(); d.setMonth(d.getMonth() - 6); return d; };

export async function validateRequest(i: ValidateInput): Promise<Flag[]> {
  const [org, sup] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: i.orgId } }),
    db.supplier.findUniqueOrThrow({ where: { id: i.supplierId }, include: SUP_INCLUDE }),
  ]);
  const notThis = i.excludeRequestId ? { id: { not: i.excludeRequestId } } : {};
  const [dupInv, dupFile, hist, twin] = await Promise.all([
    db.paymentRequest.findFirst({ where: { supplierId: sup.id, invoiceNumber: i.invoiceNumber.trim(), status: { notIn: EXCLUDED }, kind: "invoice", ...notThis }, select: { id: true, number: true } }),
    // the earliest request with this file, so repeated attempts always point at (and dedupe on) the same original
    i.fileHash ? db.paymentRequest.findFirst({ where: { organizationId: i.orgId, fileHash: i.fileHash, status: { notIn: EXCLUDED }, ...notThis }, orderBy: { createdAt: "asc" }, select: { id: true, number: true } }) : Promise.resolve(null),
    db.paymentRequest.findMany({ where: { supplierId: sup.id, status: { notIn: EXCLUDED }, kind: "invoice", createdAt: { gte: sixMonthsAgo() }, ...notThis }, select: { total: true } }),
    db.paymentRequest.findFirst({ where: { supplierId: sup.id, total: i.total, billingMonth: i.billingMonth, status: { notIn: EXCLUDED }, kind: "invoice", ...notThis, NOT: { invoiceNumber: i.invoiceNumber.trim() } }, select: { id: true, number: true } }),
  ]);
  const flags = requestChecks(i, org, sup, { dupInv, dupFile, hist, twin });

  // 12 · budget control (submission only against an open project budget, up to its remaining balance)
  const budgetOn = sup.budgetMode === "on" || (sup.budgetMode === "system" && org.budgetControl);
  if (budgetOn) {
    if (!i.budgetId) {
      const open = await db.supplierBudget.count({ where: { supplierId: sup.id, status: "open" } });
      flags.push({ code: "budget_required", severity: "block", he: open ? "יש לבחור פרויקט ותקציב" : "אין תקציב פתוח עבורך — פנו למנהל הספקים", en: open ? "Choose a project budget" : "No open budget — contact your vendor manager" });
    } else {
      const b = await db.supplierBudget.findUnique({ where: { id: i.budgetId } });
      if (!b || b.supplierId !== sup.id || b.status !== "open") flags.push({ code: "budget_invalid", severity: "block", he: "התקציב שנבחר אינו פתוח", en: "Selected budget is not open" });
      else {
        const rest = b.budget - b.used;
        const amt = i.amountBeforeVat;
        if (amt > rest + 0.5) flags.push({ code: "budget_over", severity: "block", he: `הסכום (₪${Math.round(amt).toLocaleString("en-US")}) עובר את יתרת התקציב (₪${Math.round(rest).toLocaleString("en-US")})`, en: `Amount (₪${Math.round(amt).toLocaleString("en-US")}) exceeds the remaining budget (₪${Math.round(rest).toLocaleString("en-US")})` });
      }
    }
  }
  return flags;
}

type LiveReq = { id: string; organizationId: string; supplierId: string; invoiceNumber: string; billingMonth: string; amountBeforeVat: number; vatAmount: number; total: number; currency: string; fileHash: string | null };

/**
 * Live re-check of many EXISTING requests at once (approval queue, request lists): the same checks 1–11 as
 * validateRequest with excludeRequestId, in six queries instead of six per request. Budget (12) is left out: it is
 * consumed at submission and its live state is shown on the request page.
 */
export async function validateMany(reqs: LiveReq[]): Promise<Map<string, Flag[]>> {
  const out = new Map<string, Flag[]>();
  if (!reqs.length) return out;
  const orgId = reqs[0].organizationId;
  const supIds = [...new Set(reqs.map((r) => r.supplierId))];
  const hashes = [...new Set(reqs.map((r) => r.fileHash).filter(Boolean) as string[])];
  const months = [...new Set(reqs.map((r) => r.billingMonth))];
  const base = { status: { notIn: EXCLUDED }, kind: "invoice" };
  const [org, sups, sameInv, sameFile, hist, sameMonth] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: orgId } }),
    db.supplier.findMany({ where: { id: { in: supIds } }, include: SUP_INCLUDE }),
    // flat IN lists (a superset, matched per request below): an OR per request would nest past SQLite's expression depth on long lists
    db.paymentRequest.findMany({ where: { ...base, supplierId: { in: supIds }, invoiceNumber: { in: [...new Set(reqs.map((r) => r.invoiceNumber.trim()))] } }, select: { id: true, number: true, supplierId: true, invoiceNumber: true } }),
    hashes.length ? db.paymentRequest.findMany({ where: { organizationId: orgId, fileHash: { in: hashes }, status: { notIn: EXCLUDED } }, orderBy: { createdAt: "asc" }, select: { id: true, number: true, fileHash: true } }) : Promise.resolve([]),
    db.paymentRequest.findMany({ where: { ...base, supplierId: { in: supIds }, createdAt: { gte: sixMonthsAgo() } }, select: { id: true, supplierId: true, total: true } }),
    db.paymentRequest.findMany({ where: { ...base, supplierId: { in: supIds }, billingMonth: { in: months } }, select: { id: true, number: true, supplierId: true, total: true, billingMonth: true, invoiceNumber: true } }),
  ]);
  const supById = new Map(sups.map((s) => [s.id, s]));
  for (const r of reqs) {
    const sup = supById.get(r.supplierId);
    if (!sup) { out.set(r.id, []); continue; }
    const inv = r.invoiceNumber.trim();
    const found: Found = {
      dupInv: sameInv.find((x) => x.id !== r.id && x.supplierId === r.supplierId && x.invoiceNumber === inv) ?? null,
      dupFile: r.fileHash ? sameFile.find((x) => x.id !== r.id && x.fileHash === r.fileHash) ?? null : null,
      hist: hist.filter((x) => x.id !== r.id && x.supplierId === r.supplierId),
      twin: sameMonth.find((x) => x.id !== r.id && x.supplierId === r.supplierId && x.billingMonth === r.billingMonth && x.total === r.total && x.invoiceNumber !== inv) ?? null,
    };
    out.set(r.id, requestChecks({ orgId, supplierId: r.supplierId, invoiceNumber: r.invoiceNumber, billingMonth: r.billingMonth, amountBeforeVat: r.amountBeforeVat, vatAmount: r.vatAmount, total: r.total, currency: r.currency, fileHash: r.fileHash }, org, sup, found));
  }
  return out;
}

/**
 * Before a request is entered: what already stops (or will hold up) a submission for each supplier — status,
 * documents, contract, bank, and an open budget when budget control is on. One query for all the suppliers.
 */
export async function submissionBlockers(orgId: string, supplierIds: string[]): Promise<Map<string, Flag[]>> {
  const out = new Map<string, Flag[]>();
  if (!supplierIds.length) return out;
  const [org, sups] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: orgId } }),
    db.supplier.findMany({ where: { id: { in: supplierIds }, organizationId: orgId }, include: { ...SUP_INCLUDE, budgets: { where: { status: "open" }, select: { id: true } } } }),
  ]);
  for (const s of sups) {
    const f = supplierChecks(s).filter((x) => x.code !== "bank_recent");
    const budgetOn = s.budgetMode === "on" || (s.budgetMode === "system" && org.budgetControl);
    if (budgetOn && !s.budgets.length) f.push({ code: "budget_required", severity: "block", he: "אין תקציב פתוח לספק — יש לפתוח תקציב פרויקט לפני ההגשה", en: "No open budget for this supplier — open a project budget before submitting" });
    out.set(s.id, f);
  }
  return out;
}

/**
 * What a list shows for an open request: the live re-check, plus any blocking flag recorded on the request itself that
 * the re-check does not produce (e.g. pulled from a batch). Stored warnings ("23% above the average" at submission) are
 * not repeated: the live check says whether they still hold. Blocks first.
 */
export function liveFlags(stored: Flag[], current: Flag[]): Flag[] {
  const all = [...current, ...stored.filter((f) => f.severity === "block" && !current.some((x) => x.code === f.code))];
  return [...all.filter((f) => f.severity === "block"), ...all.filter((f) => f.severity !== "block")];
}

export const hasBlock = (flags: Flag[]) => flags.some((f) => f.severity === "block");
export const parseFlags = (s: string | null | undefined) => j<Flag[]>(s, []);

/** Checks that gate the actual payment (spec: bank pending / doc expired block payment). */
export async function paymentBlockers(requestId: string): Promise<Flag[]> {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, select: { supplierId: true } });
  return (await supplierBlockers([r.supplierId])).get(r.supplierId) ?? [];
}

/** Payment blockers depend only on the supplier: one query for many suppliers (finance desk, batches). */
export async function supplierBlockers(supplierIds: string[]): Promise<Map<string, Flag[]>> {
  const now = new Date();
  const ids = [...new Set(supplierIds)];
  const out = new Map<string, Flag[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const sups = await db.supplier.findMany({
      where: { id: { in: ids.slice(i, i + 500) } },
      select: { id: true, status: true, bankAccounts: { select: { status: true } }, documents: { where: { required: true, validUntil: { lt: now } }, select: { name: true, validUntil: true } } },
    });
    for (const s of sups) {
      const f: Flag[] = [];
      if (!s.bankAccounts.some((b) => b.status === "active")) f.push({ code: "bank_missing", severity: "block", he: "אין חשבון בנק מאומת", en: "No verified bank account" });
      if (s.bankAccounts.some((b) => b.status === "pending")) f.push({ code: "bank_pending", severity: "block", he: "שינוי בנק ממתין לאימות", en: "Bank change pending verification" });
      for (const d of s.documents)
        f.push({ code: "doc_expired", severity: "block", he: `${d.name} פג ב־${d.validUntil!.toLocaleDateString("en-GB")}`, en: `${d.name} expired on ${d.validUntil!.toLocaleDateString("en-GB")}` });
      if (["hold", "blocked"].includes(s.status)) f.push({ code: "supplier_hold", severity: "block", he: "הספק מושהה / חסום", en: "Supplier on hold / blocked" });
      out.set(s.id, f);
    }
  }
  return out;
}
