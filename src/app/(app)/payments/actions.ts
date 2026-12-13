"use server";
import { db } from "@/lib/db";
import { requireAction, token, can } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { run, str, numv, bool, dateOrNull, type ActionResult, userError } from "@/lib/action";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { sendMail, appUrl, btn, esc } from "@/lib/mail";
import { fileFrom } from "@/lib/files";
import { emitWebhook } from "@/lib/webhooks";
import { decide, currentStep, tellSupplier, releaseBudget, returnTarget, type Decision } from "@/lib/engine/approval";
import { submitPaymentRequest, resubmitRequest } from "@/lib/engine/requests";
import type { Flag } from "@/lib/engine/validation";
import { bi, assertMove, removeFromBatch, remainingOf } from "@/lib/payops";
import { closeSettledExceptions } from "@/lib/engine/exceptions";
import { plural } from "@/lib/plural";

/** run() + engine messages shown in the UI language. */
async function act(fn: (L: (he: string, en: string) => string, locale: "he" | "en") => Promise<ActionResult | void>): Promise<ActionResult> {
  const { L, locale } = await getI18n();
  const r = await run(() => fn(L, locale));
  if (!r.ok && r.error) r.error = bi(r.error, locale);
  return r;
}

async function loadReq(orgId: string, id: string) {
  const r = await db.paymentRequest.findFirst({ where: { id, organizationId: orgId }, include: { supplier: true } });
  if (!r) throw new Error("הדרישה לא נמצאה · Request not found");
  return r;
}

/** Approve / request changes / reject the current step. Admin override approve requires a note. */
export async function decideAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null);
    const id = str(fd, "id");
    const decision = str(fd, "decision") as Decision;
    const comment = str(fd, "comment");
    const override = bool(fd, "override");
    if (!["approved", "rejected", "changes"].includes(decision)) throw new Error("bad decision");
    if ((decision !== "approved" || override) && !comment) return { ok: false, error: L("נימוק נדרש", "A reason is required"), fieldErrors: { comment: L("נימוק נדרש", "A reason is required") } };
    const r = await loadReq(ctx.org.id, id);
    if (override && ctx.realRole !== "admin") throw new Error(L("אישור חריג מותר למנהל המערכת בלבד", "Override approval is admin-only"));
    const res = await decide(ctx, r.id, decision, comment, { override });
    if (res === "approved") await emitWebhook(ctx.org.id, "payment_request.approved", { requestId: r.id, number: r.number, total: r.total, currency: r.currency, supplier: r.supplier.number, override });
    const next = res === "next" ? await currentStep(r.id) : null;
    const fixer = res === "changes" ? await returnTarget(r) : null;
    const msg = {
      approved: L(`${r.number} אושרה לתשלום · עברה לצוות הכספים`, `${r.number} approved for payment · moved to finance`),
      next: L(`${r.number} אושרה · הועברה ל${next?.approverName ?? "השלב הבא"}`, `${r.number} approved · forwarded to ${next?.approverName ?? "the next step"}`),
      rejected: L(`${r.number} נדחתה · הספק עודכן`, `${r.number} rejected · supplier notified`),
      changes: fixer ? L(`${r.number} הוחזרה לתיקון אל ${fixer.name}, שהזין/ה אותה`, `${r.number} returned for changes to ${fixer.name}, who entered it`) : L(`${r.number} הוחזרה לתיקון · הספק עודכן`, `${r.number} returned for changes · supplier notified`),
    }[res];
    return { ok: true, message: msg };
  });
}

/** Bulk approve: only items whose current step the user may decide; others are skipped with a reason. */
export async function bulkApproveAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L, locale) => {
    const ctx = await requireAction("approve");
    const ids = str(fd, "ids").split(",").filter(Boolean);
    if (!ids.length) return { ok: false, error: L("לא נבחרו דרישות", "No requests selected") };
    const done: string[] = [], skipped: string[] = [];
    for (const id of ids) {
      const r = await db.paymentRequest.findFirst({ where: { id, organizationId: ctx.org.id }, include: { supplier: true } });
      if (!r) continue;
      const step = await currentStep(r.id);
      const mine = step && (ctx.role === "admin" || step.approverId === ctx.user.id || (!step.approverId && step.approverRole === ctx.role));
      if (!step || !["manager", "finance"].includes(r.status)) { skipped.push(`${r.number} (${L("אין שלב פתוח", "no open step")})`); continue; }
      if (!mine) { skipped.push(`${r.number} (${L("לא בסמכותך", "not yours")})`); continue; }
      try {
        const res = await decide(ctx, r.id, "approved", "");
        if (res === "approved") await emitWebhook(ctx.org.id, "payment_request.approved", { requestId: r.id, number: r.number, total: r.total, currency: r.currency, supplier: r.supplier.number });
        done.push(r.number);
      } catch (e) {
        skipped.push(`${r.number} (${bi(userError(e), locale)})`);
      }
    }
    if (!done.length) return { ok: false, error: L(`לא אושרה אף דרישה. דולגו: ${skipped.join(", ")}`, `Nothing approved. Skipped: ${skipped.join(", ")}`) };
    return { ok: true, message: (done.length === 1 ? L(`דרישה אחת אושרה (${done[0]})`, `1 request approved (${done[0]})`) : L(`${done.length} דרישות אושרו`, `${done.length} requests approved`)) + (skipped.length ? ` · ${L(...plural(skipped.length, "אחת דולגה", "{n} דולגו", "1 skipped", "{n} skipped"))}: ${skipped.join(", ")}` : ""), data: { done, skipped } };
  });
}

/** Thread message — supplier channel emails the supplier and shows in the portal; internal stays internal. */
export async function messageAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null);
    // read-only roles (viewer) see the thread but do not write to the supplier or the team
    if (!(["payments", "approvals", "finance"] as const).some((x) => ctx.screens[x] === "full")) throw new Error(L("אין הרשאה לשלוח הודעות", "You can't send messages"));
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    const channel = str(fd, "channel") === "supplier" ? "supplier" : "internal";
    const text = str(fd, "text");
    if (!text) return { ok: false, error: L("ההודעה ריקה", "Message is empty"), fieldErrors: { text: L("ההודעה ריקה", "Message is empty") } };
    await db.message.create({ data: { organizationId: ctx.org.id, entityType: "request", entityId: r.id, channel, authorName: ctx.user.name, authorUserId: ctx.user.id, text } });
    if (channel === "supplier" && r.supplier.email)
      await sendMail(ctx.org.id, r.supplier.email, `הודעה בנוגע לדרישה ${r.number}`, `<p>${text.replace(/</g, "&lt;")}</p><p>— ${ctx.user.name}, ${ctx.org.name}</p>${btn(appUrl("/portal"), "מענה בפורטל הספקים · Reply in portal")}`, "supplier-message");
    if (channel === "internal") {
      const steps = await db.approvalStep.findMany({ where: { requestId: r.id } });
      const ids = [...new Set(steps.flatMap((s) => [s.approverId, s.decidedById]))].filter((x) => x && x !== ctx.user.id);
      await notify(ids, { kind: "approval", title: `${ctx.user.name} · ${r.number}`, titleEn: `${ctx.user.name} · ${r.number}`, body: text.slice(0, 200), link: `/payments/${r.id}` });
    }
    await audit(ctx, { action: "request.message", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, after: { channel } });
    return { ok: true, message: channel === "supplier" ? L("ההודעה נשלחה לספק", "Message sent to the supplier") : L("ההערה נשמרה", "Note saved") };
  });
}

/** Nudge the approver of the current step (in-app + email, with the one-time approve link). */
export async function remindAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null);
    if (!(["payments", "approvals", "finance"] as const).some((x) => ctx.screens[x] === "full")) throw new Error(L("אין הרשאה", "Permission denied"));
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    const step = await currentStep(r.id);
    if (!step?.approverId) return { ok: false, error: L("אין מאשר משויך לשלב הנוכחי", "No approver assigned to the current step") };
    await notify([step.approverId], { kind: "approval", title: `תזכורת: ${r.number} ממתינה לאישורך`, titleEn: `Reminder: ${r.number} awaits your approval`, body: `${r.supplier.name} · ${r.currency === "USD" ? "$" : "₪"}${r.total.toLocaleString("en-US")} · ${ctx.user.name}`, link: `/payments/${r.id}` });
    const u = await db.user.findUnique({ where: { id: step.approverId } });
    if (u && step.emailToken) await sendMail(ctx.org.id, u.email, `תזכורת · ${r.number}`, `<p>${esc(r.supplier.name)} · ${esc(r.invoiceNumber)} · ${r.currency === "USD" ? "$" : "₪"}${r.total.toLocaleString("en-US")}</p>${btn(appUrl(`/approve/${step.emailToken}`), "צפייה ואישור · Review & approve")}`, "approval-reminder");
    await audit(ctx, { action: "request.reminder", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, after: { to: step.approverName } });
    return { ok: true, message: L(`תזכורת נשלחה ל${step.approverName}`, `Reminder sent to ${step.approverName}`) };
  });
}

export async function cancelAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "payments");
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    const reason = str(fd, "reason");
    if (!reason) return { ok: false, error: L("נימוק נדרש", "A reason is required"), fieldErrors: { reason: L("נימוק נדרש", "A reason is required") } };
    assertMove(r.status, "cancelled");
    if (r.batchId && !(await removeFromBatch(r.id))) throw new Error(L("הדרישה השתנתה בינתיים (ייתכן ששולמה) — רעננו ונסו שוב", "The request changed meanwhile (it may have been paid) — refresh and try again"));
    await db.approvalStep.updateMany({ where: { requestId: r.id, decision: "pending" }, data: { decision: "cancelled" } });
    await db.paymentRequest.update({ where: { id: r.id }, data: { status: "cancelled", holdReason: reason } });
    // a request returned for changes already gave its budget back — release only what is still held
    if (!["changes", "draft"].includes(r.status)) await releaseBudget(r.id);
    await tellSupplier(r.id, `דרישה ${r.number} בוטלה`, `נימוק: ${reason}`);
    await closeSettledExceptions(ctx.org.id, [r.id]);
    await audit(ctx, { action: "request.cancelled", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: r.status }, after: { status: "cancelled", reason } });
    return { ok: true, message: L(`${r.number} בוטלה · התקציב שוחרר`, `${r.number} cancelled · budget released`) };
  });
}

export async function holdAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "finance");
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    const reason = str(fd, "reason");
    if (!reason) return { ok: false, error: L("נימוק נדרש", "A reason is required"), fieldErrors: { reason: L("נימוק נדרש", "A reason is required") } };
    assertMove(r.status, "hold");
    if (r.batchId && !(await removeFromBatch(r.id))) throw new Error(L("הדרישה השתנתה בינתיים (ייתכן ששולמה) — רעננו ונסו שוב", "The request changed meanwhile (it may have been paid) — refresh and try again"));
    await db.paymentRequest.update({ where: { id: r.id }, data: { status: "hold", holdReason: reason } });
    await audit(ctx, { action: "request.hold", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: r.status }, after: { status: "hold", reason } });
    return { ok: true, message: L(`${r.number} הוקפאה`, `${r.number} put on hold`) };
  });
}

export async function unholdAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "finance");
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    assertMove(r.status, "approved");
    if (r.status !== "hold") throw new Error(L("הדרישה אינה מוקפאת", "Request is not on hold"));
    await db.paymentRequest.update({ where: { id: r.id }, data: { status: "approved", holdReason: null } });
    await audit(ctx, { action: "request.unhold", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: "hold" }, after: { status: "approved" } });
    return { ok: true, message: L(`${r.number} שוחררה · מוכנה לתשלום`, `${r.number} released · ready to pay`) };
  });
}

/** Ask the supplier for the tax invoice / receipt of this request (direct upload link, no login). */
export async function requestTaxDocAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null);
    if (!["payments", "finance", "receipts"].some((s) => ctx.screens[s as "payments"] === "full")) throw new Error(L("אין הרשאה", "Permission denied"));
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    const pay = await db.payment.findFirst({ where: { requestId: r.id, status: "paid", receiptStatus: "missing" }, orderBy: { paidAt: "desc" } });
    const open = await db.documentRequest.findFirst({ where: { organizationId: ctx.org.id, supplierId: r.supplierId, status: "pending", ...(pay ? { paymentId: pay.id } : { note: { contains: r.number } }) } });
    const dr = open ?? await db.documentRequest.create({ data: { organizationId: ctx.org.id, supplierId: r.supplierId, type: pay ? "tax_invoice_receipt" : "tax_invoice", period: r.billingMonth, paymentId: pay?.id ?? null, token: token(18), createdById: ctx.user.id, note: r.number } });
    if (open) await db.documentRequest.update({ where: { id: open.id }, data: { reminders: { increment: 1 }, lastReminderAt: new Date() } });
    if (!r.supplier.email) return { ok: false, error: L("לספק אין כתובת אימייל", "Supplier has no email address") };
    await sendMail(ctx.org.id, r.supplier.email, `בקשת מסמך · ${r.number}`, `<p>נא להעלות ${pay ? "חשבונית מס / קבלה" : "חשבונית מס"} עבור דרישה ${r.number} (חשבונית ${r.invoiceNumber}, ${r.billingMonth}).</p><p>מספר ספק: <b>${r.supplier.number}</b></p>${btn(appUrl(`/upload/${dr.token}`), "העלאת המסמך · Upload")}`, "doc-request");
    await audit(ctx, { action: "request.doc_requested", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, after: { type: dr.type, token: dr.id } });
    return { ok: true, message: L(`הבקשה נשלחה ל${r.supplier.name} עם קישור העלאה`, `Request sent to ${r.supplier.name} with an upload link`) };
  });
}

/** Offset an approved credit note of the same supplier against this request (reduces the net to pay). */
export async function applyCreditAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "finance");
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    const c = await loadReq(ctx.org.id, str(fd, "creditId"));
    if (c.kind !== "credit" || c.supplierId !== r.supplierId || c.status !== "approved") throw new Error(L("זיכוי לא תקף לקיזוז (חייב להיות מאושר ושל אותו ספק)", "Credit note not eligible (must be approved, same supplier)"));
    if (c.currency !== r.currency) throw new Error(L("מטבע הזיכוי שונה ממטבע הדרישה", "Credit currency differs from the request"));
    if (!["finance", "approved", "hold"].includes(r.status)) throw new Error(L("ניתן לקזז רק לפני תשלום", "Credits can be applied only before payment"));
    // A request inside a payment batch has a planned transfer (and maybe a bank file already sent): changing its amount
    // here would leave the bank paying the old figure. It has to leave the batch first.
    if (r.batchId || (await db.payment.count({ where: { requestId: r.id, status: "planned" } }))) throw new Error(L("הדרישה נמצאת באצוות תשלום — יש להוציא אותה מהאצווה לפני קיזוז", "The request is in a payment batch — remove it from the batch before applying a credit"));
    const rem = remainingOf(r);
    if (c.total > rem + 0.01) throw new Error(L("הזיכוי גבוה מהיתרה לתשלום", "Credit exceeds the remaining balance"));
    const net = Math.max(0, Math.round((rem + r.paidAmount - c.total) * 100) / 100);
    const settled = net - r.paidAmount <= 0.005 && r.status === "approved";
    // Both rows change together, and only from the state checked above: of two credits applied at the same moment to
    // one invoice, or one credit applied to two invoices, exactly one goes through.
    await db.$transaction(async (tx) => {
      const used = await tx.paymentRequest.updateMany({ where: { id: c.id, status: "approved" }, data: { status: "credited", description: `${c.description ?? ""}${c.description ? " · " : ""}→ ${r.number}` } });
      const inv = await tx.paymentRequest.updateMany({
        where: { id: r.id, netAmount: r.netAmount, creditApplied: r.creditApplied, paidAmount: r.paidAmount, status: r.status, batchId: null, payments: { none: { status: "planned" } } },
        data: { netAmount: net, creditApplied: Math.round((r.creditApplied + c.total) * 100) / 100, ...(settled ? { status: "paid", paidAt: new Date(), holdReason: null } : {}), description: `${r.description ?? ""}${r.description ? " · " : ""}${L("קוזז זיכוי", "credit applied")} ${c.number}` },
      });
      if (used.count !== 1 || inv.count !== 1) throw new Error(L("הדרישה או הזיכוי השתנו בינתיים — רעננו ונסו שוב", "The request or the credit changed meanwhile — refresh and try again"));
    });
    await closeSettledExceptions(ctx.org.id, [r.id, c.id]);
    await audit(ctx, { action: "request.credit_applied", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { netAmount: r.netAmount, status: r.status }, after: { netAmount: net, credit: c.number, creditAmount: c.total, status: settled ? "paid" : r.status, settledByCredit: settled } });
    return { ok: true, message: L(`הזיכוי ${c.number} קוזז · נטו לתשלום עודכן`, `Credit ${c.number} applied · net to pay updated`) };
  });
}

/** Blocking flags → field errors next to the field they concern, and a toast that names the reasons. */
function blockedResult(flags: Flag[], L: (he: string, en: string) => string, locale: "he" | "en", head: string): ActionResult {
  const map: Record<string, string> = { duplicate_invoice: "invoiceNumber", duplicate_file: "file", locked_month: "billingMonth", budget_required: "budgetId", budget_invalid: "budgetId", budget_over: "amountBeforeVat", supplier_inactive: "supplierId", doc_missing: "supplierId", doc_expired: "supplierId", contract: "supplierId", total_mismatch: "vatAmount", currency: "currency" };
  const fieldErrors: Record<string, string> = {};
  const blocks = flags.filter((x) => x.severity === "block");
  for (const f of blocks) {
    const k = map[f.code] ?? "supplierId";
    fieldErrors[k] = (fieldErrors[k] ? fieldErrors[k] + " · " : "") + (locale === "en" ? f.en : f.he);
  }
  const reasons = blocks.map((f) => (locale === "en" ? f.en : f.he));
  return { ok: false, error: `${head}: ${reasons.join(" · ")}`, fieldErrors, data: { flags } };
}

/** Internal "request on behalf of supplier". */
export async function newRequestAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L, locale) => {
    const ctx = await requireAction(null, "payments");
    const supplierId = str(fd, "supplierId");
    const sup = await db.supplier.findFirst({ where: { id: supplierId, organizationId: ctx.org.id } });
    const fe: Record<string, string> = {};
    if (!sup) fe.supplierId = L("יש לבחור ספק", "Choose a supplier");
    const invoiceNumber = str(fd, "invoiceNumber");
    if (!invoiceNumber) fe.invoiceNumber = L("שדה חובה", "Required");
    const month = str(fd, "billingMonth");
    if (!/^\d{4}-\d{2}$/.test(month)) fe.billingMonth = L("חודש לא תקין", "Invalid month");
    const before = numv(fd, "amountBeforeVat");
    if (!(before > 0)) fe.amountBeforeVat = L("סכום חיובי נדרש", "Positive amount required");
    let vat = numv(fd, "vatAmount");
    if (isNaN(vat)) vat = 0;
    if (vat < 0) fe.vatAmount = L("מע״מ לא יכול להיות שלילי", "VAT cannot be negative");
    const total = numv(fd, "total");
    const file = fileFrom(fd, "file");
    if (!file) fe.file = L("יש לצרף את קובץ החשבונית", "Attach the invoice file");
    else if (file.size > 10 * 1024 * 1024) fe.file = L("הקובץ גדול מ־10MB", "File is larger than 10MB");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    const res = await submitPaymentRequest({
      orgId: ctx.org.id, supplierId: sup!.id, invoiceNumber, invoiceDate: dateOrNull(fd, "invoiceDate"), billingMonth: month,
      amountBeforeVat: before, vatAmount: vat, total: isNaN(total) ? undefined : total, currency: str(fd, "currency") || sup!.currency,
      description: str(fd, "description") || undefined, department: str(fd, "department") || null, budgetId: str(fd, "budgetId") || null,
      kind: str(fd, "kind") === "credit" ? "credit" : "invoice", file, source: "internal", actorName: ctx.user.name, actorId: ctx.user.id,
    }, ctx);
    if (!res.ok) return blockedResult(res.flags, L, locale, L("ההגשה נחסמה", "Submission blocked"));
    return { ok: true, message: L(`${res.number} הוגשה. הועברה לאישור ${res.approver ?? "—"}.`, `${res.number} submitted. Forwarded to ${res.approver ?? "—"} for approval.`), redirect: `/payments/${res.id}` };
  });
}

/**
 * An internally entered request returned for changes: whoever entered it edits it (optional new file) and resubmits.
 * Same engine path as the portal: full re-validation and a freshly computed approval chain.
 */
export async function resubmitInternalAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L, locale) => {
    const ctx = await requireAction(null, "payments");
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    if (r.status !== "changes") throw new Error(L("הדרישה אינה ממתינה לתיקון", "This request is not awaiting changes"));
    if (r.source !== "internal") throw new Error(L("דרישה שהוגשה בפורטל מתוקנת ומוגשת מחדש על ידי הספק", "A portal request is corrected and resubmitted by the supplier"));
    if (r.createdById !== ctx.user.id && ctx.realRole !== "admin") throw new Error(L("רק מי שהזין/ה את הדרישה יכול/ה לערוך ולהגיש אותה מחדש", "Only the person who entered the request can edit and resubmit it"));
    const fe: Record<string, string> = {};
    const invoiceNumber = str(fd, "invoiceNumber");
    if (!invoiceNumber) fe.invoiceNumber = L("שדה חובה", "Required");
    const month = str(fd, "billingMonth");
    if (!/^\d{4}-\d{2}$/.test(month)) fe.billingMonth = L("חודש לא תקין", "Invalid month");
    const before = numv(fd, "amountBeforeVat");
    if (!(before > 0)) fe.amountBeforeVat = L("סכום חיובי נדרש", "Positive amount required");
    let vat = numv(fd, "vatAmount");
    if (isNaN(vat)) vat = 0;
    if (vat < 0) fe.vatAmount = L("מע״מ לא יכול להיות שלילי", "VAT cannot be negative");
    if (r.currency !== "ILS" || ["exempt", "foreign"].includes(r.supplier.entityType ?? "")) vat = vat > 0 ? vat : 0;
    const budgetId = str(fd, "budgetId") || null;
    if (budgetId && !(await db.supplierBudget.findFirst({ where: { id: budgetId, organizationId: ctx.org.id, supplierId: r.supplierId } }))) fe.budgetId = L("התקציב אינו של ספק זה", "That budget is not this supplier's");
    const file = fileFrom(fd, "file");
    if (file && file.size > 10 * 1024 * 1024) fe.file = L("הקובץ גדול מ־10MB", "File is larger than 10MB");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const res = await resubmitRequest(r.id, { invoiceNumber, billingMonth: month, amountBeforeVat: r2(before), vatAmount: r2(vat), description: str(fd, "description").slice(0, 1000) || undefined, budgetId: budgetId ?? undefined, file }, ctx.user.name, ctx);
    if (!res.ok) return blockedResult(res.flags, L, locale, L("ההגשה החוזרת נחסמה", "Resubmission blocked"));
    await db.message.create({ data: { organizationId: ctx.org.id, entityType: "request", entityId: r.id, channel: "internal", authorName: ctx.user.name, authorUserId: ctx.user.id, text: L("הדרישה תוקנה והוגשה מחדש.", "The request was corrected and resubmitted.") } });
    const next = await currentStep(r.id);
    return { ok: true, message: L(`${r.number} הוגשה מחדש · הועברה לאישור ${next?.approverName ?? "—"}`, `${r.number} resubmitted · forwarded to ${next?.approverName ?? "—"} for approval`) };
  });
}

/** Failed transfer → back to the ready-to-pay queue. */
export async function retryAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction(null, "finance");
    if (!can(ctx, "pay") && !can(ctx, "batch")) throw new Error(L("אין הרשאת תשלום", "Missing pay permission"));
    const r = await loadReq(ctx.org.id, str(fd, "id"));
    if (r.status !== "failed") throw new Error(L("התשלום אינו במצב כשל", "Payment is not failed"));
    assertMove("failed", "approved");
    await db.paymentRequest.update({ where: { id: r.id }, data: { status: "approved", holdReason: null } });
    await audit(ctx, { action: "request.retry", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: "failed" }, after: { status: "approved" } });
    return { ok: true, message: L(`${r.number} חזרה לתור ״מוכן לתשלום״`, `${r.number} is back in "Ready to pay"`) };
  });
}
