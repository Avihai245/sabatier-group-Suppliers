// Payment execution helpers shared by the payments / finance / batches / receipts / exceptions modules.
// Marking paid (full or partial), batch membership, receipt requirements and bank-change side effects.
import "server-only";
import { db, j } from "./db";
import { token, type Ctx } from "./auth";
import { audit } from "./audit";
import { nextNumber } from "./numbering";
import { saveUpload } from "./files";
import { sendMail, appUrl, btn } from "./mail";
import { notify } from "./notify";
import { emitWebhook } from "./webhooks";
import { REQUEST_TRANSITIONS } from "./status";
import { assertSeparation, tellSupplier, releaseBudget } from "./engine/approval";
import { paymentBlockers, parseFlags, type Flag } from "./engine/validation";
import { openException } from "./engine/requests";
import { closeSettledExceptions } from "./engine/exceptions";
import { money } from "./format";

/** Engine errors are written "עברית · English" — show the half that matches the UI language. */
export function bi(msg: string, locale: "he" | "en") {
  const parts = msg.split(" · ");
  if (parts.length === 2 && /[֐-׿]/.test(parts[0]) && !/[֐-׿]/.test(parts[1])) return locale === "en" ? parts[1] : parts[0];
  return msg;
}

export function canMove(from: string, to: string) {
  return (REQUEST_TRANSITIONS[from] ?? []).includes(to);
}
export function assertMove(from: string, to: string) {
  if (!canMove(from, to)) throw new Error(`מעבר סטטוס לא חוקי (${from} → ${to}) · Invalid status transition (${from} → ${to})`);
}

/** Amount still to pay on a request (net of withholding, minus partial payments already made). */
export function remainingOf(r: { netAmount: number; total: number; paidAmount: number; creditApplied?: number }) {
  // netAmount 0 means "not computed" only when no credit note was offset; a fully credited invoice really owes nothing
  const due = r.netAmount > 0 || (r.creditApplied ?? 0) > 0 ? r.netAmount : r.total;
  return Math.max(0, Math.round((due - r.paidAmount) * 100) / 100);
}

export const STEP_STATUS: Record<string, string> = { manager: "manager", legal: "manager", finance: "finance", cfo: "finance", ceo: "finance" };

/** Status a request returns to when it re-enters its approval chain (first pending step), or approved when none left. */
export async function approvalStageStatus(requestId: string) {
  const s = await db.approvalStep.findFirst({ where: { requestId, decision: "pending" }, orderBy: { order: "asc" } });
  return s ? STEP_STATUS[s.kind] ?? "finance" : "approved";
}

/** Isolate masked account fragments (e.g. "••••2210") in a label so RTL text does not flip them. */
export function isoMasked(label: string) {
  return label.replace(/•+\d+/g, (m) => `\u2066${m}\u2069`);
}

export function maskAccount(acc: string | null | undefined) {
  if (!acc) return "—";
  const d = acc.replace(/\s/g, "");
  return "\u2066••••" + d.slice(-4) + "\u2069"; // LTR-isolated so it does not flip inside RTL text
}

/** Create the "tax invoice / receipt" requirement for a payment and email the supplier a direct upload link. */
export async function requireReceipt(paymentId: string, ctx: Ctx | null) {
  const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { request: { include: { supplier: true } } } });
  const r = p.request;
  const existing = await db.documentRequest.findFirst({ where: { paymentId: p.id, status: "pending" } });
  const dr = existing ?? await db.documentRequest.create({
    data: { organizationId: p.organizationId, supplierId: r.supplierId, type: "tax_invoice_receipt", period: r.billingMonth, paymentId: p.id, token: token(18), createdById: ctx?.user.id ?? null, note: `${r.number} · ${p.number}` },
  });
  await db.payment.update({ where: { id: p.id }, data: { receiptStatus: "missing", receiptNextAt: new Date(Date.now() + 3 * 86400000) } });
  if (r.supplier.email) {
    await sendMail(p.organizationId, r.supplier.email, `נדרשת חשבונית מס / קבלה · ${r.number}`,
      `<p>שלום ${r.supplier.contactName ?? r.supplier.name},</p><p>העברנו תשלום של ${p.amount.toLocaleString("en-US")} ${p.currency} עבור חשבונית ${r.invoiceNumber} (${r.billingMonth}). להשלמת הרישום נא להעלות חשבונית מס / קבלה.</p><p>מספר ספק: <b>${r.supplier.number}</b></p>${btn(appUrl(`/upload/${dr.token}`), "העלאת חשבונית מס / קבלה · Upload receipt")}`, "receipt-request");
  }
  return dr;
}

type PayInput = { date: Date; amount: number; reference: string; proof?: File | null; notifySupplier: boolean; sourceAccount?: string | null; paymentId?: string | null };

/**
 * Mark a request paid (fully or partially). Server-side rules: segregation of duties, payment blockers,
 * status transition, amount ≤ remaining. Records a Payment (TRN), USD rate at payment, receipt requirement,
 * webhook and supplier notice.
 */
/** Run a follow-up step with a few retries (SQLite write contention); log instead of failing the caller. */
async function afterwards(what: string, fn: () => Promise<unknown>) {
  for (let i = 0; i < 4; i++) {
    try { await fn(); return; } catch (e) {
      if (i === 3) { console.error(`[payment] ${what} failed after retries:`, e instanceof Error ? e.message : e); return; }
      await new Promise((ok) => setTimeout(ok, 300 * (i + 1)));
    }
  }
}

const ALREADY = "התשלום כבר נרשם — רעננו את המסך · This payment was already recorded — refresh the page";

export async function markPaidCore(ctx: Ctx, requestId: string, i: PayInput) {
  const r = await db.paymentRequest.findFirst({ where: { id: requestId, organizationId: ctx.org.id }, include: { supplier: true } });
  if (!r) throw new Error("הדרישה לא נמצאה · Request not found");
  if (!["approved", "scheduled"].includes(r.status)) throw new Error(`לא ניתן לסמן כשולם בסטטוס זה (${r.status}) · Cannot mark paid in this status`);
  if (r.kind === "credit") throw new Error("חשבונית זיכוי אינה משולמת — יש לקזז אותה מול דרישה פתוחה · A credit note is not paid out — offset it against an open request");
  await assertSeparation(r.id, ctx.user.id);
  const blockers = await paymentBlockers(r.id);
  if (blockers.length) throw new Error(`לא ניתן לשלם: ${blockers.map((b) => b.he).join(", ")} · Cannot pay: ${blockers.map((b) => b.en).join(", ")}`);
  const remaining = remainingOf(r);
  if (remaining <= 0) throw new Error("אין יתרה לתשלום — הדרישה קוזזה במלואה · Nothing left to pay — the request was fully offset");
  if (!(i.amount > 0)) throw new Error("סכום התשלום חייב להיות חיובי · Amount must be positive");
  if (i.amount > remaining + 0.01) throw new Error(`הסכום גבוה מהיתרה לתשלום (${remaining.toLocaleString("en-US")}) · Amount exceeds the remaining balance`);
  if (!i.reference) throw new Error("נדרשת אסמכתת בנק · Bank reference is required");

  const rate = r.currency === "USD" ? ctx.org.usdRate : null;
  const full = i.amount >= remaining - 0.01;
  const src = i.sourceAccount ?? defaultSource(ctx, r.currency);
  const planned = i.paymentId ? await db.payment.findFirst({ where: { id: i.paymentId, requestId: r.id, status: "planned" } }) : null;
  if (i.paymentId && !planned) throw new Error(ALREADY);
  const paidAmount = Math.round((r.paidAmount + i.amount) * 100) / 100;
  const number = planned ? null : await nextNumber(ctx.org.id, "TRN");
  // One transaction, guarded by the state that was validated above: of several identical submissions that arrive
  // together (double click, two tabs, a network retry) exactly one records the payment, the rest are refused.
  const pay = await db.$transaction(async (tx) => {
    const paid = await (async () => {
    const claim = await tx.paymentRequest.updateMany({
      // also guarded on the credit state: a credit applied meanwhile changes what is owed, so this payment is refused
      where: { id: r.id, status: r.status, paidAmount: r.paidAmount, creditApplied: r.creditApplied, netAmount: r.netAmount },
      data: full ? { paidAmount, status: "paid", paidAt: i.date, rateAtPayment: rate, holdReason: null } : { paidAmount, rateAtPayment: rate },
    });
    if (claim.count !== 1) throw new Error(ALREADY);
    if (planned) {
      const u = await tx.payment.updateMany({ where: { id: planned.id, status: "planned" }, data: { status: "paid", paidAt: i.date, amount: i.amount, rate, reference: i.reference, sourceAccount: src ?? planned.sourceAccount, markedById: ctx.user.id, markedByName: ctx.user.name } });
      if (u.count !== 1) throw new Error(ALREADY);
      return tx.payment.findUniqueOrThrow({ where: { id: planned.id } });
    }
    // any other planned row (e.g. request sits in a batch) is superseded by this direct payment
    if (full) await tx.payment.deleteMany({ where: { requestId: r.id, status: "planned" } });
    return tx.payment.create({ data: { organizationId: ctx.org.id, number: number!, requestId: r.id, batchId: r.batchId, status: "paid", paidAt: i.date, amount: i.amount, currency: r.currency, rate, reference: i.reference, sourceAccount: src, markedById: ctx.user.id, markedByName: ctx.user.name } });
    })();
    // the audit row is part of the payment: both are written or neither
    await audit(ctx, { action: "request.paid", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: r.status, paidAmount: r.paidAmount }, after: { status: full ? "paid" : r.status, paidAmount, payment: paid.number, amount: i.amount, reference: i.reference, rate, partial: !full } }, tx);
    return paid;
  }).catch((e: unknown) => {
    const m = e instanceof Error ? e.message : String(e);
    if (m === ALREADY) throw e;
    if (/timed? ?out|SQLITE_BUSY|database is locked/i.test(m)) throw new Error("המערכת עמוסה ברגע זה והתשלום לא נרשם — נסו שוב · The system is busy and the payment was not recorded — try again");
    throw e;
  });
  if (i.proof) {
    const saved = await saveUpload(i.proof, "proofs");
    const doc = await db.document.create({ data: { organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "DOC"), supplierId: r.supplierId, paymentRequestId: r.id, paymentId: pay.id, type: "proof", name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, uploadedBy: ctx.user.name } });
    await db.payment.update({ where: { id: pay.id }, data: { proofPath: doc.id } });
  }
  // Follow-up work after the payment is recorded. It is retried, and a failure here never reports the payment itself
  // as failed (it is already in the ledger); the receipt requirement is also re-created by the daily receipts job.
  // an overdue / approval-deadline exception on a request that is now paid has nothing left to decide
  if (full) await afterwards("exceptions", () => closeSettledExceptions(ctx.org.id, [r.id]));
  await afterwards("receipt request", () => requireReceipt(pay.id, ctx));
  if (i.notifySupplier) {
    await afterwards("supplier notice", () => tellSupplier(r.id, full ? `דרישה ${r.number} שולמה` : `תשלום חלקי עבור ${r.number}`,
      `${money(i.amount, r.currency, { decimals: i.amount % 1 !== 0 })} · אסמכתא ${i.reference}${full ? "" : ` · יתרה ${money(remaining - i.amount, r.currency, { decimals: (remaining - i.amount) % 1 !== 0 })}`}`));
  }
  await afterwards("webhook", () => emitWebhook(ctx.org.id, "payment.paid", { requestId: r.id, number: r.number, payment: pay.number, amount: i.amount, currency: r.currency, rate, reference: i.reference, paidAt: i.date.toISOString(), full, supplier: r.supplier.number }));
  return { payment: pay, full, remaining: Math.max(0, remaining - i.amount) };
}

export function sourceAccounts(ctx: Ctx) {
  return j<{ id: string; label: string; bank: string; branch: string; account: string; currency: string }[]>(ctx.org.sourceAccounts, []);
}
function defaultSource(ctx: Ctx, cur: string) {
  const a = sourceAccounts(ctx);
  return (a.find((x) => x.currency === cur) ?? a[0])?.id ?? null;
}

/** Take a request out of its (draft) batch: delete the planned transfer, status back to approved. */
/**
 * Take a request out of its batch, back to "approved". Only from the state just read (still scheduled in the same batch,
 * nothing paid meanwhile), in one transaction with the removal of its planned transfer. Returns false when the request
 * changed meanwhile (for example the batch was paid at the same moment): then nothing is touched.
 */
export async function removeFromBatch(requestId: string, flag?: Flag): Promise<boolean> {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId } });
  if (r.status !== "scheduled" || !r.batchId) return false;
  const flags = parseFlags(r.flags);
  if (flag && !flags.some((f) => f.code === flag.code)) flags.push(flag);
  return db.$transaction(async (tx) => {
    const u = await tx.paymentRequest.updateMany({
      where: { id: requestId, status: "scheduled", batchId: r.batchId, paidAmount: r.paidAmount, payments: { none: { status: "paid", batchId: r.batchId } } },
      data: { batchId: null, status: "approved", flags: JSON.stringify(flags) },
    });
    if (u.count !== 1) return false;
    await tx.payment.deleteMany({ where: { requestId, status: "planned" } });
    return true;
  });
}

/**
 * Spec F3 edge case: while a supplier's bank change is pending, its requests may not sit in a batch that has
 * not been paid yet — remove them and flag. Safe to call any time (idempotent). Call it when a bank account is
 * created with status "pending".
 */
export async function pullPendingBankFromBatches(orgId: string, supplierId?: string) {
  const reqs = await db.paymentRequest.findMany({
    where: { organizationId: orgId, batchId: { not: null }, status: "scheduled", ...(supplierId ? { supplierId } : {}), supplier: { bankAccounts: { some: { status: "pending" } } } },
    include: { supplier: true },
  });
  const out: string[] = [];
  for (const r of reqs) {
    const b = await db.paymentBatch.findUnique({ where: { id: r.batchId! } });
    if (!b || !["draft", "exported"].includes(b.status)) continue;
    if (!(await removeFromBatch(r.id, { code: "bank_pending", severity: "warn", he: `הוצאה מהאצווה ${b.number}: שינוי חשבון בנק ממתין לאימות`, en: `Removed from batch ${b.number}: bank change pending verification` }))) continue;
    await audit(null, { orgId, actorName: "system", action: "batch.removed", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, after: { batch: b.number, reason: "bank_pending" }, source: "system" });
    out.push(r.number);
  }
  return out;
}

/** Fail a scheduled transfer: request → failed, planned payment → failed, exception opened for follow-up. */
export async function failPayment(ctx: Ctx, requestId: string, reason: string) {
  const r = await db.paymentRequest.findFirst({ where: { id: requestId, organizationId: ctx.org.id }, include: { supplier: true } });
  if (!r) throw new Error("not found");
  assertMove(r.status, "failed");
  await db.payment.updateMany({ where: { requestId, status: "planned" }, data: { status: "failed", markedById: ctx.user.id, markedByName: ctx.user.name } });
  await db.paymentRequest.update({ where: { id: r.id }, data: { status: "failed", batchId: null, holdReason: reason } });
  await openException({ orgId: ctx.org.id, type: "other", severity: "high", title: `תשלום נכשל · ${r.supplier.name} · ${r.number}`, titleEn: `Payment failed · ${r.supplier.name} · ${r.number}`, detail: reason, supplierId: r.supplierId, requestId: r.id, amount: remainingOf(r), currency: r.currency });
  await audit(ctx, { action: "request.failed", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: r.status }, after: { status: "failed", reason } });
  const fin = await db.user.findMany({ where: { organizationId: ctx.org.id, role: { in: ["finmgr"] }, status: "active" } });
  await notify(fin.map((u) => u.id), { kind: "exception", title: `תשלום נכשל · ${r.number}`, titleEn: `Payment failed · ${r.number}`, body: reason, link: `/payments/${r.id}` });
}

export { releaseBudget };
