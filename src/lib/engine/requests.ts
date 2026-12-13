// Payment request lifecycle shared by the supplier portal and internal "request on behalf of supplier".
import "server-only";
import { db } from "../db";
import { nextNumber } from "../numbering";
import { saveUpload, DOCS_ONLY } from "../files";
import { audit } from "../audit";
import { notify } from "../notify";
import type { Ctx } from "../auth";
import { validateRequest, hasBlock, type Flag } from "./validation";
import { buildChain, consumeBudget, dueDateFor, withholdingFor } from "./approval";

export type RequestInput = {
  orgId: string;
  supplierId: string;
  invoiceNumber: string;
  invoiceDate?: Date | null;
  billingMonth: string;
  amountBeforeVat: number;
  vatAmount: number;
  total?: number;
  currency?: string;
  description?: string;
  department?: string | null;
  budgetId?: string | null;
  kind?: "invoice" | "credit";
  file?: File | null;
  fileHash?: string | null;
  filePath?: string | null;
  source: "portal" | "internal" | "recurring";
  actorName: string;
  actorId?: string | null;
};

export async function openException(e: {
  orgId: string; type: string; severity?: "high" | "medium" | "low"; title: string; detail?: string;
  /** English versions for the notification only; the exception row keeps the Hebrew title/detail. */
  titleEn?: string; detailEn?: string;
  supplierId?: string | null; requestId?: string | null; clientId?: string | null; bankAccountId?: string | null; amount?: number | null; currency?: string;
}) {
  // avoid duplicates of the same open exception
  const existing = await db.exception.findFirst({ where: { organizationId: e.orgId, type: e.type, status: "open", requestId: e.requestId ?? undefined, supplierId: e.supplierId ?? undefined, clientId: e.clientId ?? undefined, bankAccountId: e.bankAccountId ?? undefined } });
  if (existing) return existing;
  const owner = await db.user.findFirst({ where: { organizationId: e.orgId, role: "finmgr", status: "active" } });
  const ex = await db.exception.create({
    data: {
      organizationId: e.orgId, number: await nextNumber(e.orgId, "EXC"), type: e.type, severity: e.severity ?? "medium",
      title: e.title, detail: e.detail, supplierId: e.supplierId ?? null, requestId: e.requestId ?? null, clientId: e.clientId ?? null,
      bankAccountId: e.bankAccountId ?? null, amount: e.amount ?? null, currency: e.currency ?? "ILS", ownerId: owner?.id ?? null,
    },
  });
  await notify([owner?.id], { kind: "exception", title: `חריגה חדשה · ${ex.title}`, titleEn: `New exception · ${e.titleEn ?? ex.title}`, body: e.detail ?? "", bodyEn: e.detailEn, link: `/exceptions/${ex.id}` });
  return ex;
}

/** Validate → create → store invoice file → compute chain. Returns blocking flags instead of creating when blocked. */
export async function submitPaymentRequest(i: RequestInput, ctx: Ctx | null): Promise<{ ok: true; id: string; number: string; flags: Flag[]; approver?: string | null } | { ok: false; flags: Flag[] }> {
  const org = await db.organization.findUniqueOrThrow({ where: { id: i.orgId } });
  const sup = await db.supplier.findUniqueOrThrow({ where: { id: i.supplierId } });
  const currency = i.currency ?? sup.currency;
  // only currencies the payment side can actually pay (bank files, rates, limits) are accepted
  if (!["ILS", "USD"].includes(currency)) return { ok: false, flags: [{ code: "currency", severity: "block", he: `מטבע לא נתמך: ${String(currency).slice(0, 8)} (ILS / USD בלבד)`, en: `Unsupported currency: ${String(currency).slice(0, 8)} (ILS / USD only)` }] };
  const vat = currency === "ILS" && sup.entityType !== "exempt" && sup.entityType !== "foreign" ? i.vatAmount : i.vatAmount || 0;
  const total = i.total ?? Math.round((i.amountBeforeVat + vat) * 100) / 100;

  let saved: Awaited<ReturnType<typeof saveUpload>> | null = null;
  if (i.file) saved = await saveUpload(i.file, "invoices", DOCS_ONLY);
  const fileHash = saved?.sha256 ?? i.fileHash ?? null;

  let flags = await validateRequest({
    orgId: i.orgId, supplierId: sup.id, invoiceNumber: i.invoiceNumber, billingMonth: i.billingMonth,
    amountBeforeVat: i.amountBeforeVat, vatAmount: vat, total, currency, fileHash, budgetId: i.budgetId,
  });
  // a credit note gives money back: budget control does not apply to it
  if (i.kind === "credit") flags = flags.filter((f) => !f.code.startsWith("budget"));
  if (hasBlock(flags)) {
    // A supplier re-sending a file already submitted is a work item; one open exception per original request (= per
    // file: the check always points at the earliest request with that file). An internal user who retries a file
    // gets the block next to the field and no exception.
    const dupFile = i.source === "portal" ? flags.find((f) => f.code === "duplicate_file") : undefined;
    if (dupFile) await openException({ orgId: i.orgId, type: "duplicate_file", severity: "high", title: `ניסיון הגשה חוזרת של קובץ · ${sup.name}`, titleEn: `Repeat file submission attempt · ${sup.name}`, detail: dupFile.he, detailEn: dupFile.en, supplierId: sup.id, requestId: dupFile.ref, amount: total, currency });
    return { ok: false, flags };
  }

  const invoiceDate = i.invoiceDate ?? new Date();
  const wh = withholdingFor(sup, i.amountBeforeVat);
  const number = await nextNumber(i.orgId, "PAY");
  const r = await db.paymentRequest.create({
    data: {
      organizationId: i.orgId, number, kind: i.kind ?? "invoice", supplierId: sup.id,
      invoiceNumber: i.invoiceNumber.trim(), invoiceDate, billingMonth: i.billingMonth,
      amountBeforeVat: i.amountBeforeVat, vatAmount: vat, total, currency, withholding: wh, netAmount: Math.round((total - wh) * 100) / 100,
      description: i.description, department: i.department ?? sup.department, budgetId: i.budgetId ?? null,
      status: "submitted", submittedAt: new Date(), dueDate: dueDateFor(invoiceDate, sup.paymentTerms),
      flags: JSON.stringify(flags), fileHash, source: i.source, createdById: i.actorId ?? null,
    },
  });
  if (saved) {
    await db.document.create({ data: { organizationId: i.orgId, code: await nextNumber(i.orgId, "DOC"), supplierId: sup.id, paymentRequestId: r.id, type: "invoice", name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, uploadedBy: i.actorName } });
  }
  await audit(ctx, { orgId: i.orgId, actorName: i.actorName, actorId: i.actorId, action: "request.submitted", entityType: "PaymentRequest", entityId: r.id, entityLabel: number, after: { total, currency, invoice: r.invoiceNumber, flags: flags.map((f) => f.code) }, source: i.source === "portal" ? "portal" : "UI" });
  await consumeBudget(r.id);
  const steps = await buildChain(r.id);
  // warnings that deserve an exception work item
  const twin = flags.find((f) => f.code === "twin");
  if (twin) await openException({ orgId: i.orgId, type: "duplicate_invoice", severity: "medium", title: `חשד לכפילות · ${sup.name}`, titleEn: `Suspected duplicate · ${sup.name}`, detail: twin.he, detailEn: twin.en, supplierId: sup.id, requestId: r.id, amount: total, currency });
  void org;
  return { ok: true, id: r.id, number, flags, approver: steps[0]?.approverName };
}

/** Supplier fixes a request returned for changes → re-validated and a fresh chain is computed. */
export async function resubmitRequest(requestId: string, patch: Partial<Pick<RequestInput, "invoiceNumber" | "amountBeforeVat" | "vatAmount" | "description" | "billingMonth" | "budgetId">> & { file?: File | null }, actorName: string, ctx: Ctx | null) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, include: { supplier: true } });
  if (r.status !== "changes") throw new Error("הדרישה אינה ממתינה לתיקון · Request is not awaiting changes");
  let fileHash = r.fileHash;
  if (patch.file) {
    const saved = await saveUpload(patch.file, "invoices", DOCS_ONLY);
    fileHash = saved.sha256;
    await db.document.create({ data: { organizationId: r.organizationId, code: await nextNumber(r.organizationId, "DOC"), supplierId: r.supplierId, paymentRequestId: r.id, type: "invoice", name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, uploadedBy: actorName, version: 2 } });
  }
  const before = patch.amountBeforeVat ?? r.amountBeforeVat;
  const vat = patch.vatAmount ?? r.vatAmount;
  const total = Math.round((before + vat) * 100) / 100;
  const flags = await validateRequest({ orgId: r.organizationId, supplierId: r.supplierId, invoiceNumber: patch.invoiceNumber ?? r.invoiceNumber, billingMonth: patch.billingMonth ?? r.billingMonth, amountBeforeVat: before, vatAmount: vat, total, currency: r.currency, fileHash, budgetId: patch.budgetId ?? r.budgetId, excludeRequestId: r.id });
  if (hasBlock(flags)) return { ok: false as const, flags };
  const wh = withholdingFor(r.supplier, before);
  await db.paymentRequest.update({ where: { id: r.id }, data: { invoiceNumber: patch.invoiceNumber ?? r.invoiceNumber, amountBeforeVat: before, vatAmount: vat, total, withholding: wh, netAmount: total - wh, description: patch.description ?? r.description, billingMonth: patch.billingMonth ?? r.billingMonth, budgetId: patch.budgetId ?? r.budgetId, fileHash, flags: JSON.stringify(flags), status: "submitted", submittedAt: new Date() } });
  await audit(ctx, { orgId: r.organizationId, actorName, action: "request.resubmitted", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { total: r.total }, after: { total }, source: ctx ? "UI" : "portal" });
  await consumeBudget(r.id);
  await buildChain(r.id);
  return { ok: true as const, flags };
}
