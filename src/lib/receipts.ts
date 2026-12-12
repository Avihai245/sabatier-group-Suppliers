// Receipts after payment: reminder cadence + recording a received tax invoice / receipt.
import "server-only";
import { db } from "./db";
import { token } from "./auth";
import { nextNumber } from "./numbering";
import { sendMail, appUrl, btn, esc } from "./mail";
import { openException } from "./engine/requests";

/** Cadence after payment: reminder on day 3, again on day 7 and day 14, then escalation (exception). */
export const RECEIPT_RULES = [
  { day: 3, he: "תזכורת 3 ימים אחרי התשלום", en: "Reminder 3 days after payment" },
  { day: 7, he: "תזכורת נוספת ביום ה־7", en: "Second reminder on day 7" },
  { day: 14, he: "תזכורת שלישית ביום ה־14", en: "Third reminder on day 14" },
  { day: 0, he: "אחרי 3 תזכורות — הסלמה למרכז החריגות", en: "After 3 reminders — escalate to the exception center" },
];
export const ESCALATE_AT = 3;

/** Pending document request for a payment (re-uses a supplier/period request without a payment, else creates one). */
export async function receiptRequestFor(paymentId: string) {
  const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { request: true } });
  let dr = await db.documentRequest.findFirst({ where: { paymentId: p.id, status: "pending" } });
  if (!dr) dr = await db.documentRequest.findFirst({ where: { organizationId: p.organizationId, supplierId: p.request.supplierId, status: "pending", paymentId: null, type: { in: ["tax_invoice_receipt", "receipt"] }, period: p.request.billingMonth } });
  if (dr && !dr.paymentId) dr = await db.documentRequest.update({ where: { id: dr.id }, data: { paymentId: p.id } });
  if (!dr) dr = await db.documentRequest.create({ data: { organizationId: p.organizationId, supplierId: p.request.supplierId, type: "tax_invoice_receipt", period: p.request.billingMonth, paymentId: p.id, token: token(18), note: `${p.request.number} · ${p.number}` } });
  return dr;
}

/** Email the supplier a direct upload link; advance the reminder counter and next date; escalate on the 3rd. */
export async function sendReceiptReminder(paymentId: string) {
  const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { request: { include: { supplier: true } } } });
  if (p.receiptStatus !== "missing") return { sent: false, escalated: false };
  const dr = await receiptRequestFor(p.id);
  const s = p.request.supplier;
  const n = p.receiptReminders + 1;
  if (s.email) {
    await sendMail(p.organizationId, s.email, `תזכורת ${n}: חשבונית מס / קבלה עבור ${p.number}`,
      `<p>שלום ${esc(s.contactName ?? s.name)},</p><p>טרם התקבלה חשבונית מס / קבלה עבור התשלום ${p.number} (${p.amount.toLocaleString("en-US")} ${p.currency}, ${p.paidAt ? p.paidAt.toLocaleDateString("en-GB") : ""}, חודש ${esc(p.request.billingMonth)}).</p><p>מספר ספק: <b>${s.number}</b></p>${btn(appUrl(`/upload/${dr.token}`), "העלאת המסמך · Upload")}`, "receipt-reminder");
  }
  const gaps = [4, 7];
  const escalated = n >= ESCALATE_AT;
  await db.payment.update({ where: { id: p.id }, data: { receiptReminders: n, receiptNextAt: escalated ? null : new Date(Date.now() + (gaps[n - 1] ?? 7) * 86400000) } });
  await db.documentRequest.update({ where: { id: dr.id }, data: { reminders: { increment: 1 }, lastReminderAt: new Date() } });
  if (escalated) await openException({ orgId: p.organizationId, type: "missing_doc", severity: "low", title: `קבלה חסרה אחרי ${n} תזכורות · ${s.name}`, titleEn: `Receipt missing after ${n} reminders · ${s.name}`, detail: `תשלום ${p.number} (${p.request.number}) · חשבונית מס / קבלה לא התקבלה`, detailEn: `Payment ${p.number} (${p.request.number}) · tax invoice / receipt not received`, supplierId: s.id, requestId: p.requestId, amount: p.amount, currency: p.currency });
  return { sent: !!s.email, escalated };
}

/** Record a received tax invoice / receipt (from the supplier upload page or internally). */
export async function recordReceipt(i: { paymentId: string; docNo: string; docDate: Date | null; amount: number | null; file?: { path: string; sha256: string; size: number; mime: string; name: string } | null; type?: string; uploadedBy: string }) {
  const p = await db.payment.findUniqueOrThrow({ where: { id: i.paymentId }, include: { request: true } });
  let docId: string | null = null;
  if (i.file) {
    const d = await db.document.create({ data: { organizationId: p.organizationId, code: await nextNumber(p.organizationId, "DOC"), supplierId: p.request.supplierId, paymentRequestId: p.requestId, paymentId: p.id, type: i.type ?? "tax_invoice_receipt", name: i.file.name, filePath: i.file.path, mime: i.file.mime, size: i.file.size, sha256: i.file.sha256, uploadedBy: i.uploadedBy } });
    docId = d.id;
  }
  await db.payment.update({ where: { id: p.id }, data: { receiptStatus: "received", receiptDocNo: i.docNo, receiptDate: i.docDate, receiptAmount: i.amount, receiptDocId: docId ?? p.receiptDocId, receiptNextAt: null } });
  await db.documentRequest.updateMany({ where: { paymentId: p.id, status: "pending" }, data: { status: "fulfilled", documentId: docId } });
  // The receipt should cover the payment: anything from the amount transferred up to its gross share (withholding
  // included) is fine; outside that range finance gets an exception to check, the receipt itself is still recorded.
  if (i.amount != null && i.amount > 0) {
    const r = p.request;
    const gross = r.netAmount > 0 && r.total > 0 ? (p.amount * r.total) / r.netAmount : p.amount;
    if (i.amount < p.amount - 1 || i.amount > Math.max(p.amount, gross) + 1) {
      await openException({ orgId: p.organizationId, type: "amount_gap", severity: "low",
        title: `סכום הקבלה אינו תואם לתשלום · ${p.number}`, titleEn: `Receipt amount does not match the payment · ${p.number}`,
        detail: `קבלה ${i.docNo}: ${i.amount.toLocaleString("en-US")} · שולם ${p.amount.toLocaleString("en-US")} ${p.currency}`, detailEn: `Receipt ${i.docNo}: ${i.amount.toLocaleString("en-US")} · paid ${p.amount.toLocaleString("en-US")} ${p.currency}`,
        supplierId: r.supplierId, requestId: r.id, amount: i.amount, currency: p.currency });
    }
  }
  return { payment: p, docId };
}
