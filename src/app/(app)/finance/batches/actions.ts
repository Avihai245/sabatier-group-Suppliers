"use server";
import { db } from "@/lib/db";
import { requireAction, can } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { run, str, bool, dateOrNull, type ActionResult, userError } from "@/lib/action";
import { audit } from "@/lib/audit";
import { plural } from "@/lib/plural";
import { fileFrom } from "@/lib/files";
import { bi, markPaidCore, removeFromBatch, sourceAccounts } from "@/lib/payops";

async function act(fn: (L: (he: string, en: string) => string, locale: "he" | "en") => Promise<ActionResult | void>): Promise<ActionResult> {
  const { L, locale } = await getI18n();
  const r = await run(() => fn(L, locale));
  if (!r.ok && r.error) r.error = bi(r.error, locale);
  return r;
}

async function loadBatch(orgId: string, id: string) {
  const b = await db.paymentBatch.findFirst({ where: { id, organizationId: orgId } });
  if (!b) throw new Error("האצווה לא נמצאה · Batch not found");
  return b;
}

export async function updateBatchAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction("batch", "finance");
    const b = await loadBatch(ctx.org.id, str(fd, "id"));
    if (b.status !== "draft") throw new Error(L("ניתן לערוך רק אצווה בטיוטה", "Only a draft batch can be edited"));
    const name = str(fd, "name");
    const exec = dateOrNull(fd, "executeDate");
    const source = str(fd, "sourceAccount");
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שדה חובה", "Required");
    if (!exec) fe.executeDate = L("תאריך לא תקין", "Invalid date");
    if (source && !sourceAccounts(ctx).some((a) => a.id === source)) fe.sourceAccount = L("חשבון לא מוכר", "Unknown account");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    await db.paymentBatch.update({ where: { id: b.id }, data: { name, executeDate: exec!, sourceAccount: source || null } });
    await audit(ctx, { action: "batch.updated", entityType: "PaymentBatch", entityId: b.id, entityLabel: b.number, before: { name: b.name, executeDate: b.executeDate, sourceAccount: b.sourceAccount }, after: { name, executeDate: exec, sourceAccount: source } });
    return { ok: true, message: L("הגדרות האצווה נשמרו", "Batch settings saved") };
  });
}

export async function removeFromBatchAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction("batch", "finance");
    const b = await loadBatch(ctx.org.id, str(fd, "id"));
    if (!["draft", "exported"].includes(b.status)) throw new Error(L("לא ניתן לשנות אצווה ששולמה או בוטלה", "A paid or cancelled batch cannot be changed"));
    const r = await db.paymentRequest.findFirst({ where: { id: str(fd, "requestId"), organizationId: ctx.org.id, batchId: b.id } });
    if (!r) throw new Error(L("הדרישה אינה באצווה", "Request is not in this batch"));
    if (!(await removeFromBatch(r.id))) throw new Error(L("הדרישה השתנתה בינתיים (ייתכן ששולמה) — רעננו ונסו שוב", "The request changed meanwhile (it may have been paid) — refresh and try again"));
    if (b.status === "exported") await db.paymentBatch.update({ where: { id: b.id }, data: { status: "draft", exportedAt: null } });
    await audit(ctx, { action: "batch.removed", entityType: "PaymentBatch", entityId: b.id, entityLabel: b.number, after: { request: r.number } });
    return { ok: true, message: L(`${r.number} הוצאה מהאצווה וחזרה ל״מוכן לתשלום״`, `${r.number} removed from the batch, back to "Ready to pay"`) + (b.status === "exported" ? L(" · יש לייצא קובץ בנק מחדש", " · re-export the bank file") : "") };
  });
}

export async function cancelBatchAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction("batch", "finance");
    const b = await loadBatch(ctx.org.id, str(fd, "id"));
    if (!["draft", "exported"].includes(b.status)) throw new Error(L("לא ניתן לבטל אצווה זו", "This batch cannot be cancelled"));
    const reqs = await db.paymentRequest.findMany({ where: { batchId: b.id, organizationId: ctx.org.id } });
    const stuck: string[] = [];
    for (const r of reqs) if (r.status === "scheduled" && !(await removeFromBatch(r.id))) stuck.push(r.number);
    // a transfer recorded as paid at the same moment stays in the batch, which then can't be cancelled
    if (stuck.length) throw new Error(L(`לא ניתן לבטל: ${stuck.join(", ")} שולמו בינתיים. שאר הדרישות הוצאו מהאצווה.`, `Cannot cancel: ${stuck.join(", ")} were paid meanwhile. The other requests were taken out of the batch.`));
    const cancelled = await db.paymentBatch.updateMany({ where: { id: b.id, status: { in: ["draft", "exported"] } }, data: { status: "cancelled" } });
    if (cancelled.count !== 1) throw new Error(L("האצווה השתנתה בינתיים — רעננו", "The batch changed meanwhile — refresh"));
    await audit(ctx, { action: "batch.cancelled", entityType: "PaymentBatch", entityId: b.id, entityLabel: b.number, after: { released: reqs.map((r) => r.number) } });
    return { ok: true, message: L(`אצווה ${b.number} בוטלה · ${reqs.length === 1 ? "דרישה אחת חזרה" : `${reqs.length} דרישות חזרו`} לתור`, `${b.number} cancelled · ${reqs.length === 1 ? "1 request" : `${reqs.length} requests`} back in the queue`), redirect: "/finance/batches" };
  });
}

/** Mark every planned transfer in the batch paid — same server rules as a single payment, per request. */
export async function markBatchPaidAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L, locale) => {
    const ctx = await requireAction(null, "finance");
    if (!can(ctx, "pay") && ctx.realRole !== "admin") throw new Error(L("אין הרשאת ביצוע תשלום", "Missing pay permission"));
    const b = await loadBatch(ctx.org.id, str(fd, "id"));
    if (!["draft", "exported"].includes(b.status)) throw new Error(L("האצווה כבר שולמה או בוטלה", "Batch already paid or cancelled"));
    const date = dateOrNull(fd, "date") ?? new Date();
    const reference = str(fd, "reference");
    if (!reference) return { ok: false, error: L("נדרשת אסמכתת בנק", "Bank reference is required"), fieldErrors: { reference: L("נדרשת אסמכתת בנק", "Bank reference is required") } };
    const proof = fileFrom(fd, "proof");
    const planned = await db.payment.findMany({ where: { batchId: b.id, status: "planned" }, include: { request: true }, orderBy: { createdAt: "asc" } });
    if (!planned.length) return { ok: false, error: L("אין תשלומים מתוכננים באצווה", "No planned payments in this batch") };
    const done: string[] = [], failed: string[] = [];
    let i = 0;
    for (const p of planned) {
      i++;
      try {
        await markPaidCore(ctx, p.requestId, { date, amount: p.amount, reference: `${reference}/${i}`, proof, notifySupplier: bool(fd, "notify"), paymentId: p.id, sourceAccount: b.sourceAccount });
        done.push(p.request.number);
      } catch (e) {
        failed.push(`${p.request.number}: ${bi(userError(e), locale)}`);
      }
    }
    const left = await db.payment.count({ where: { batchId: b.id, status: "planned" } });
    if (done.length && left === 0) await db.paymentBatch.update({ where: { id: b.id }, data: { status: "paid", paidAt: date } });
    if (done.length) await audit(ctx, { action: "batch.paid", entityType: "PaymentBatch", entityId: b.id, entityLabel: b.number, after: { paid: done, failed, reference } });
    if (!done.length) return { ok: false, error: failed.join(" · ") };
    return { ok: true, message: L(...plural(done.length, "תשלום אחד סומן כשולם", "{n} תשלומים סומנו כשולמו", "1 payment marked paid", "{n} payments marked paid")) + (failed.length ? ` · ${L(...plural(failed.length, "אחד נכשל", "{n} נכשלו", "1 failed", "{n} failed"))}: ${failed.join(" · ")}` : L(" · הספקים עודכנו", " · suppliers notified")) };
  });
}
