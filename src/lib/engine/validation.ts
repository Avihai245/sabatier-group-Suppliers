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

export async function validateRequest(i: ValidateInput): Promise<Flag[]> {
  const flags: Flag[] = [];
  const [org, sup] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: i.orgId } }),
    db.supplier.findUniqueOrThrow({ where: { id: i.supplierId }, include: { documents: true, contracts: true, bankAccounts: true } }),
  ]);
  const notThis = i.excludeRequestId ? { id: { not: i.excludeRequestId } } : {};

  // 1 · supplier must be active
  if (sup.status !== "active")
    flags.push({ code: "supplier_inactive", severity: "block", he: `הספק אינו פעיל (${label(SUPPLIER_STATUS, sup.status, "he")}). פנו לאיש הקשר בחברה.`, en: `Supplier is not active (${label(SUPPLIER_STATUS, sup.status, "en")}). Contact your company representative.` });

  // 2 · duplicate invoice number for the same supplier
  const dupInv = await db.paymentRequest.findFirst({ where: { supplierId: sup.id, invoiceNumber: i.invoiceNumber.trim(), status: { notIn: EXCLUDED }, kind: "invoice", ...notThis } });
  if (dupInv) flags.push({ code: "duplicate_invoice", severity: "block", he: `חשבונית ${i.invoiceNumber} כבר הוגשה בדרישה ${dupInv.number}`, en: `Invoice ${i.invoiceNumber} was already submitted in ${dupInv.number}`, ref: dupInv.id });

  // 3 · same PDF (hash) submitted before
  if (i.fileHash) {
    const dupFile = await db.paymentRequest.findFirst({ where: { organizationId: i.orgId, fileHash: i.fileHash, status: { notIn: EXCLUDED }, ...notThis } });
    if (dupFile) flags.push({ code: "duplicate_file", severity: "block", he: `אותו קובץ הוגש בעבר בדרישה ${dupFile.number}`, en: `The same file was submitted before in ${dupFile.number}`, ref: dupFile.id });
  }

  // 4 · required document missing or expired
  const now = new Date();
  const required = sup.documents.filter((d) => d.required);
  const bad = required.filter((d) => d.status === "expired" || (d.validUntil && d.validUntil < now));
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
  const since = new Date(); since.setMonth(since.getMonth() - 6);
  const hist = await db.paymentRequest.findMany({ where: { supplierId: sup.id, status: { notIn: EXCLUDED }, kind: "invoice", createdAt: { gte: since }, ...notThis }, select: { total: true } });
  if (hist.length >= 2) {
    const avg = hist.reduce((s, r) => s + r.total, 0) / hist.length;
    if (avg > 0 && i.total > avg * 1.2) {
      const p = Math.round((i.total / avg - 1) * 100);
      flags.push({ code: "above_avg", severity: "warn", he: `${p}% מעל הממוצע של 6 חודשים`, en: `${p}% above the 6-month average` });
    }
  }

  // 10 · bank changed in the last 30 days
  const recent = sup.bankAccounts.find((b) => b.status === "active" && b.verifiedAt && Date.now() - b.verifiedAt.getTime() < 30 * 86400000 && sup.bankAccounts.some((x) => x.status === "history"));
  if (recent) flags.push({ code: "bank_recent", severity: "warn", he: "חשבון הבנק שונה ב־30 הימים האחרונים", en: "Bank account changed in the last 30 days" });

  // 11 · same amount + supplier + month as another invoice (a credit note of the same amount is not a twin)
  const twin = await db.paymentRequest.findFirst({ where: { supplierId: sup.id, total: i.total, billingMonth: i.billingMonth, status: { notIn: EXCLUDED }, kind: "invoice", ...notThis, NOT: { invoiceNumber: i.invoiceNumber.trim() } } });
  if (twin) flags.push({ code: "twin", severity: "warn", he: `סכום וחודש זהים לדרישה ${twin.number}`, en: `Same amount and month as ${twin.number}`, ref: twin.id });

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
        if (amt > rest + 0.5) flags.push({ code: "budget_over", severity: "block", he: `הסכום (${Math.round(amt).toLocaleString("en-US")}) עובר את יתרת התקציב (${Math.round(rest).toLocaleString("en-US")})`, en: `Amount (${Math.round(amt).toLocaleString("en-US")}) exceeds the remaining budget (${Math.round(rest).toLocaleString("en-US")})` });
      }
    }
  }
  return flags;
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
