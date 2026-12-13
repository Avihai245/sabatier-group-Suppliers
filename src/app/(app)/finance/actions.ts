"use server";
import { db } from "@/lib/db";
import { requireAction, can, type Ctx } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { run, str, numv, bool, dateOrNull, type ActionResult, userError } from "@/lib/action";
import { audit } from "@/lib/audit";
import { plural } from "@/lib/plural";
import { nextNumber } from "@/lib/numbering";
import { fileFrom } from "@/lib/files";
import { paymentBlockers } from "@/lib/engine/validation";
import { bi, markPaidCore, failPayment, remainingOf, assertMove, sourceAccounts } from "@/lib/payops";

async function act(fn: (L: (he: string, en: string) => string, locale: "he" | "en") => Promise<ActionResult | void>): Promise<ActionResult> {
  const { L, locale } = await getI18n();
  const r = await run(() => fn(L, locale));
  if (!r.ok && r.error) r.error = bi(r.error, locale);
  return r;
}

async function payer(L: (he: string, en: string) => string): Promise<Ctx> {
  const ctx = await requireAction(null, "finance");
  if (!can(ctx, "pay") && ctx.realRole !== "admin") throw new Error(L("אין הרשאת ביצוע תשלום", "Missing pay permission"));
  return ctx;
}

/** Mark one or more requests paid. One id → amount may be partial. Many ids → each paid in full. */
export async function markPaidAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L, locale) => {
    const ctx = await payer(L);
    const ids = str(fd, "ids").split(",").filter(Boolean);
    const date = dateOrNull(fd, "date") ?? new Date();
    const reference = str(fd, "reference");
    const fe: Record<string, string> = {};
    if (!reference) fe.reference = L("נדרשת אסמכתת בנק", "Bank reference is required");
    if (date.getTime() > Date.now() + 86400000) fe.date = L("תאריך עתידי אינו אפשרי", "Date cannot be in the future");
    const amount = numv(fd, "amount");
    if (ids.length === 1 && !(amount > 0)) fe.amount = L("סכום חיובי נדרש", "Positive amount required");
    const proof = fileFrom(fd, "proof");
    if (proof && proof.size > 10 * 1024 * 1024) fe.proof = L("הקובץ גדול מ־10MB", "File is larger than 10MB");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    const notifySupplier = bool(fd, "notify");
    const done: string[] = [], failed: string[] = [];
    let partial = "";
    for (const id of ids) {
      try {
        const r = await db.paymentRequest.findFirst({ where: { id, organizationId: ctx.org.id } });
        if (!r) continue;
        const amt = ids.length === 1 ? amount : remainingOf(r);
        const plannedId = (await db.payment.findFirst({ where: { requestId: id, status: "planned" } }))?.id ?? null;
        const res = await markPaidCore(ctx, id, { date, amount: amt, reference: ids.length > 1 ? `${reference}-${done.length + 1}` : reference, proof, notifySupplier, paymentId: plannedId });
        done.push(r.number);
        if (!res.full) partial = L(` · תשלום חלקי, יתרה ${res.remaining.toLocaleString("en-US")} ${r.currency}`, ` · partial payment, ${res.remaining.toLocaleString("en-US")} ${r.currency} remaining`);
      } catch (e) {
        const r = await db.paymentRequest.findUnique({ where: { id }, select: { number: true } });
        failed.push(`${r?.number ?? id}: ${bi(userError(e), locale)}`);
      }
    }
    if (!done.length) return { ok: false, error: failed.join(" · ") };
    return { ok: true, message: L(...plural(done.length, "תשלום אחד סומן כשולם", "{n} תשלומים סומנו כשולמו", "1 payment marked paid", "{n} payments marked paid")) + partial + (failed.length ? ` · ${L(...plural(failed.length, "אחד לא סומן", "{n} לא סומנו", "1 not marked", "{n} not marked"))}: ${failed.join(" · ")}` : "") };
  });
}

export async function markFailedAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await payer(L);
    const reason = str(fd, "reason");
    if (!reason) return { ok: false, error: L("נימוק נדרש", "A reason is required"), fieldErrors: { reason: L("נימוק נדרש", "A reason is required") } };
    await failPayment(ctx, str(fd, "id"), reason);
    return { ok: true, message: L("התשלום סומן כנכשל · נפתחה חריגה", "Payment marked failed · exception opened") };
  });
}

/** Create a draft batch from selected ready-to-pay requests. Blocked items are refused with the reason. */
export async function createBatchAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L, locale) => {
    const ctx = await requireAction("batch", "finance");
    const ids = str(fd, "ids").split(",").filter(Boolean);
    if (!ids.length) return { ok: false, error: L("לא נבחרו דרישות", "No requests selected") };
    const reqs = await db.paymentRequest.findMany({ where: { id: { in: ids }, organizationId: ctx.org.id }, include: { supplier: true } });
    const ok: typeof reqs = [], skipped: string[] = [];
    for (const r of reqs) {
      if (r.status !== "approved") { skipped.push(`${r.number} (${L("לא מאושרת לתשלום", "not approved")})`); continue; }
      if (r.kind === "credit") { skipped.push(`${r.number} (${L("זיכוי", "credit note")})`); continue; }
      if (remainingOf(r) <= 0) { skipped.push(`${r.number} (${L("אין יתרה לתשלום", "nothing left to pay")})`); continue; }
      const bl = await paymentBlockers(r.id);
      if (bl.length) { skipped.push(`${r.number} (${bl.map((b) => (locale === "en" ? b.en : b.he)).join(", ")})`); continue; }
      ok.push(r);
    }
    if (!ok.length) return { ok: false, error: L(`אין דרישות שניתן לשייך: ${skipped.join(" · ")}`, `Nothing can be batched: ${skipped.join(" · ")}`) };
    const accounts = sourceAccounts(ctx);
    const exec = dateOrNull(fd, "executeDate") ?? new Date(Date.now() + 86400000);
    const number = await nextNumber(ctx.org.id, "BAT");
    const name = str(fd, "name") || `${L("תשלומי ספקים", "Supplier payments")} · ${exec.toLocaleDateString("en-GB")}`;
    const batch = await db.paymentBatch.create({ data: { organizationId: ctx.org.id, number, name, executeDate: exec, sourceAccount: accounts.find((a) => a.currency === "ILS")?.id ?? accounts[0]?.id ?? null, status: "draft", createdById: ctx.user.id } });
    // Each request joins the batch in one short transaction, and only from the state checked above (still approved, in
    // no batch, no planned transfer, same amounts and credit). Of two batches created at once, or a batch and a credit
    // applied at the same moment, exactly one gets the request; the other skips it.
    const added: typeof ok = [];
    for (const r of ok) {
      assertMove(r.status, "scheduled");
      let joined = false;
      try {
      const trn = await nextNumber(ctx.org.id, "TRN");
      joined = await db.$transaction(async (tx) => {
        const claim = await tx.paymentRequest.updateMany({
          where: { id: r.id, status: "approved", batchId: null, paidAmount: r.paidAmount, netAmount: r.netAmount, creditApplied: r.creditApplied, payments: { none: { status: "planned" } } },
          data: { status: "scheduled", batchId: batch.id },
        });
        if (claim.count !== 1) return false;
        await tx.payment.create({ data: { organizationId: ctx.org.id, number: trn, requestId: r.id, batchId: batch.id, status: "planned", amount: remainingOf(r), currency: r.currency, rate: r.currency === "USD" ? ctx.org.usdRate : null, sourceAccount: (accounts.find((a) => a.currency === r.currency) ?? accounts[0])?.id ?? null } });
        return true;
      });
      } catch (e) {
        // an infrastructure failure on one request does not lose the batch: the others are still reported honestly
        skipped.push(`${r.number} (${userError(e)})`);
        continue;
      }
      if (joined) added.push(r); else skipped.push(`${r.number} (${L("השתנתה בינתיים", "changed meanwhile")})`);
    }
    if (!added.length) {
      await db.paymentBatch.delete({ where: { id: batch.id } }).catch(() => {});
      return { ok: false, error: L(`אין דרישות שניתן לשייך: ${skipped.join(" · ")}`, `Nothing can be batched: ${skipped.join(" · ")}`) };
    }
    ok.length = 0; ok.push(...added);
    await audit(ctx, { action: "batch.created", entityType: "PaymentBatch", entityId: batch.id, entityLabel: number, after: { name, requests: ok.map((r) => r.number), skipped } });
    return { ok: true, message: L(`אצווה ${number} נוצרה עם ${ok.length === 1 ? "תשלום אחד" : `${ok.length} תשלומים`}`, `${number} created with ${ok.length} payments`) + (skipped.length ? L(` · דולגו: ${skipped.join(", ")}`, ` · skipped: ${skipped.join(", ")}`) : ""), redirect: `/finance/batches/${batch.id}` };
  });
}
