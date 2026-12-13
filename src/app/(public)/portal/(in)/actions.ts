"use server";
// Supplier-portal mutations. Each action re-reads the supplier from the portal session (portalCtx) and checks
// that every id received from the form belongs to that supplier before touching it.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notify, usersByRole } from "@/lib/notify";
import { nextNumber } from "@/lib/numbering";
import { saveUpload, fileFrom, DOCS_ONLY } from "@/lib/files";
import { sendOtp } from "@/lib/otp";
import { sendMail, esc } from "@/lib/mail";
import { extractInvoice, type Extracted } from "@/lib/extract";
import { submitPaymentRequest, resubmitRequest, openException } from "@/lib/engine/requests";
import { currentStep, dueDateFor } from "@/lib/engine/approval";
import { mailRequestReceived, mailBankChangeRequested } from "@/lib/supplierMail";
import type { Flag } from "@/lib/engine/validation";
import { run, str, numv, type ActionResult } from "@/lib/action";
import { readStored } from "@/lib/files";
import { DOC_TYPES } from "@/lib/status";
import { supplierCanFix, RETURNED_INTERNAL } from "../_lib/pstatus";
import { portalCtx, budgetControlOn, checkPortalOtp, issueBankGrant, hasBankGrant, consumeBankGrant, recentOtps, CERT_EXCLUDE } from "../_lib/ctx";

const r2 = (n: number) => Math.round(n * 100) / 100;
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Which form field a validation flag belongs to (so it is shown next to that field). */
const FLAG_FIELD: Record<string, string> = {
  duplicate_invoice: "invoiceNumber", duplicate_file: "file", budget_required: "budgetId", budget_invalid: "budgetId", budget_over: "budgetId",
  locked_month: "billingMonth", total_mismatch: "vatAmount", vat_rate: "vatAmount",
};
function flagsToFields(flags: Flag[], locale: "he" | "en") {
  const fe: Record<string, string> = {};
  for (const f of flags) {
    const k = FLAG_FIELD[f.code] ?? "_general";
    const msg = locale === "en" ? f.en : f.he;
    if (f.severity === "block") fe[k] = fe[k] ? `${fe[k]} · ${msg}` : msg;
  }
  return fe;
}

/** Who on the company side should hear from the supplier about a request: the current approver, else the owner. */
async function companyContactFor(requestId: string, ownerId: string | null) {
  const step = await currentStep(requestId);
  return step?.approverId ?? ownerId;
}

// ───────────── New payment request ─────────────

export type DraftInvoice = { docId: string; name: string; size: number; extracted: Extracted; duplicateOf?: string | null };

/** Store the uploaded invoice once (draft Document), extract its fields and report an early duplicate-file hit. */
export async function extractDraftInvoice(fd: FormData): Promise<ActionResult<DraftInvoice>> {
  return run<DraftInvoice>(async () => {
    const { sup, L, actor } = await portalCtx();
    const file = fileFrom(fd, "file");
    if (!file) return { ok: false, error: L("לא נבחר קובץ", "No file selected") };
    let saved;
    try { saved = await saveUpload(file, "invoices", DOCS_ONLY); } catch (e) {
      const m = String((e as Error).message);
      return { ok: false, error: m.includes("large") ? L("הקובץ גדול מ־10MB", "File is larger than 10MB") : m.includes("type") ? L("סוג קובץ לא נתמך — PDF, JPG או PNG", "Unsupported file type — PDF, JPG or PNG") : m };
    }
    // housekeeping: drafts this supplier abandoned more than a day ago
    await db.document.deleteMany({ where: { supplierId: sup.id, type: "invoice", paymentRequestId: null, status: "pending", uploadedBy: { startsWith: "portal-draft:" }, createdAt: { lt: new Date(Date.now() - 86400000) } } });
    const doc = await db.document.create({
      data: { organizationId: sup.organizationId, code: await nextNumber(sup.organizationId, "DOC"), supplierId: sup.id, type: "invoice", name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, status: "pending", uploadedBy: `portal-draft:${actor}` },
    });
    const buf = await readStored(saved.path);
    const extracted = await extractInvoice(buf, saved.mime);
    delete extracted.text;
    const dup = await db.paymentRequest.findFirst({ where: { organizationId: sup.organizationId, fileHash: saved.sha256, status: { notIn: ["cancelled", "rejected", "draft"] } }, select: { number: true } });
    return { ok: true, data: { docId: doc.id, name: saved.name, size: saved.size, extracted, duplicateOf: dup?.number ?? null } };
  });
}

export async function submitPortalRequest(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, org, L, locale, actor } = await portalCtx();
    const fe: Record<string, string> = {};
    const docId = str(fd, "docId");
    const invoiceNumber = str(fd, "invoiceNumber");
    const invoiceDateS = str(fd, "invoiceDate");
    const billingMonth = str(fd, "billingMonth");
    const before = numv(fd, "amountBeforeVat");
    let vat = numv(fd, "vatAmount");
    const currency = str(fd, "currency") === "USD" ? "USD" : str(fd, "currency") === "ILS" ? "ILS" : sup.currency;
    const description = str(fd, "description").slice(0, 1000);
    const budgetId = str(fd, "budgetId") || null;

    const draft = docId ? await db.document.findFirst({ where: { id: docId, supplierId: sup.id, type: "invoice", paymentRequestId: null } }) : null;
    if (!draft) fe.file = L("יש לצרף את קובץ החשבונית", "Attach the invoice file");
    if (!invoiceNumber) fe.invoiceNumber = L("נדרש מספר חשבונית", "Invoice number is required");
    else if (invoiceNumber.length > 40) fe.invoiceNumber = L("מספר חשבונית ארוך מדי", "Invoice number is too long");
    const invoiceDate = invoiceDateS ? new Date(invoiceDateS) : null;
    if (!invoiceDate || isNaN(invoiceDate.getTime())) fe.invoiceDate = L("נדרש תאריך חשבונית", "Invoice date is required");
    else if (invoiceDate.getTime() > Date.now() + 86400000) fe.invoiceDate = L("תאריך החשבונית עתידי", "Invoice date is in the future");
    if (!YM.test(billingMonth)) fe.billingMonth = L("נדרש חודש חיוב", "Billing month is required");
    if (!isFinite(before) || before <= 0) fe.amountBeforeVat = L("נדרש סכום לפני מע״מ גדול מאפס", "Amount before VAT must be greater than zero");
    const vatApplies = currency === "ILS" && sup.entityType !== "exempt" && sup.entityType !== "foreign";
    if (!vatApplies) vat = isFinite(vat) && vat > 0 ? vat : 0;
    else if (!isFinite(vat) || vat < 0) fe.vatAmount = L("סכום מע״מ לא תקין", "Invalid VAT amount");
    const needBudget = budgetControlOn(sup, org);
    if (budgetId) {
      const b = await db.supplierBudget.findFirst({ where: { id: budgetId, supplierId: sup.id } });
      if (!b) fe.budgetId = L("התקציב שנבחר אינו שלך", "That budget does not belong to you");
    } else if (needBudget) fe.budgetId = L("יש לבחור פרויקט ותקציב", "Choose a project budget");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות המסומנים", "Please fix the highlighted fields") };
    if (budgetId) {
      const b = await db.supplierBudget.findFirst({ where: { id: budgetId, supplierId: sup.id } });
      if (b && b.month !== billingMonth) return { ok: false, fieldErrors: { budgetId: L("התקציב שנבחר אינו של חודש החיוב — בחרו פרויקט של אותו חודש", "The chosen budget is for another billing month. Pick a project of that month") }, error: L("הפרויקט שנבחר אינו מתאים לחודש החיוב", "The chosen project doesn't match the billing month") };
    }

    const res = await submitPaymentRequest({
      orgId: sup.organizationId, supplierId: sup.id, invoiceNumber, invoiceDate, billingMonth,
      amountBeforeVat: r2(before), vatAmount: r2(vat), total: r2(before + vat), currency, description: description || undefined,
      department: sup.department, budgetId, fileHash: draft!.sha256, filePath: draft!.filePath, source: "portal", actorName: actor,
    }, null);
    if (!res.ok) {
      const block = res.flags.find((f) => f.severity === "block");
      return { ok: false, fieldErrors: flagsToFields(res.flags, locale), data: { flags: res.flags }, error: block ? (locale === "en" ? block.en : block.he) : L("הדרישה לא הוגשה", "The request was not submitted") };
    }
    // attach the already-stored invoice file to the new request
    await db.document.update({ where: { id: draft!.id }, data: { paymentRequestId: res.id, status: "valid", uploadedBy: actor } });
    await mailRequestReceived(res.id);
    const saved = await db.paymentRequest.findUnique({ where: { id: res.id }, select: { dueDate: true } });
    revalidatePath("/portal", "layout");
    return { ok: true, message: `${L("הדרישה הוגשה", "Request submitted")} · ${res.number}`, data: { id: res.id, number: res.number, approver: res.approver ?? null, flags: res.flags, dueDate: saved?.dueDate?.toISOString() ?? null, terms: sup.paymentTerms } };
  });
}

// ───────────── Request thread & resubmission ─────────────

async function ownRequest(supplierId: string, id: string) {
  return db.paymentRequest.findFirst({ where: { id, supplierId } });
}

export async function sendPortalMessage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor } = await portalCtx();
    const r = await ownRequest(sup.id, str(fd, "requestId"));
    if (!r) return { ok: false, error: L("הדרישה לא נמצאה", "Request not found") };
    const text = str(fd, "text").slice(0, 2000);
    if (!text) return { ok: false, fieldErrors: { text: L("ההודעה ריקה", "Message is empty") } };
    await db.message.create({ data: { organizationId: sup.organizationId, entityType: "request", entityId: r.id, channel: "supplier", authorName: actor, fromSupplier: true, text } });
    const to = await companyContactFor(r.id, sup.ownerId);
    await notify([to], { kind: "approval", title: `הודעה מהספק · ${sup.name} · ${r.number}`, titleEn: `Message from supplier · ${sup.name} · ${r.number}`, body: text.slice(0, 280), link: `/payments/${r.id}` });
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: "request.message", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, after: { channel: "supplier", length: text.length }, source: "portal" });
    revalidatePath(`/portal/requests/${r.id}`);
    return { ok: true, message: L("ההודעה נשלחה", "Message sent") };
  });
}

export async function resubmitPortalRequest(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, org, L, locale, actor } = await portalCtx();
    const r = await ownRequest(sup.id, str(fd, "requestId"));
    if (!r) return { ok: false, error: L("הדרישה לא נמצאה", "Request not found") };
    if (r.status !== "changes") return { ok: false, error: L("הדרישה אינה ממתינה לתיקון", "This request is not awaiting changes") };
    // a request entered by company staff is returned to that staff member, never to the supplier
    if (!supplierCanFix(r)) return { ok: false, error: L(RETURNED_INTERNAL.he, RETURNED_INTERNAL.en) };
    const fe: Record<string, string> = {};
    const invoiceNumber = str(fd, "invoiceNumber");
    const billingMonth = str(fd, "billingMonth");
    const before = numv(fd, "amountBeforeVat");
    let vat = numv(fd, "vatAmount");
    const budgetId = str(fd, "budgetId") || null;
    const invoiceDateS = str(fd, "invoiceDate");
    const invoiceDate = invoiceDateS ? new Date(invoiceDateS) : r.invoiceDate;
    if (!invoiceDate || isNaN(invoiceDate.getTime())) fe.invoiceDate = L("נדרש תאריך חשבונית", "Invoice date is required");
    else if (invoiceDate.getTime() > Date.now() + 86400000) fe.invoiceDate = L("תאריך החשבונית עתידי", "Invoice date is in the future");
    if (!invoiceNumber) fe.invoiceNumber = L("נדרש מספר חשבונית", "Invoice number is required");
    if (!YM.test(billingMonth)) fe.billingMonth = L("נדרש חודש חיוב", "Billing month is required");
    if (!isFinite(before) || before <= 0) fe.amountBeforeVat = L("נדרש סכום לפני מע״מ גדול מאפס", "Amount before VAT must be greater than zero");
    const vatApplies = r.currency === "ILS" && sup.entityType !== "exempt" && sup.entityType !== "foreign";
    if (!vatApplies) vat = isFinite(vat) && vat > 0 ? vat : 0;
    else if (!isFinite(vat) || vat < 0) fe.vatAmount = L("סכום מע״מ לא תקין", "Invalid VAT amount");
    if (budgetId && !(await db.supplierBudget.findFirst({ where: { id: budgetId, supplierId: sup.id } }))) fe.budgetId = L("התקציב שנבחר אינו שלך", "That budget does not belong to you");
    else if (!budgetId && budgetControlOn(sup, org)) fe.budgetId = L("יש לבחור פרויקט ותקציב", "Choose a project budget");
    const file = fileFrom(fd, "file");
    if (file && file.size > 10 * 1024 * 1024) fe.file = L("הקובץ גדול מ־10MB", "File is larger than 10MB");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות המסומנים", "Please fix the highlighted fields") };

    const res = await resubmitRequest(r.id, { invoiceNumber, billingMonth, amountBeforeVat: r2(before), vatAmount: r2(vat), description: str(fd, "description").slice(0, 1000) || undefined, budgetId, file }, actor, null);
    if (!res.ok) {
      const fe2 = flagsToFields(res.flags, locale);
      // blocks that belong to no form field (supplier on hold, missing certificates…) go in the message itself
      const block = res.flags.find((f) => f.severity === "block");
      return { ok: false, fieldErrors: fe2, data: { flags: res.flags }, error: block ? (locale === "en" ? block.en : block.he) : L("ההגשה החוזרת לא בוצעה", "The resubmission didn't go through") };
    }
    // the invoice date is part of the fix: store it and move the expected payment date with it (end of month + terms)
    if (invoiceDate && (!r.invoiceDate || invoiceDate.getTime() !== r.invoiceDate.getTime()))
      await db.paymentRequest.update({ where: { id: r.id }, data: { invoiceDate, dueDate: dueDateFor(invoiceDate, sup.paymentTerms) } });
    await db.message.create({ data: { organizationId: sup.organizationId, entityType: "request", entityId: r.id, channel: "supplier", authorName: actor, fromSupplier: true, text: L("הדרישה תוקנה והוגשה מחדש.", "The request was corrected and resubmitted.") } });
    revalidatePath("/portal", "layout");
    return { ok: true, message: `${L("הדרישה הוגשה מחדש", "Request resubmitted")} · ${r.number}` };
  });
}

// ───────────── Payments: receipt upload ─────────────

export type ReceiptGuess = { docNo?: string; docDate?: string; amount?: number; read: boolean };

/** Read a receipt the supplier is about to upload (nothing is stored here) to prefill number, date and amount. */
export async function readReceiptFile(fd: FormData): Promise<ActionResult<ReceiptGuess>> {
  return run<ReceiptGuess>(async () => {
    const { sup, L } = await portalCtx();
    const p = await db.payment.findFirst({ where: { id: str(fd, "paymentId"), request: { supplierId: sup.id } }, select: { id: true } });
    if (!p) return { ok: false, error: L("התשלום לא נמצא", "Payment not found") };
    const file = fileFrom(fd, "file");
    if (!file || file.size > 10 * 1024 * 1024 || !DOCS_ONLY.includes(file.type)) return { ok: true, data: { read: false } };
    const x = await extractInvoice(Buffer.from(await file.arrayBuffer()), file.type);
    const read = !!(x.invoiceNumber || x.invoiceDate || x.total);
    return { ok: true, data: { read, docNo: x.invoiceNumber, docDate: x.invoiceDate, amount: x.total } };
  });
}

export async function uploadPaymentReceipt(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor } = await portalCtx();
    const p = await db.payment.findFirst({ where: { id: str(fd, "paymentId"), request: { supplierId: sup.id } }, include: { request: true } });
    if (!p) return { ok: false, error: L("התשלום לא נמצא", "Payment not found") };
    const fe: Record<string, string> = {};
    const file = fileFrom(fd, "file");
    const docNo = str(fd, "docNo").slice(0, 40);
    const dateS = str(fd, "docDate");
    const amount = numv(fd, "amount");
    const type = ["receipt", "tax_invoice_receipt", "tax_invoice"].includes(str(fd, "type")) ? str(fd, "type") : "tax_invoice_receipt";
    if (!file) fe.file = L("יש לצרף את המסמך", "Attach the document");
    if (!docNo) fe.docNo = L("נדרש מספר מסמך", "Document number is required");
    const docDate = dateS ? new Date(dateS) : null;
    if (!docDate || isNaN(docDate.getTime())) fe.docDate = L("נדרש תאריך מסמך", "Document date is required");
    if (!isFinite(amount) || amount <= 0) fe.amount = L("נדרש סכום", "Amount is required");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    let saved;
    try { saved = await saveUpload(file!, "receipts", DOCS_ONLY); } catch { return { ok: false, fieldErrors: { file: L("קובץ לא נתמך (PDF/JPG/PNG עד 10MB)", "Unsupported file (PDF/JPG/PNG up to 10MB)") } }; }
    const doc = await db.document.create({ data: { organizationId: sup.organizationId, code: await nextNumber(sup.organizationId, "DOC"), supplierId: sup.id, paymentId: p.id, paymentRequestId: p.requestId, type, name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, status: "valid", uploadedBy: actor } });
    await db.payment.update({ where: { id: p.id }, data: { receiptStatus: "received", receiptDocNo: docNo, receiptDate: docDate, receiptAmount: r2(amount), receiptDocId: doc.id } });
    await db.documentRequest.updateMany({ where: { supplierId: sup.id, status: "pending", paymentId: p.id }, data: { status: "fulfilled", documentId: doc.id } });
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: "document.uploaded", entityType: "Payment", entityId: p.id, entityLabel: p.number, after: { type, docNo, amount: r2(amount), doc: doc.code }, source: "portal" });
    // anything from the amount transferred up to the invoice's gross share (tax withheld included) is fine — as on the upload link
    const gross = p.request.netAmount > 0 && p.request.total > 0 ? (p.amount * p.request.total) / p.request.netAmount : p.amount;
    const gap = r2(amount) < p.amount - 1 || r2(amount) > Math.max(p.amount, gross) + 1;
    await notify([sup.ownerId], { kind: "doc", title: `התקבלה ${DOC_TYPES[type]?.[0] ?? "קבלה"} · ${sup.name}`, titleEn: `${DOC_TYPES[type]?.[1] ?? "Receipt"} received · ${sup.name}`, body: `${p.number} · ${docNo}${gap ? ` · הסכום (${amount}) שונה מהתשלום (${p.amount})` : ""}`, bodyEn: `${p.number} · ${docNo}${gap ? ` · the amount (${amount}) differs from the payment (${p.amount})` : ""}`, link: `/suppliers/${sup.id}` });
    revalidatePath("/portal", "layout");
    return { ok: true, message: `${L("המסמך התקבל", "Document received")} · ${docNo}` };
  });
}

// ───────────── Documents & certificates ─────────────

export async function uploadCertificate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor } = await portalCtx();
    const fe: Record<string, string> = {};
    const replaceId = str(fd, "replaceId");
    const prev = replaceId ? await db.document.findFirst({ where: { id: replaceId, supplierId: sup.id } }) : null;
    if (replaceId && !prev) return { ok: false, error: L("המסמך לא נמצא", "Document not found") };
    const type = prev?.type ?? str(fd, "type");
    if (!DOC_TYPES[type] || CERT_EXCLUDE.includes(type)) fe.type = L("יש לבחור סוג מסמך", "Choose a document type");
    const file = fileFrom(fd, "file");
    if (!file) fe.file = L("יש לצרף קובץ", "Attach a file");
    const vS = str(fd, "validUntil");
    const validUntil = vS ? new Date(vS) : null;
    if (vS && (!validUntil || isNaN(validUntil.getTime()))) fe.validUntil = L("תאריך לא תקין", "Invalid date");
    else if (validUntil && validUntil < new Date()) fe.validUntil = L("תוקף המסמך כבר עבר — יש להעלות אישור בתוקף", "This document has already expired — upload a valid one");
    if (!validUntil && ["books", "withholding", "insurance"].includes(type)) fe.validUntil = L("נדרש תאריך תוקף לאישור זה", "This certificate needs a validity date");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    let saved;
    try { saved = await saveUpload(file!, "docs", DOCS_ONLY); } catch { return { ok: false, fieldErrors: { file: L("קובץ לא נתמך (PDF/JPG/PNG עד 10MB)", "Unsupported file (PDF/JPG/PNG up to 10MB)") } }; }
    const last = await db.document.findFirst({ where: { supplierId: sup.id, type }, orderBy: { version: "desc" } });
    // stays non-gating while pending; on approval it takes over "required" from the version it replaces
    const name = prev?.name ?? last?.name ?? DOC_TYPES[type][0];
    const doc = await db.document.create({ data: { organizationId: sup.organizationId, code: await nextNumber(sup.organizationId, "DOC"), supplierId: sup.id, type, name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, validUntil, required: false, status: "pending", uploadedBy: actor, version: (last?.version ?? 0) + 1 } });
    // A supplier cannot certify themselves: the upload waits for an internal check and only then replaces the
    // previous version (which keeps gating payments until that moment).
    await db.documentRequest.updateMany({ where: { supplierId: sup.id, status: "pending", type }, data: { status: "fulfilled", documentId: doc.id } });
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: "document.uploaded", entityType: "Document", entityId: doc.id, entityLabel: doc.code, before: prev ? { version: prev.version, validUntil: prev.validUntil } : undefined, after: { type, version: doc.version, validUntil }, source: "portal" });
    await notify([sup.ownerId], { kind: "doc", title: `${sup.name} העלה/תה ${DOC_TYPES[type][0]}`, titleEn: `${sup.name} uploaded ${DOC_TYPES[type][1]}`, body: validUntil ? `בתוקף עד ${validUntil.toLocaleDateString("en-GB")}` : "", bodyEn: validUntil ? `Valid until ${validUntil.toLocaleDateString("en-GB")}` : "", link: `/suppliers/${sup.id}` });
    revalidatePath("/portal", "layout");
    return { ok: true, message: `${L("המסמך הועלה וממתין לבדיקה", "Document uploaded — pending review")} · ${doc.code}` };
  });
}

// ───────────── Bank details change (fresh OTP → new account pending verification) ─────────────

export async function sendBankCode(_: ActionResult, _fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actorEmail } = await portalCtx();
    if (!actorEmail) return { ok: false, error: L("אין כתובת אימייל רשומה לאימות", "No email address on file for verification") };
    if ((await recentOtps(actorEmail, `bank:${sup.id}`)) >= 5) return { ok: false, error: L("נשלחו יותר מדי קודים. נסו שוב בעוד כמה דקות.", "Too many codes sent. Try again in a few minutes.") };
    await sendOtp(sup.organizationId, actorEmail, "login", { supplierId: sup.id, refId: `bank:${sup.id}` });
    return { ok: true, message: L("קוד אימות נשלח למייל", "Verification code emailed"), data: { step: "code" } };
  });
}

export async function verifyBankCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actorEmail } = await portalCtx();
    const otp = await checkPortalOtp(actorEmail, "login", str(fd, "code"), `bank:${sup.id}`);
    if (!otp || otp.supplierId !== sup.id) return { ok: false, fieldErrors: { code: L("הקוד שגוי או שפג תוקפו", "The code is wrong or has expired") } };
    await issueBankGrant(sup.id, actorEmail);
    return { ok: true, message: L("הזהות אומתה — אפשר להזין את הפרטים החדשים (15 דקות)", "Identity verified — enter the new details (15 minutes)"), data: { step: "form" } };
  });
}

export async function submitBankChange(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor } = await portalCtx();
    const grant = await hasBankGrant(sup.id);
    if (!grant) return { ok: false, error: L("נדרש אימות מחדש בקוד לפני שינוי פרטי בנק", "A fresh verification code is required before changing bank details"), data: { step: "start" } };
    if (await db.bankAccount.findFirst({ where: { supplierId: sup.id, status: "pending" } })) return { ok: false, error: L("כבר קיימת בקשת שינוי שממתינה לאימות", "A change request is already awaiting verification") };
    const foreign = sup.entityType === "foreign" || sup.currency === "USD";
    const fe: Record<string, string> = {};
    const bankName = str(fd, "bankName"), bankCode = str(fd, "bankCode"), branch = str(fd, "branch");
    const accountNumber = str(fd, "accountNumber").replace(/[\s-]/g, ""), holderName = str(fd, "holderName");
    const iban = str(fd, "iban").replace(/\s/g, "").toUpperCase(), swift = str(fd, "swift").replace(/\s/g, "").toUpperCase();
    if (!bankName) fe.bankName = L("נדרש שם בנק", "Bank name is required");
    if (!foreign && !/^\d{1,3}$/.test(bankCode)) fe.bankCode = L("קוד בנק — עד 3 ספרות", "Bank code — up to 3 digits");
    if (!foreign && !/^\d{1,4}$/.test(branch)) fe.branch = L("מספר סניף — עד 4 ספרות", "Branch — up to 4 digits");
    if (!/^[0-9A-Za-z]{4,20}$/.test(accountNumber)) fe.accountNumber = L("מספר חשבון לא תקין", "Invalid account number");
    if (!holderName) fe.holderName = L("נדרש שם בעל החשבון", "Account holder is required");
    if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban)) fe.iban = L("IBAN לא תקין", "Invalid IBAN");
    if (swift && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(swift)) fe.swift = L("SWIFT לא תקין", "Invalid SWIFT");
    const file = fileFrom(fd, "file");
    if (!file) fe.file = L("יש לצרף אישור בעלות על החשבון", "Attach proof of account ownership");
    const same = await db.bankAccount.findFirst({ where: { supplierId: sup.id, status: "active", accountNumber, bankCode: bankCode || undefined, branch: branch || undefined } });
    if (same) fe.accountNumber = L("זה החשבון הפעיל הנוכחי", "This is already the active account");
    if (await db.bankAccount.count({ where: { supplierId: sup.id, status: "pending" } })) return { ok: false, error: L("כבר ממתינה בקשה לשינוי חשבון בנק — נעדכן אתכם כשתיבדק", "A bank change request is already pending — we'll let you know once it is checked") };
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    let saved;
    try { saved = await saveUpload(file!, "bank", DOCS_ONLY); } catch { return { ok: false, fieldErrors: { file: L("קובץ לא נתמך (PDF/JPG/PNG עד 10MB)", "Unsupported file (PDF/JPG/PNG up to 10MB)") } }; }
    const doc = await db.document.create({ data: { organizationId: sup.organizationId, code: await nextNumber(sup.organizationId, "DOC"), supplierId: sup.id, type: "bank_ownership", name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, status: "pending", uploadedBy: actor } });
    const bnkCode = await nextNumber(sup.organizationId, "BNK");
    // Re-check inside a transaction (serialized by the write queue) so parallel submissions cannot open two pending changes.
    const acc = await db.$transaction(async (tx) => {
      if (await tx.bankAccount.count({ where: { supplierId: sup.id, status: "pending" } })) return null;
      return tx.bankAccount.create({
      data: { supplierId: sup.id, code: bnkCode, bankName, bankCode: bankCode || null, branch: branch || null, accountNumber, iban: iban || null, swift: swift || null, holderName, currency: sup.currency, status: "pending", enteredBy: "supplier", enteredByName: actor, documentId: doc.id },
      });
    });
    if (!acc) {
      await db.document.delete({ where: { id: doc.id } }).catch(() => {});
      return { ok: false, error: L("כבר ממתינה בקשה לשינוי חשבון בנק — נעדכן אתכם כשתיבדק", "A bank change request is already pending — we will update you once it is reviewed") };
    }
    await consumeBankGrant(grant.id);
    const nameMismatch = holderName.replace(/[\s"״׳'.,-]/g, "") !== sup.name.replace(/[\s"״׳'.,-]/g, "");
    const detailEn = `${sup.name} requested to change the bank account to ${bankName} ${bankCode ? bankCode + "-" : ""}${branch ? branch + "-" : ""}••••${accountNumber.slice(-4)}. Verified with a one-time email code.${nameMismatch ? ` Note: the account holder name (${holderName}) differs from the supplier name.` : ""} Independent phone verification with a documented contact is required.`;
    const detail = `${sup.name} ביקש/ה להחליף חשבון בנק ל־${bankName} ${bankCode ? bankCode + "-" : ""}${branch ? branch + "-" : ""}••••${accountNumber.slice(-4)}. אומת בקוד חד־פעמי במייל.${nameMismatch ? ` שים לב: שם בעל החשבון (${holderName}) שונה משם הספק.` : ""} נדרש אימות טלפוני עצמאי מול איש קשר מתועד.`;
    await openException({ orgId: sup.organizationId, type: "bank_change", severity: "high", title: `שינוי פרטי בנק · ${sup.name}`, titleEn: `Bank details change · ${sup.name}`, detail, detailEn, supplierId: sup.id, bankAccountId: acc.id });
    const fin = await usersByRole(sup.organizationId, ["finmgr"]);
    await notify([...fin.map((u) => u.id), sup.ownerId], { kind: "bank", title: `בקשת שינוי חשבון בנק · ${sup.name}`, titleEn: `Bank account change request · ${sup.name}`, body: "החשבון החדש ממתין לאימות. התשלומים לספק מושהים עד לאימות.", bodyEn: "The new account is pending verification. Payments to the supplier are on hold until it is verified.", link: `/suppliers/${sup.id}` });
    await mailBankChangeRequested(sup.id, { bankName, accountNumber }, actor);
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: "bank.requested", entityType: "BankAccount", entityId: acc.id, entityLabel: acc.code, after: { bankName, bankCode, branch, account: `••••${accountNumber.slice(-4)}`, holderName, otpVerified: true }, source: "portal" });
    revalidatePath("/portal", "layout");
    return { ok: true, message: `${L("הבקשה נשלחה לאימות", "Request sent for verification")} · ${acc.code}`, data: { step: "done" } };
  });
}

// ───────────── Profile & contacts ─────────────

export async function updatePortalProfile(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor } = await portalCtx();
    const phone = str(fd, "phone").slice(0, 40), address = str(fd, "address").slice(0, 200), contactName = str(fd, "contactName").slice(0, 80);
    const fe: Record<string, string> = {};
    if (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone)) fe.phone = L("מספר טלפון לא תקין", "Invalid phone number");
    if (!contactName) fe.contactName = L("נדרש איש קשר", "Contact name is required");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const before = { phone: sup.phone, address: sup.address, contactName: sup.contactName };
    const after = { phone: phone || null, address: address || null, contactName };
    await db.supplier.update({ where: { id: sup.id }, data: after });
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: "supplier.updated", entityType: "Supplier", entityId: sup.id, entityLabel: sup.number, before, after, source: "portal" });
    revalidatePath("/portal", "layout");
    return { ok: true, message: L("הפרטים נשמרו", "Details saved") };
  });
}

export async function savePortalContact(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor } = await portalCtx();
    const id = str(fd, "contactId");
    const existing = id ? await db.supplierContact.findFirst({ where: { id, supplierId: sup.id } }) : null;
    if (id && !existing) return { ok: false, error: L("איש הקשר לא נמצא", "Contact not found") };
    const name = str(fd, "name").slice(0, 80), role = str(fd, "role").slice(0, 60), email = str(fd, "email").toLowerCase().slice(0, 120), phone = str(fd, "phone").slice(0, 40);
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("נדרש שם", "Name is required");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fe.email = L("אימייל לא תקין", "Invalid email");
    if (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone)) fe.phone = L("טלפון לא תקין", "Invalid phone");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const data = { name, role: role || null, email: email || null, phone: phone || null, notify: fd.get("notify") === "on" };
    const c = existing ? await db.supplierContact.update({ where: { id: existing.id }, data }) : await db.supplierContact.create({ data: { ...data, supplierId: sup.id } });
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: existing ? "supplier.contact_updated" : "supplier.contact_added", entityType: "Supplier", entityId: sup.id, entityLabel: sup.number, before: existing ? { name: existing.name, email: existing.email, phone: existing.phone } : undefined, after: { name: c.name, email: c.email, phone: c.phone }, source: "portal" });
    if (email && email !== existing?.email) await notify([sup.ownerId], { kind: "system", title: `${sup.name} עדכן/ה איש קשר`, titleEn: `${sup.name} updated a contact`, body: `${name} · ${email} — כתובת זו יכולה להיכנס לפורטל הספקים`, bodyEn: `${name} · ${email}: this address can sign in to the supplier portal`, link: `/suppliers/${sup.id}` });
    if (email && email !== existing?.email && sup.email && sup.email.toLowerCase() !== email)
      await sendMail(sup.organizationId, sup.email, L("נוספה כתובת כניסה לפורטל הספקים", "A sign-in address was added to the supplier portal"),
        `<p>${esc(actor)} ${L("הוסיף/ה את הכתובת", "added the address")} <b>${esc(email)}</b> (${esc(name)}) ${L("כאיש קשר. כתובת זו יכולה מעכשיו להיכנס לפורטל הספקים של", "as a contact. This address can now sign in to the supplier portal of")} ${esc(sup.name)}.</p><p>${L("אם לא אתם ביצעתם את השינוי — היכנסו לפורטל, הסירו את איש הקשר ופנו אלינו.", "If this was not you, sign in to the portal, remove the contact and contact us.")}</p>`, "portal_contact");
    revalidatePath("/portal/profile");
    return { ok: true, message: existing ? L("איש הקשר עודכן", "Contact updated") : L("איש הקשר נוסף", "Contact added") };
  });
}

export async function removePortalContact(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { sup, L, actor, contact } = await portalCtx();
    const c = await db.supplierContact.findFirst({ where: { id: str(fd, "contactId"), supplierId: sup.id } });
    if (!c) return { ok: false, error: L("איש הקשר לא נמצא", "Contact not found") };
    if (c.isPrimary) return { ok: false, error: L("לא ניתן להסיר את איש הקשר הראשי", "The primary contact cannot be removed") };
    if (contact?.id === c.id) return { ok: false, error: L("לא ניתן להסיר את עצמך", "You cannot remove yourself") };
    await db.supplierContact.delete({ where: { id: c.id } });
    await audit(null, { orgId: sup.organizationId, actorName: actor, action: "supplier.contact_removed", entityType: "Supplier", entityId: sup.id, entityLabel: sup.number, before: { name: c.name, email: c.email }, source: "portal" });
    revalidatePath("/portal/profile");
    return { ok: true, message: L("איש הקשר הוסר", "Contact removed") };
  });
}
