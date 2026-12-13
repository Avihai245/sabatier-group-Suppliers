"use server";
import { db } from "@/lib/db";
import { requireAction } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { run, str, numv, dateOrNull, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { plural } from "@/lib/plural";
import { saveUpload, fileFrom } from "@/lib/files";
import { bi } from "@/lib/payops";
import { sendReceiptReminder, recordReceipt } from "@/lib/receipts";

async function act(fn: (L: (he: string, en: string) => string) => Promise<ActionResult | void>): Promise<ActionResult> {
  const { L, locale } = await getI18n();
  const r = await run(() => fn(L));
  if (!r.ok && r.error) r.error = bi(r.error, locale);
  return r;
}

export async function remindReceiptAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "receipts");
    const p = await db.payment.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id }, include: { request: { include: { supplier: true } } } });
    if (!p) throw new Error("not found");
    if (p.receiptStatus !== "missing") return { ok: false, error: L("המסמך כבר התקבל", "The document was already received") };
    const res = await sendReceiptReminder(p.id);
    await audit(ctx, { action: "receipt.reminder", entityType: "Payment", entityId: p.id, entityLabel: p.number, after: { reminders: p.receiptReminders + 1, escalated: res.escalated } });
    if (!res.sent) return { ok: false, error: L("לספק אין כתובת אימייל — התזכורת נרשמה בלבד", "Supplier has no email — the reminder was only recorded") };
    return { ok: true, message: L(`תזכורת נשלחה ל${p.request.supplier.name}`, `Reminder sent to ${p.request.supplier.name}`) + (res.escalated ? L(" · הוסלם למרכז החריגות", " · escalated to the exception center") : "") };
  });
}

export async function reminderRoundAction(_?: ActionResult, __?: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "receipts");
    const due = await db.payment.findMany({ where: { organizationId: ctx.org.id, status: "paid", receiptStatus: "missing", receiptReminders: { lt: 3 }, OR: [{ receiptNextAt: null }, { receiptNextAt: { lte: new Date() } }] } });
    let sent = 0, esc = 0;
    for (const p of due) { const r = await sendReceiptReminder(p.id); if (r.sent) sent++; if (r.escalated) esc++; }
    await audit(ctx, { action: "receipt.round", entityType: "Payment", after: { due: due.length, sent, escalated: esc } });
    if (!due.length) return { ok: true, message: L("אין תזכורות שהגיע מועדן", "No reminders are due") };
    return { ok: true, message: L(...plural(sent, "סבב תזכורות הורץ · ספק אחד קיבל מייל עם קישור אישי להעלאה", "סבב תזכורות הורץ · {n} ספקים קיבלו מייל עם קישור אישי להעלאה", "Reminder round done · 1 supplier emailed a personal upload link", "Reminder round done · {n} suppliers emailed a personal upload link")) + (esc ? ` · ${L(...plural(esc, "אחד הוסלם", "{n} הוסלמו", "1 escalated", "{n} escalated"))}` : "") };
  });
}

/** Internal upload / manual "received" of the tax invoice / receipt for a payment. */
export async function markReceivedAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "receipts");
    const p = await db.payment.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!p) throw new Error("not found");
    const docNo = str(fd, "docNo");
    const amount = numv(fd, "amount");
    const fe: Record<string, string> = {};
    if (!docNo) fe.docNo = L("מספר מסמך נדרש", "Document number required");
    const file = fileFrom(fd, "file");
    if (file && file.size > 10 * 1024 * 1024) fe.file = L("הקובץ גדול מ־10MB", "File is larger than 10MB");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    const saved = file ? await saveUpload(file, "receipts") : null;
    await recordReceipt({ paymentId: p.id, docNo, docDate: dateOrNull(fd, "docDate"), amount: isNaN(amount) ? null : amount, file: saved, uploadedBy: ctx.user.name });
    await audit(ctx, { action: "receipt.received", entityType: "Payment", entityId: p.id, entityLabel: p.number, after: { docNo, file: !!saved, source: "internal" } });
    return { ok: true, message: L(`המסמך ${docNo} נרשם עבור ${p.number}`, `Document ${docNo} recorded for ${p.number}`) };
  });
}
