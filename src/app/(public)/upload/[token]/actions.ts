"use server";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { run, str, numv, dateOrNull, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { saveUpload, fileFrom, DOCS_ONLY } from "@/lib/files";
import { nextNumber } from "@/lib/numbering";
import { notify } from "@/lib/notify";
import { recordReceipt } from "@/lib/receipts";
import { limitHit } from "@/lib/portal";
import { extractInvoice } from "@/lib/extract";
import { resolveUpload } from "./lib";

const OK_TYPES = ["application/pdf", "image/jpeg", "image/jpg", "image/png"];

export type UploadGuess = { read: boolean; docNo?: string; docDate?: string; amount?: number };

/** Read the receipt the supplier is about to send (nothing is stored) to prefill number, date and amount — as in the
 *  portal. Only for a link that is still open; reads per link are rate-limited; only the three fields come back. */
export async function readUploadFile(fd: FormData): Promise<ActionResult<UploadGuess>> {
  const { L } = await getI18n();
  return run<UploadGuess>(async () => {
    const tk = str(fd, "token");
    const lim = limitHit(`upload-read:${tk.slice(0, 64)}`, 30, 60 * 60000);
    if (!lim.ok) return { ok: true, data: { read: false } };
    const u = await resolveUpload(tk);
    if (!u || !u.open) return { ok: false, error: L("הקישור אינו תקף עוד", "This link is no longer valid") };
    const file = fileFrom(fd, "file");
    if (!file || file.size > 10 * 1024 * 1024 || !OK_TYPES.includes(file.type)) return { ok: true, data: { read: false } };
    const x = await extractInvoice(Buffer.from(await file.arrayBuffer()), file.type);
    const read = !!(x.invoiceNumber || x.invoiceDate || x.total);
    return { ok: true, data: { read, docNo: x.invoiceNumber, docDate: x.invoiceDate, amount: x.total } };
  });
}

export async function supplierUploadAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { L } = await getI18n();
  return run(async () => {
    const tk = str(fd, "token");
    // the token and the supplier's own payments are the authority; uploads per link are rate-limited
    const lim = limitHit(`upload:${tk.slice(0, 64)}`, 12, 60 * 60000);
    if (!lim.ok) return { ok: false, error: L(`נשלחו הרבה מסמכים דרך הקישור הזה. נסו שוב בעוד ${lim.retryMinutes} דקות`, `Many documents were sent through this link. Try again in ${lim.retryMinutes} minutes`) };
    const u = await resolveUpload(tk);
    if (!u || !u.open) return { ok: false, error: L("הקישור אינו תקף עוד", "This link is no longer valid") };
    const { dr } = u;
    const fe: Record<string, string> = {};
    const paymentId = str(fd, "paymentId");
    const pay = paymentId ? u.pays.find((p) => p.id === paymentId) : null;
    if (paymentId && !pay) fe.paymentId = L("תשלום לא מוכר", "Unknown payment");
    if (!paymentId && u.pays.length && dr.type !== "tax_invoice") fe.paymentId = L("יש לבחור תשלום", "Choose a payment");
    const docNo = str(fd, "docNo");
    if (!docNo) fe.docNo = L("שדה חובה", "Required");
    const docDate = dateOrNull(fd, "docDate");
    if (!docDate) fe.docDate = L("תאריך לא תקין", "Invalid date");
    else if (docDate.getTime() > Date.now() + 86400000) fe.docDate = L("תאריך עתידי", "Date is in the future");
    const amount = numv(fd, "amount");
    if (!(amount > 0)) fe.amount = L("סכום חיובי נדרש", "Positive amount required");
    const file = fileFrom(fd, "file");
    if (!file) fe.file = L("יש לצרף קובץ", "Attach a file");
    else if (file.size > 10 * 1024 * 1024) fe.file = L("הקובץ גדול מ־10MB", "File is larger than 10MB");
    else if (!OK_TYPES.includes(file.type)) fe.file = L("רק PDF, JPG או PNG", "PDF, JPG or PNG only");
    // the billing month comes from the payment (or from the request itself), never from the visitor
    const period = pay?.request.billingMonth ?? dr.period ?? new Date().toISOString().slice(0, 7);
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };

    const saved = await saveUpload(file!, "receipts", DOCS_ONLY);
    const actor = `${dr.supplier.contactName ?? dr.supplier.name} (${L("ספק", "supplier")})`;
    let docId: string | null;
    if (pay) {
      const res = await recordReceipt({ paymentId: pay.id, docNo, docDate, amount, file: saved, type: dr.type === "tax_invoice" ? "tax_invoice" : "tax_invoice_receipt", uploadedBy: actor });
      docId = res.docId;
    } else {
      const d = await db.document.create({ data: { organizationId: dr.organizationId, code: await nextNumber(dr.organizationId, "DOC"), supplierId: dr.supplierId, type: dr.type, name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, uploadedBy: actor } });
      docId = d.id;
    }
    // this link's own request is fulfilled when it is for this payment / period (or has no payment yet)
    if (dr.status === "pending" && (!dr.paymentId || dr.paymentId === pay?.id || dr.period === period)) {
      await db.documentRequest.update({ where: { id: dr.id }, data: { status: "fulfilled", documentId: docId, paymentId: dr.paymentId ?? pay?.id ?? null } });
    }
    await audit(null, { orgId: dr.organizationId, actorName: actor, action: "receipt.received", entityType: pay ? "Payment" : "Supplier", entityId: pay?.id ?? dr.supplierId, entityLabel: pay?.number ?? dr.supplier.number, after: { docNo, period, amount, source: "upload-link" }, source: "portal" });
    if (dr.createdById) await notify([dr.createdById], { kind: "doc", title: `${dr.supplier.name} העלה/תה חשבונית מס / קבלה ${docNo}`, titleEn: `${dr.supplier.name} uploaded tax invoice / receipt ${docNo}`, body: pay ? `${pay.number} · ${period}` : period, link: "/receipts" });
    return { ok: true, data: { docNo, payment: pay?.number ?? "", period } };
  });
}
