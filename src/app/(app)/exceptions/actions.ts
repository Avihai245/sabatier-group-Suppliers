"use server";
import { db } from "@/lib/db";
import { requireAction, recentlyAuthed } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { run, str, bool, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { sendMail, appUrl, btn } from "@/lib/mail";
import { tellSupplier, tellReturned, releaseBudget } from "@/lib/engine/approval";
import { parseFlags } from "@/lib/engine/validation";
import { SUPPLIER_TRANSITIONS } from "@/lib/status";
import { bi, canMove, approvalStageStatus, removeFromBatch } from "@/lib/payops";
import { closeSettledExceptions } from "@/lib/engine/exceptions";

async function act(fn: (L: (he: string, en: string) => string) => Promise<ActionResult | void>): Promise<ActionResult> {
  const { L, locale } = await getI18n();
  const r = await run(() => fn(L));
  if (!r.ok && r.error) r.error = bi(r.error, locale);
  return r;
}

async function close(exId: string, userId: string, decision: string, note: string) {
  await db.exception.update({ where: { id: exId }, data: { status: "closed", decision, decisionNote: note, closedAt: new Date(), closedById: userId } });
}

/** Documented decision on a (non-bank) exception: approve exception · return to supplier · cancel request · resolved. */
export async function decideExceptionAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L): Promise<ActionResult> => {
    const ctx = await requireAction(null, "exceptions");
    const ex = await db.exception.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id }, include: { supplier: true } });
    if (!ex) throw new Error("not found");
    if (ex.status !== "open") throw new Error(L("החריגה כבר נסגרה", "Exception already closed"));
    if (ex.type === "bank_change") throw new Error(L("שינוי בנק מוחלט במסך אימות הבנק", "Bank changes are decided in the bank verification screen"));
    const decision = str(fd, "decision");
    const note = str(fd, "note");
    if (!["approve_exception", "return_to_supplier", "cancel_request", "resolved"].includes(decision)) return { ok: false, error: L("יש לבחור החלטה", "Choose a decision"), fieldErrors: { decision: L("יש לבחור החלטה", "Choose a decision") } };
    if (!note) return { ok: false, error: L("נימוק חובה לכל החלטה", "A reason is required for every decision"), fieldErrors: { note: L("נימוק חובה לכל החלטה", "A reason is required for every decision") } };
    const r = ex.requestId ? await db.paymentRequest.findFirst({ where: { id: ex.requestId, organizationId: ctx.org.id } }) : null;
    let msg = L("החריגה נסגרה", "Exception closed");
    let after: Record<string, unknown> = {};

    if (decision === "approve_exception") {
      if (r && r.status === "exception") {
        const to = await approvalStageStatus(r.id);
        if (!canMove("exception", to)) throw new Error(L("לא ניתן להחזיר את הדרישה לשלב האישור", "Cannot return the request to its approval stage"));
        await db.paymentRequest.update({ where: { id: r.id }, data: { status: to } });
        after = { request: r.number, from: "exception", to };
        msg = L(`החריגה אושרה · ${r.number} חזרה לשלב האישור`, `Exception approved · ${r.number} is back in its approval stage`);
      } else msg = L("החריגה אושרה ותועדה · הדרישה ממשיכה", "Exception approved and documented · the request continues");
    }
    if (decision === "return_to_supplier") {
      if (r) {
        if (!canMove(r.status, "changes")) throw new Error(L(`לא ניתן להחזיר לספק דרישה בסטטוס ${r.status}`, `Cannot return a request in status ${r.status} to the supplier`));
        if (r.batchId && !(await removeFromBatch(r.id))) throw new Error(L("הדרישה השתנתה בינתיים (ייתכן ששולמה) — רעננו ונסו שוב", "The request changed meanwhile (it may have been paid) — refresh and try again"));
        const given = await db.approvalStep.findMany({ where: { requestId: r.id, decision: "approved" } });
        await db.approvalStep.updateMany({ where: { requestId: r.id, decision: { in: ["pending", "approved"] } }, data: { decision: "cancelled" } });
        await db.paymentRequest.update({ where: { id: r.id }, data: { status: "changes" } });
        await releaseBudget(r.id);
        await notify(given.map((g) => g.decidedById), { kind: "approval", title: `${r.number} הוחזרה לתיקון — האישור שלך בוטל`, titleEn: `${r.number} was returned for changes: your approval was cancelled`, body: note, link: `/payments/${r.id}` });
        const back = await tellReturned(r.id, note);
        after = { request: r.number, from: r.status, to: "changes", returnedTo: back.to };
        msg = L(`${r.number} הוחזרה לתיקון אל ${back.name}`, `${r.number} returned for changes to ${back.name}`);
      } else if (ex.supplier?.email) {
        await sendMail(ctx.org.id, ex.supplier.email, `נדרשת פעולה · ${ex.title}`, `<p>${note}</p>${btn(appUrl("/portal"), "לפורטל הספקים · Supplier portal")}`, "supplier");
        await db.message.create({ data: { organizationId: ctx.org.id, entityType: "supplier", entityId: ex.supplier.id, channel: "supplier", authorName: ctx.user.name, authorUserId: ctx.user.id, text: `${ex.title}: ${note}` } });
        msg = L("הודעה נשלחה לספק", "Supplier notified");
      } else throw new Error(L("אין דרישה או אימייל ספק להחזרה", "No request or supplier email to return to"));
    }
    if (decision === "cancel_request") {
      if (!r) throw new Error(L("אין דרישה מקושרת", "No linked request"));
      if (!canMove(r.status, "cancelled")) throw new Error(L(`לא ניתן לבטל דרישה בסטטוס ${r.status}`, `Cannot cancel a request in status ${r.status}`));
      if (r.batchId && !(await removeFromBatch(r.id))) throw new Error(L("הדרישה השתנתה בינתיים (ייתכן ששולמה) — רעננו ונסו שוב", "The request changed meanwhile (it may have been paid) — refresh and try again"));
      await db.approvalStep.updateMany({ where: { requestId: r.id, decision: "pending" }, data: { decision: "cancelled" } });
      await db.paymentRequest.update({ where: { id: r.id }, data: { status: "cancelled", holdReason: note } });
      // a request returned for changes already gave its budget back — release only what is still held
      if (!["changes", "draft"].includes(r.status)) await releaseBudget(r.id);
      await tellSupplier(r.id, `דרישה ${r.number} בוטלה`, `נימוק: ${note}`);
      after = { request: r.number, from: r.status, to: "cancelled" };
      msg = L(`${r.number} בוטלה · החריגה נסגרה`, `${r.number} cancelled · exception closed`);
    }
    await close(ex.id, ctx.user.id, decision, note);
    // other overdue / approval-deadline exceptions of a request that is now cancelled close with it
    if (r && after.to === "cancelled") await closeSettledExceptions(ctx.org.id, [r.id]);
    await audit(ctx, { action: "exception.closed", entityType: "Exception", entityId: ex.id, entityLabel: ex.number, before: { status: "open" }, after: { decision, note, ...after } });
    if (r && after.to) await audit(ctx, { action: decision === "cancel_request" ? "request.cancelled" : decision === "return_to_supplier" ? "request.changes" : "exception.decided", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { status: r.status }, after: { status: after.to, exception: ex.number, note } });
    return { ok: true, message: msg };
  });
}

/** F3 dual control: verify or reject a pending bank account. Verifier ≠ the person who entered it, verifyBank permission, recent re-auth. */
/** Supplier events whose author may not verify that supplier's bank account. */
const BANK_CONFLICT_ACTIONS = ["supplier.created", "supplier.imported", "supplier.updated", "supplier.status", "supplier.approved", "supplier.invited", "supplier.invite_resent", "supplier.onboarding_started", "supplier.portal_access", "supplier.contact_added", "supplier.contact_updated", "supplier.contact_removed"];

export async function verifyBankAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async (L) => {
    const ctx = await requireAction("verifyBank");
    if (!recentlyAuthed(ctx)) return { ok: false, error: L("נדרש אימות מחדש (סיסמה) לפני פעולה זו", "Re-authentication (password) is required before this action") };
    const ex = await db.exception.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id, type: "bank_change" } });
    if (!ex || !ex.bankAccountId) throw new Error("not found");
    if (ex.status !== "open") throw new Error(L("החריגה כבר נסגרה", "Exception already closed"));
    const bank = await db.bankAccount.findUnique({ where: { id: ex.bankAccountId }, include: { supplier: true } });
    if (!bank || bank.supplier.organizationId !== ctx.org.id) throw new Error("not found");
    if (bank.status !== "pending") throw new Error(L("החשבון אינו ממתין לאימות", "Account is not pending verification"));
    if (bank.enteredBy === ctx.user.id) throw new Error(L("בקרה כפולה: מי שהזין את הפרטים אינו יכול לאמת אותם", "Dual control: whoever entered the details cannot verify them"));
    const decision = str(fd, "decision");
    if (decision === "verified") {
      // Dual control also covers the indirect route: whoever created this supplier or ever controlled how it is reached
      // (e-mail, phone, contacts, invitations, portal access, status changes that open the portal) could have entered
      // the details through the supplier portal themselves, so they may not verify them.
      const touched = await db.auditEvent.findFirst({ where: { organizationId: ctx.org.id, actorId: ctx.user.id, entityType: "Supplier", entityId: bank.supplierId, action: { in: BANK_CONFLICT_ACTIONS } } });
      if (touched) throw new Error(L("בקרה כפולה: יצרת ספק זה או שינית את פרטי הקשר, הגישה או הסטטוס שלו, ולכן משתמש אחר צריך לאמת את החשבון", "Dual control: you created this supplier or changed its contact details, access or status, so another user must verify the account"));
      const mine = ctx.user.email.toLowerCase();
      const own = bank.supplier.email?.toLowerCase() === mine || !!(await db.supplierContact.findFirst({ where: { supplierId: bank.supplierId, email: mine } }));
      if (own) throw new Error(L("בקרה כפולה: כתובת המייל שלך רשומה אצל ספק זה", "Dual control: your e-mail address is registered on this supplier"));
    }
    const note = str(fd, "note");
    const fe: Record<string, string> = {};
    if (!note) fe.note = L("נימוק חובה לכל החלטה", "A reason is required for every decision");
    const docOk = bool(fd, "docOk"), phoneOk = bool(fd, "phoneOk"), notMe = bool(fd, "notMe");
    const contact = str(fd, "contact");
    if (decision === "verified") {
      if (!docOk) fe.docOk = L("יש לאשר שהמסמך תואם לשם הספק", "Confirm the document matches the supplier name");
      if (!phoneOk) fe.phoneOk = L("נדרש אימות טלפוני עצמאי", "Independent phone verification is required");
      if (phoneOk && !contact) fe.contact = L("יש לציין מול מי בוצע האימות", "Record who you verified with");
      if (!notMe) fe.notMe = L("יש לאשר שאינך מי שהזין את הפרטים", "Confirm you are not the person who entered the details");
    } else if (decision !== "rejected") throw new Error("bad decision");
    if (Object.keys(fe).length) return { ok: false, error: L("יש להשלים את רשימת הבדיקה", "Complete the checklist"), fieldErrors: fe };
    const s = bank.supplier;

    if (decision === "verified") {
      const old = await db.bankAccount.findMany({ where: { supplierId: s.id, status: "active" } });
      await db.bankAccount.updateMany({ where: { supplierId: s.id, status: "active" }, data: { status: "history" } });
      await db.bankAccount.update({ where: { id: bank.id }, data: { status: "active", verifiedById: ctx.user.id, verifiedByName: ctx.user.name, verifiedAt: new Date(), verifyMethod: JSON.stringify({ docOk, phoneOk, contact, notMe, note }) } });
      // clear the "bank pending" warning on the supplier's open requests (they become payable again)
      const open = await db.paymentRequest.findMany({ where: { supplierId: s.id, status: { notIn: ["paid", "rejected", "cancelled", "credited"] } } });
      for (const r of open) {
        const flags = parseFlags(r.flags);
        const kept = flags.filter((f) => !["bank_pending", "bank_missing"].includes(f.code));
        if (kept.length !== flags.length) await db.paymentRequest.update({ where: { id: r.id }, data: { flags: JSON.stringify(kept) } });
      }
      // supplier back to active only if the bank change was the only reason for the hold
      let reactivated = false;
      if (s.status === "hold") {
        const otherEx = await db.exception.count({ where: { organizationId: ctx.org.id, supplierId: s.id, status: "open", id: { not: ex.id } } });
        const expired = await db.document.count({ where: { supplierId: s.id, required: true, OR: [{ status: "expired" }, { validUntil: { lt: new Date() } }] } });
        const stillPending = await db.bankAccount.count({ where: { supplierId: s.id, status: "pending" } });
        if (!otherEx && !expired && !stillPending && (SUPPLIER_TRANSITIONS.hold ?? []).includes("active")) {
          await db.supplier.update({ where: { id: s.id }, data: { status: "active", statusNote: null } });
          await audit(ctx, { action: "supplier.status_bank", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: "hold" }, after: { status: "active", reason: "bank verified" } });
          reactivated = true;
        }
      }
      await close(ex.id, ctx.user.id, "verified", note);
      await audit(ctx, { action: "bank.verified", entityType: "BankAccount", entityId: bank.id, entityLabel: `${s.name} · ${bank.code}`, before: { status: "pending", previous: old.map((o) => o.code) }, after: { status: "active", verifiedBy: ctx.user.name, method: { docOk, phoneOk, contact }, note, reactivated } });
      if (s.email) await sendMail(ctx.org.id, s.email, "פרטי הבנק עודכנו ואומתו · Bank details verified", `<p>חשבון הבנק החדש (${bank.bankName}, ••••${bank.accountNumber.slice(-4)}) אומת ויופעל לתשלומים הבאים.</p>`, "supplier");
      const fin = await db.user.findMany({ where: { organizationId: ctx.org.id, role: { in: ["finmgr", "finteam"] }, status: "active" } });
      await notify(fin.map((u) => u.id).filter((x) => x !== ctx.user.id), { kind: "bank", title: `חשבון בנק אומת · ${s.name}`, titleEn: `Bank account verified · ${s.name}`, body: `${ctx.user.name} · ${bank.bankName} ••••${bank.accountNumber.slice(-4)}`, link: `/suppliers/${s.id}` });
      return { ok: true, message: L(`החשבון אומת והופעל · תשלומי ${s.name} שוחררו`, `Account verified and activated · ${s.name}'s payments are unblocked`) + (reactivated ? L(" · הספק חזר לפעיל", " · supplier re-activated") : s.status === "hold" ? L(" · הספק נשאר מושהה (סיבות נוספות)", " · supplier stays on hold (other reasons)") : "") };
    }

    // rejected → suspected impersonation: lock the supplier and alert admins
    await db.bankAccount.update({ where: { id: bank.id }, data: { status: "rejected", verifiedById: ctx.user.id, verifiedByName: ctx.user.name, verifiedAt: new Date(), verifyMethod: JSON.stringify({ docOk, phoneOk, contact, notMe, note, rejected: true }) } });
    const from = s.status;
    if (from !== "blocked") {
      await db.supplier.update({ where: { id: s.id }, data: { status: "blocked", lockedReason: "חשד להתחזות · suspected impersonation", statusNote: note } });
      await audit(ctx, { action: "supplier.status_bank", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: from }, after: { status: "blocked", lockedReason: "suspected impersonation" } });
    }
    // anything of this supplier sitting in an unpaid batch comes out
    const inBatch = await db.paymentRequest.findMany({ where: { supplierId: s.id, status: "scheduled", batchId: { not: null } } });
    for (const r of inBatch) await removeFromBatch(r.id, { code: "supplier_blocked", severity: "block", he: "הספק נחסם — חשד להתחזות", en: "Supplier blocked — suspected impersonation" });
    await close(ex.id, ctx.user.id, "rejected", note);
    await audit(ctx, { action: "bank.rejected", entityType: "BankAccount", entityId: bank.id, entityLabel: `${s.name} · ${bank.code}`, before: { status: "pending" }, after: { status: "rejected", note, supplier: "blocked" } });
    const admins = await db.user.findMany({ where: { organizationId: ctx.org.id, role: "admin", status: "active" } });
    await notify(admins.map((u) => u.id), { kind: "bank", title: `חשד להתחזות · ${s.name} נחסם`, titleEn: `Suspected impersonation · ${s.name} blocked`, body: `${ctx.user.name} דחה/תה שינוי חשבון בנק: ${note}`, bodyEn: `${ctx.user.name} rejected a bank account change: ${note}`, link: `/suppliers/${s.id}` });
    return { ok: true, message: L(`השינוי נדחה · ${s.name} נחסם ומנהלי המערכת קיבלו התראה`, `Change rejected · ${s.name} blocked and admins alerted`) };
  });
}
