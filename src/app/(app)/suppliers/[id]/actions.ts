"use server";
// Supplier profile actions: status machine, review decision, edits, contacts, bank change, documents, budgets,
// contracts, recurring commitments, notes. Every mutation is permission-checked here and audited.
import { db, j } from "@/lib/db";
import { requireAction, canEdit, can, recentlyAuthed, verifyPassword, tooManyFailures, type Ctx } from "@/lib/auth";
import { PermissionError } from "@/lib/auth";
import { run, str, numv, bool, dateOrNull, type ActionResult } from "@/lib/action";
import { audit, diff } from "@/lib/audit";
import { nextNumber } from "@/lib/numbering";
import { notify } from "@/lib/notify";
import { sendMail, appUrl, btn, esc } from "@/lib/mail";
import { saveUpload, fileFrom } from "@/lib/files";
import { openException } from "@/lib/engine/requests";
import { createContractFromTemplate, prefillFields } from "@/lib/contracts";
import { getI18n } from "@/i18n";
import { SUPPLIER_TRANSITIONS, SUPPLIER_STATUS, CATEGORIES, DEPARTMENTS, DOC_TYPES, ENTITY_TYPES, label } from "@/lib/status";
import { emailValid, phoneValid, israeliIdValid, bankCodeOf, bankNameOf } from "../_lib/form";
import { findDuplicates, dupMessage, createDocRequest, docState, APPROVAL_NOTES } from "../_lib/server";
import { finishSupplierContract, bankFromAnswers, sendPortalAccessMail } from "../_lib/contract";

type LFn = (he: string, en: string) => string;

async function loadSupplier(ctx: Ctx, id: string) {
  const s = await db.supplier.findFirst({ where: { id, organizationId: ctx.org.id } });
  if (!s) throw new Error("supplier not found / ספק לא נמצא");
  return s;
}

const deny = (L: LFn) => { throw new PermissionError(L("אין הרשאה לפעולה זו", "You don't have permission for this action")); };

// ───────── status machine ─────────
export async function changeStatusAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L, locale } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const to = str(fd, "to");
    const reason = str(fd, "reason");
    if (s.status === "review") return { ok: false, error: L("ספק בבדיקה מטופל דרך פאנל האישור", "A supplier under review is decided from the review panel") };
    if (!(SUPPLIER_TRANSITIONS[s.status] ?? []).includes(to)) return { ok: false, error: L(`מעבר לא חוקי: ${label(SUPPLIER_STATUS, s.status, "he")} ← ${label(SUPPLIER_STATUS, to, "he")}`, `Invalid transition: ${label(SUPPLIER_STATUS, s.status, "en")} → ${label(SUPPLIER_STATUS, to, "en")}`) };
    if (s.status === "blocked" && to === "active" && ctx.role !== "admin") return { ok: false, error: L("שחרור ספק חסום — מנהל מערכת בלבד", "Unblocking a supplier is admin-only") };
    if (["hold", "blocked", "inactive", "archived"].includes(to) && reason.length < 3) return { ok: false, fieldErrors: { reason: L("נדרשת סיבה", "Reason required") }, error: L("נדרשת סיבה לשינוי הסטטוס", "A reason is required") };
    if (to === "invited" && s.status === "expired") return { ok: false, error: L("לשליחה מחדש השתמשו ב״שליחת ההזמנה שוב״", "Use “Resend invitation” to re-invite") };
    const data: Record<string, unknown> = { status: to, statusNote: reason || null };
    if (to === "active") { data.lockedReason = null; data.portalEnabled = true; if (!s.since) data.since = new Date(); }
    if (to === "hold" || to === "blocked") data.lockedReason = reason;
    if (to === "archived" || to === "inactive") data.portalEnabled = false;
    await db.supplier.update({ where: { id: s.id }, data });
    if (data.portalEnabled === false) await db.portalSession.deleteMany({ where: { supplierId: s.id } }); // signed-in suppliers are signed out at once
    await audit(ctx, { action: "supplier.status", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: s.status }, after: { status: to, reason } });
    if (s.ownerId && s.ownerId !== ctx.user.id) await notify([s.ownerId], { kind: "system", title: `${s.name}: ${label(SUPPLIER_STATUS, to, "he")}`, titleEn: `${s.name}: ${label(SUPPLIER_STATUS, to, "en")}`, body: reason, link: `/suppliers/${s.id}` });
    return { ok: true, message: `${s.number} · ${label(SUPPLIER_STATUS, to, locale)}` };
  });
}

// ───────── review decision (screen 12) ─────────
export async function reviewDecisionAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    if (!["admin", "vendor"].includes(ctx.role)) return { ok: false, error: L("אישור ספקים זמין למנהל מערכת ולמנהל ספקים.", "Supplier approval is available to admins and vendor managers.") };
    const s = await db.supplier.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id }, include: { bankAccounts: true, documents: true, contracts: true } });
    if (!s) return { ok: false, error: L("ספק לא נמצא", "Supplier not found") };
    if (s.status !== "review") return { ok: false, error: L("הספק אינו ממתין לאישור", "Supplier is not pending review") };
    const decision = str(fd, "decision");
    const reason = str(fd, "reason");
    const inv = await db.invitation.findFirst({ where: { supplierId: s.id, organizationId: ctx.org.id }, orderBy: { createdAt: "desc" } });

    if (decision === "approve") {
      const dups = await findDuplicates(ctx.org.id, { legalId: s.legalId, email: s.email }, s.id);
      if (dups.some((d) => d.field === "legalId")) return { ok: false, error: L("כפילות ח.פ: ", "Duplicate company ID: ") + dupMessage(dups.filter((d) => d.field === "legalId"), "he") };
      // retry the supplier-signed agreement if the contracts service was unavailable at submission
      let contractNote = "";
      if (inv?.contractTemplateId) {
        const r = await finishSupplierContract(inv.id);
        if (r === "failed") contractNote = L(" · יצירת ההסכם החתום נכשלה ותנוסה שוב", " · signed agreement creation failed and will be retried");
      }
      // which side still has to sign decides the stored note and the welcome e-mail (the onboarding agreement first)
      const contracts = await db.contract.findMany({ where: { supplierId: s.id }, include: { signatures: true }, orderBy: { createdAt: "desc" } });
      const isPending = (c: { status: string }) => ["pending_supplier", "pending_company"].includes(c.status);
      const pendingC = contracts.find((c) => isPending(c) && !!inv?.contractTemplateId && c.templateId === inv.contractTemplateId) ?? contracts.find(isPending);
      const side = pendingC ? (pendingC.status === "pending_supplier" ? "supplier" : "company") : null;
      const supSigner = side === "supplier" ? [...pendingC!.signatures].sort((a, b) => a.order - b.order).find((x) => x.status !== "signed" && x.signerRole === "supplier") : undefined;
      const to = side ? "signature" : "active";
      await db.supplier.update({ where: { id: s.id }, data: { status: to, portalEnabled: true, since: s.since ?? new Date(), statusNote: reason || (side ? APPROVAL_NOTES[side][0] : null), lockedReason: null } });
      // documents uploaded during onboarding become valid/expiring per their date
      for (const d of s.documents.filter((d) => d.status === "pending")) await db.document.update({ where: { id: d.id }, data: { status: docState({ validUntil: d.validUntil, status: "valid" }) } });
      // bank from answers: only ever pending — verification belongs to finance (dual control)
      let bank = s.bankAccounts.find((b) => b.status === "pending" || b.status === "active");
      if (!bank && inv) bank = (await bankFromAnswers(ctx.org.id, s, j<Record<string, string>>(inv.answers, {}))) ?? undefined;
      if (bank && bank.status === "pending")
        await openException({ orgId: ctx.org.id, type: "bank_change", severity: "medium", title: `אימות חשבון בנק לספק חדש · ${s.name}`, titleEn: `Verify bank account for new supplier · ${s.name}`, detail: `${bank.bankName} · ${bank.branch ?? ""} · ••••${bank.accountNumber.slice(-4)} · הוזן על ידי הספק בקליטה`, detailEn: `${bank.bankName} · ${bank.branch ?? ""} · ••••${bank.accountNumber.slice(-4)} · entered by the supplier during onboarding`, supplierId: s.id, bankAccountId: bank.id });
      if (inv) await db.invitation.update({ where: { id: inv.id }, data: { status: "approved" } });
      if (s.email) {
        const link = appUrl("/portal/login");
        const agreementHe = side === "supplier" ? " נותרה חתימתכם על ההסכם — אפשר לחתום כבר עכשיו בכפתור ״חתימה על ההסכם״. הגשת דרישות תשלום תיפתח כשכל הצדדים יחתמו."
          : side === "company" ? " נותרה חתימת החברה על ההסכם — נעדכן אתכם כשהחשבון יהיה פעיל. הגשת דרישות תשלום תיפתח לאחר החתימה." : "";
        const agreementEn = side === "supplier" ? " Your signature on the agreement is still needed — you can sign now with the “Sign the agreement” button. Submitting payment requests opens once every party has signed."
          : side === "company" ? " The company still has to sign the agreement — we will let you know when your account is active. Submitting payment requests opens after that signature." : "";
        const portalHe = side ? "בפורטל תראו את הפרויקטים, הסכומים והתשלומים שלכם." : "בפורטל תראו את הפרויקטים, הסכומים והתשלומים שלכם ותוכלו להגיש דרישות תשלום.";
        const portalEn = side ? "In the portal you can see projects, amounts and payments." : "In the portal you can see projects, amounts and payments and submit payment requests.";
        await sendMail(ctx.org.id, s.email, `ברוכים הבאים ל־${ctx.org.name} · Welcome to ${ctx.org.nameEn || ctx.org.name}`,
          `<p>שלום ${esc(s.name)},</p><p>החשבון שלכם אושר. מספר הספק: <b>${s.number}</b>.${agreementHe} ${portalHe}</p><p>Your supplier account was approved. Supplier number <b>${s.number}</b>.${agreementEn} ${portalEn}</p>${supSigner ? btn(appUrl("/sign/" + supSigner.token), "חתימה על ההסכם · Sign the agreement") : ""}${btn(link, "כניסה לפורטל · Open portal")}`, "supplier_welcome");
      }
      await audit(ctx, { action: "supplier.approved", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: "review" }, after: { status: to, portal: true, reason } });
      if (s.ownerId && s.ownerId !== ctx.user.id) await notify([s.ownerId], { kind: "system", title: `הספק ${s.name} אושר`, titleEn: `Supplier ${s.name} approved`, body: `${s.number} · ${label(SUPPLIER_STATUS, to, "he")}`, bodyEn: `${s.number} · ${label(SUPPLIER_STATUS, to, "en")}`, link: `/suppliers/${s.id}` });
      return { ok: true, message: (side === "supplier" ? L(`${s.number} אושר · ממתין לחתימת הספק על ההסכם`, `${s.number} approved · awaiting the supplier's signature on the agreement`)
        : side === "company" ? L(`${s.number} אושר · ממתין לחתימת החברה על ההסכם`, `${s.number} approved · awaiting the company's signature on the agreement`)
        : L(`${s.number} אושר · מייל ברוכים הבאים נשלח`, `${s.number} approved · welcome email sent`)) + contractNote };
    }

    if (decision === "changes") {
      if (reason.length < 3) return { ok: false, fieldErrors: { reason: L("נדרש פירוט מה להשלים", "Describe what to complete") }, error: L("נדרש פירוט מה להשלים", "Describe what to complete") };
      if (!inv) return { ok: false, error: L("לא נמצאה הזמנת קליטה לספק — שלחו בקשת מסמכים", "No onboarding invitation for this supplier — send a document request instead") };
      const expiresAt = !inv.expiresAt || inv.expiresAt < new Date(Date.now() + 7 * 86400000) ? new Date(Date.now() + 14 * 86400000) : inv.expiresAt;
      await db.invitation.update({ where: { id: inv.id }, data: { status: "opened", expiresAt, submittedAt: null } });
      await db.supplier.update({ where: { id: s.id }, data: { status: "missing", statusNote: reason } });
      const link = appUrl(`/onboard/${inv.token}`);
      if (inv.email) await sendMail(ctx.org.id, inv.email, `נדרשת השלמה בשאלון הקליטה · Please complete your onboarding`,
        `<p>שלום ${s.name},</p><p>עברנו על הפרטים ששלחתם. נבקש להשלים:</p><blockquote style="border-inline-start:3px solid #7aa6d0;margin:0;padding:4px 12px">${escapeHtml(reason)}</blockquote><p>הפרטים שמילאתם נשמרו — אפשר להמשיך מאותו קישור.</p><p>We reviewed your details and need a few corrections (above). Your answers are saved — continue from the same link.</p>${btn(link, "השלמת הפרטים · Complete details")}`, "supplier_changes");
      await audit(ctx, { action: "supplier.returned", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: "review" }, after: { status: "missing", reason } });
      return { ok: true, message: L("הוחזר לספק להשלמה · נשלח מייל עם קישור לשאלון", "Returned to supplier · email with the form link sent") };
    }

    if (decision === "reject") {
      if (reason.length < 3) return { ok: false, fieldErrors: { reason: L("נדרשת סיבה", "Reason required") }, error: L("נדרשת סיבת דחייה", "A rejection reason is required") };
      await db.supplier.update({ where: { id: s.id }, data: { status: "archived", statusNote: reason, portalEnabled: false } });
      if (inv) await db.invitation.update({ where: { id: inv.id }, data: { status: "cancelled" } });
      if (s.email) await sendMail(ctx.org.id, s.email, `עדכון לגבי בקשת ההצטרפות · Update on your supplier application`,
        `<p>שלום ${s.name},</p><p>לאחר בדיקה, בקשת ההצטרפות כספק של ${ctx.org.name} לא אושרה בשלב זה.</p><p>After review, your supplier application to ${ctx.org.nameEn || ctx.org.name} was not approved at this time.</p>`, "supplier_rejected");
      await audit(ctx, { action: "supplier.rejected", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: "review" }, after: { status: "archived", reason } });
      return { ok: true, message: L(`הבקשה נדחתה · ${s.name} הועבר לארכיון`, `Application rejected · ${s.name} archived`) };
    }
    return { ok: false, error: "unknown decision" };
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ───────── edit details ─────────
export async function updateSupplierAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L, locale } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const fe: Record<string, string> = {};
    const entityType = str(fd, "entityType");
    const legalId = str(fd, "legalId"), email = str(fd, "email").toLowerCase(), phone = str(fd, "phone");
    if (!str(fd, "name")) fe.name = L("שדה חובה", "Required");
    if (entityType && !ENTITY_TYPES[entityType]) fe.entityType = L("לא תקין", "Invalid");
    if (legalId && entityType !== "foreign" && legalId !== s.legalId && !israeliIdValid(legalId)) fe.legalId = L("מספר לא תקין (ספרת ביקורת)", "Invalid number (check digit)");
    if (email && !emailValid(email)) fe.email = L("אימייל לא תקין", "Invalid email");
    if (phone && !phoneValid(phone)) fe.phone = L("טלפון לא תקין", "Invalid phone");
    const terms = numv(fd, "paymentTerms"), wh = numv(fd, "withholdingRate");
    if (isNaN(terms) || terms < 0 || terms > 180) fe.paymentTerms = L("0–180 ימים", "0–180 days");
    if (isNaN(wh) || wh < 0 || wh > 50) fe.withholdingRate = L("0–50", "0–50");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields") };
    const dups = await findDuplicates(ctx.org.id, { legalId: legalId !== s.legalId ? legalId : null, email: email !== s.email ? email : null }, s.id);
    if (dups.length) return { ok: false, error: L("ספק קיים: ", "Supplier exists: ") + dupMessage(dups, locale), data: { duplicates: dups } };
    const owner = str(fd, "ownerId") ? await db.user.findFirst({ where: { id: str(fd, "ownerId"), organizationId: ctx.org.id } }) : null;
    const cat = str(fd, "category"), dept = str(fd, "department");
    const next = {
      name: str(fd, "name"), legalId: legalId || null, entityType: entityType || null, category: CATEGORIES.some((c) => c[0] === cat) ? cat : null, department: DEPARTMENTS.some((c) => c[0] === dept) ? dept : null,
      ownerId: owner?.id ?? null, email: email || null, phone: phone || null, address: str(fd, "address") || null, contactName: str(fd, "contactName") || null,
      currency: ["ILS", "USD", "EUR"].includes(str(fd, "currency")) ? str(fd, "currency") : s.currency, paymentTerms: terms, withholdingRate: wh,
      withholdingUntil: dateOrNull(fd, "withholdingUntil"), taxFileNo: str(fd, "taxFileNo") || null,
    };
    const d = diff(s as unknown as Record<string, unknown>, next);
    if (!d.changed) return { ok: true, message: L("לא בוצעו שינויים", "No changes") };
    await db.supplier.update({ where: { id: s.id }, data: next });
    await audit(ctx, { action: "supplier.updated", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: d.before, after: d.after });
    // a changed main e-mail moves portal access: the previous address is told, so an unauthorised change is noticed
    if (s.email && (email || null) !== s.email)
      await sendMail(ctx.org.id, s.email, `כתובת המייל של חשבון הספק שונתה · E-mail changed (${s.number})`,
        `<p>כתובת המייל של חשבון הספק שלכם אצל ${esc(ctx.org.name)} שונתה ל־${esc(email || "—")}. אם השינוי אינו מוכר לכם, פנו אלינו מיד.</p><p dir="ltr">The e-mail of your supplier account with ${esc(ctx.org.name)} was changed to ${esc(email || "—")}. If you do not recognise this change, contact us immediately.</p>`, "supplier-email-changed");
    return { ok: true, message: L(`פרטי ${s.number} עודכנו`, `${s.number} updated`) };
  });
}

// ───────── contacts ─────────
export async function saveContactAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const name = str(fd, "name"), email = str(fd, "email").toLowerCase(), phone = str(fd, "phone");
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שדה חובה", "Required");
    if (email && !emailValid(email)) fe.email = L("אימייל לא תקין", "Invalid email");
    if (phone && !phoneValid(phone)) fe.phone = L("טלפון לא תקין", "Invalid phone");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות", "Fix the fields") };
    const data = { name, role: str(fd, "role") || null, email: email || null, phone: phone || null, isPrimary: bool(fd, "isPrimary"), notify: bool(fd, "notify") };
    const cid = str(fd, "contactId");
    if (data.isPrimary) await db.supplierContact.updateMany({ where: { supplierId: s.id }, data: { isPrimary: false } });
    if (cid) {
      const c = await db.supplierContact.findFirst({ where: { id: cid, supplierId: s.id } });
      if (!c) return { ok: false, error: L("איש הקשר לא נמצא", "Contact not found") };
      await db.supplierContact.update({ where: { id: c.id }, data });
      const d = diff(c as unknown as Record<string, unknown>, data);
      await audit(ctx, { action: "supplier.contact_updated", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: d.before, after: d.after });
    } else {
      await db.supplierContact.create({ data: { ...data, supplierId: s.id } });
      await audit(ctx, { action: "supplier.contact_added", entityType: "Supplier", entityId: s.id, entityLabel: s.number, after: data });
      // a new address can sign in to the supplier portal: tell the address already on file, so a rogue addition is noticed
      if (data.email && s.email && s.email.toLowerCase() !== data.email)
        await sendMail(ctx.org.id, s.email, `איש קשר חדש נוסף לחשבון הספק · New contact added (${s.number})`,
          `<p>${esc(data.name)} (${esc(data.email)}) נוסף/ה כאיש קשר לחשבון הספק שלכם אצל ${esc(ctx.org.name)}. אם השינוי אינו מוכר לכם, פנו אלינו מיד.</p><p dir="ltr">${esc(data.name)} (${esc(data.email)}) was added as a contact on your supplier account with ${esc(ctx.org.name)}. If you do not recognise this change, contact us immediately.</p>`, "contact-added");
    }
    // keep the supplier's headline contact in step with the primary contact
    const prim = await db.supplierContact.findFirst({ where: { supplierId: s.id, isPrimary: true } });
    if (prim && prim.name !== s.contactName) await db.supplier.update({ where: { id: s.id }, data: { contactName: prim.name } });
    return { ok: true, message: L("איש הקשר נשמר", "Contact saved") };
  });
}

export async function deleteContactAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const c = await db.supplierContact.findFirst({ where: { id: str(fd, "contactId"), supplierId: s.id } });
    if (!c) return { ok: false, error: L("איש הקשר לא נמצא", "Contact not found") };
    await db.supplierContact.delete({ where: { id: c.id } });
    await audit(ctx, { action: "supplier.contact_removed", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { name: c.name, email: c.email } });
    return { ok: true, message: L("איש הקשר הוסר", "Contact removed") };
  });
}

// ───────── bank change (dual control: entered here, verified in Exceptions by another user) ─────────
export async function bankChangeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction("editBank");
    const { L, locale } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    if (["archived"].includes(s.status)) return { ok: false, error: L("ספק בארכיון", "Supplier archived") };
    if (!recentlyAuthed(ctx)) {
      const pw = str(fd, "password");
      if (!pw) return { ok: false, fieldErrors: { password: L("נדרשת סיסמה לאימות מחדש", "Password required to re-authenticate") }, error: L("שינוי בנק מחייב אימות מחדש", "Bank change requires re-authentication") };
      if (await tooManyFailures("auth.reauth_failed", { actorId: ctx.user.id })) return { ok: false, error: L("יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.", "Too many attempts. Try again in 15 minutes.") };
      if (!(await verifyPassword(ctx.user.email, pw))) {
        await audit(ctx, { action: "auth.reauth_failed", entityType: "User", entityId: ctx.user.id, entityLabel: ctx.user.email });
        return { ok: false, fieldErrors: { password: L("סיסמה שגויה", "Wrong password") }, error: L("סיסמה שגויה", "Wrong password") };
      }
      await db.session.update({ where: { id: ctx.session.id }, data: { reauthAt: new Date() } });
    }
    const foreign = s.entityType === "foreign" || !!str(fd, "iban");
    const bankName = str(fd, "bankName"), branch = str(fd, "branch"), acct = str(fd, "accountNumber").replace(/\s/g, ""), iban = str(fd, "iban").replace(/\s/g, "").toUpperCase(), holder = str(fd, "holderName");
    const fe: Record<string, string> = {};
    if (!bankName) fe.bankName = L("שדה חובה", "Required");
    if (!holder) fe.holderName = L("שדה חובה", "Required");
    if (foreign) { if (iban.length < 8) fe.iban = L("IBAN / מספר חשבון לא תקין", "Invalid IBAN / account"); }
    else {
      if (!/^\d{2,4}$/.test(branch)) fe.branch = L("סניף: 2–4 ספרות", "Branch: 2–4 digits");
      if (!/^\d{4,12}$/.test(acct)) fe.accountNumber = L("חשבון: 4–12 ספרות", "Account: 4–12 digits");
    }
    if (!str(fd, "reason")) fe.reason = L("נדרשת סיבה / מקור הבקשה", "Reason / source of the request required");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות", "Fix the fields") };
    if (await db.bankAccount.count({ where: { supplierId: s.id, status: "pending" } })) return { ok: false, error: L("כבר ממתין שינוי חשבון בנק לספק זה — יש לאמת או לדחות אותו לפני הזנת שינוי נוסף", "A bank change is already pending for this supplier — verify or reject it before entering another") };
    const dups = await findDuplicates(ctx.org.id, { accountNumber: foreign ? null : acct, branch, iban: foreign ? iban : null }, s.id);
    if (dups.length) return { ok: false, error: L("החשבון רשום לספק אחר: ", "Account belongs to another supplier: ") + dupMessage(dups, locale), data: { duplicates: dups } };
    let documentId: string | null = null;
    const f = fileFrom(fd, "file");
    if (f) {
      const saved = await saveUpload(f, "docs");
      const doc = await db.document.create({ data: { organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "DOC"), supplierId: s.id, type: "bank_ownership", name: saved.name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, status: "pending", uploadedBy: ctx.user.name } });
      documentId = doc.id;
    }
    const prev = await db.bankAccount.findFirst({ where: { supplierId: s.id, status: "active" } });
    const bnkCode = await nextNumber(ctx.org.id, "BNK");
    // Re-check inside a transaction (serialized by the write queue) so parallel posts cannot open two pending changes.
    const b = await db.$transaction(async (tx) => {
      if (await tx.bankAccount.count({ where: { supplierId: s.id, status: "pending" } })) throw new Error(L("כבר ממתין שינוי חשבון בנק לספק זה — יש לאמת או לדחות אותו קודם", "A bank change is already pending for this supplier — verify or reject it first"));
      return tx.bankAccount.create({
      data: {
        supplierId: s.id, code: bnkCode, bankName: bankNameOf(bankName) || bankName, bankCode: str(fd, "bankCode") || bankCodeOf(bankName),
        branch: foreign ? null : branch, accountNumber: foreign ? iban : acct, iban: foreign ? iban : null, swift: str(fd, "swift").toUpperCase() || null,
        holderName: holder, currency: s.currency, status: "pending", enteredBy: ctx.user.id, enteredByName: ctx.user.name, documentId,
      },
      });
    });
    const nameMismatch = holder.replace(/[^\p{L}\p{N}]/gu, "") !== s.name.replace(/[^\p{L}\p{N}]/gu, "");
    const ex = await openException({
      orgId: ctx.org.id, type: "bank_change", severity: "high", title: `שינוי פרטי בנק · ${s.name}`, titleEn: `Bank details change · ${s.name}`,
      detail: `${prev ? `${prev.bankName} ••••${prev.accountNumber.slice(-4)} ← ` : ""}${b.bankName} ${b.branch ?? ""} ••••${b.accountNumber.slice(-4)} · הוזן על ידי ${ctx.user.name} · סיבה: ${str(fd, "reason")}${nameMismatch ? " · שם בעל החשבון שונה משם הספק" : ""}`,
      detailEn: `${prev ? `${prev.bankName} ••••${prev.accountNumber.slice(-4)} → ` : ""}${b.bankName} ${b.branch ?? ""} ••••${b.accountNumber.slice(-4)} · entered by ${ctx.user.name} · reason: ${str(fd, "reason")}${nameMismatch ? " · account holder name differs from the supplier name" : ""}`,
      supplierId: s.id, bankAccountId: b.id,
    });
    await audit(ctx, { action: "bank.requested", entityType: "BankAccount", entityId: b.id, entityLabel: `${s.number} · ${b.code}`, before: prev ? { bank: prev.bankName, last4: prev.accountNumber.slice(-4) } : null, after: { bank: b.bankName, branch: b.branch, last4: b.accountNumber.slice(-4), status: "pending", exception: ex.number, reason: str(fd, "reason") } });
    return { ok: true, message: L(`החשבון נשמר כממתין לאימות · ${ex.number} נפתחה לאימות על ידי משתמש אחר`, `Saved as pending · ${ex.number} opened for verification by another user`) };
  });
}

// ───────── documents ─────────
async function sniff(f: File) {
  const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  const s = String.fromCharCode(...head);
  if (f.type === "application/pdf") return s.startsWith("%PDF");
  if (f.type === "image/png") return head[0] === 0x89 && s.slice(1, 4) === "PNG";
  if (f.type === "image/jpeg" || f.type === "image/jpg") return head[0] === 0xff && head[1] === 0xd8;
  return true;
}

export async function uploadDocAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const f = fileFrom(fd, "file");
    if (!f) return { ok: false, fieldErrors: { file: L("יש לבחור קובץ", "Choose a file") }, error: L("יש לבחור קובץ", "Choose a file") };
    if (!(await sniff(f))) return { ok: false, fieldErrors: { file: L("הקובץ פגום או אינו תואם לסוגו", "The file is corrupt or doesn't match its type") }, error: L("קובץ פגום", "Corrupt file") };
    const validUntil = dateOrNull(fd, "validUntil");
    const replaceId = str(fd, "replaceId");
    const saved = await saveUpload(f, "docs");
    if (replaceId) {
      const old = await db.document.findFirst({ where: { id: replaceId, supplierId: s.id, organizationId: ctx.org.id } });
      if (!old) return { ok: false, error: L("המסמך לא נמצא", "Document not found") };
      const vu = validUntil ?? old.validUntil;
      await db.document.update({ where: { id: old.id }, data: { filePath: saved.path, name: saved.name, mime: saved.mime, size: saved.size, sha256: saved.sha256, validUntil: vu, version: old.version + 1, status: docState({ validUntil: vu, status: "valid" }), uploadedBy: ctx.user.name } });
      await audit(ctx, { action: "document.replaced", entityType: "Document", entityId: old.id, entityLabel: `${s.number} · ${old.code}`, before: { version: old.version, file: old.name, validUntil: old.validUntil }, after: { version: old.version + 1, file: saved.name, validUntil: vu } });
      return { ok: true, message: L(`${old.code} עודכן לגרסה ${old.version + 1}`, `${old.code} updated to version ${old.version + 1}`) };
    }
    const type = str(fd, "type");
    if (!DOC_TYPES[type]) return { ok: false, fieldErrors: { type: L("יש לבחור סוג", "Choose a type") }, error: L("יש לבחור סוג מסמך", "Choose a document type") };
    const code = await nextNumber(ctx.org.id, "DOC");
    // a new version of a required document takes the "required" flag over from the versions it replaces
    const prevRequired = await db.document.findMany({ where: { supplierId: s.id, type, required: true, status: { notIn: ["pending", "rejected"] } }, select: { id: true } });
    const doc = await db.document.create({
      data: { organizationId: ctx.org.id, code, supplierId: s.id, type, name: str(fd, "name") || `${DOC_TYPES[type][0]}${validUntil ? ` · ${validUntil.getFullYear()}` : ""}`, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, validUntil, required: bool(fd, "required") || prevRequired.length > 0, status: docState({ validUntil, status: "valid" }), uploadedBy: ctx.user.name },
    });
    if (prevRequired.length) await db.document.updateMany({ where: { id: { in: prevRequired.map((d) => d.id) } }, data: { required: false } });
    await audit(ctx, { action: "document.uploaded", entityType: "Document", entityId: doc.id, entityLabel: `${s.number} · ${code}`, after: { type, validUntil, required: doc.required } });
    await db.documentRequest.updateMany({ where: { organizationId: ctx.org.id, supplierId: s.id, type, status: "pending" }, data: { status: "fulfilled", documentId: doc.id } });
    // onboarding was waiting for documents: once every required one is on file the supplier moves on to review
    if (s.status === "missing") {
      const inv = await db.invitation.findFirst({ where: { supplierId: s.id }, orderBy: { createdAt: "desc" } });
      const need = j<string[]>(inv?.requiredDocs, []);
      const have = await db.document.findMany({ where: { supplierId: s.id, status: { not: "rejected" } }, select: { type: true } });
      if (need.every((t) => have.some((d) => d.type === t))) {
        await db.supplier.update({ where: { id: s.id }, data: { status: "review", statusNote: null } });
        if (inv && inv.status !== "approved") await db.invitation.update({ where: { id: inv.id }, data: { status: "submitted", submittedAt: inv.submittedAt ?? new Date() } });
        await audit(ctx, { action: "supplier.status", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: "missing" }, after: { status: "review", reason: "all required documents received" } });
        return { ok: true, message: L(`${code} הועלה · כל המסמכים התקבלו, הספק עבר לבדיקה`, `${code} uploaded · all documents received, supplier moved to review`) };
      }
    }
    return { ok: true, message: L(`${code} הועלה`, `${code} uploaded`) };
  });
}

/** Approve or reject a certificate the supplier uploaded from the portal. Until approved it does not replace the previous one. */
export async function reviewDocAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const d = await db.document.findFirst({ where: { id: str(fd, "docId"), supplierId: s.id, organizationId: ctx.org.id } });
    if (!d) return { ok: false, error: L("המסמך לא נמצא", "Document not found") };
    if (d.status !== "pending") return { ok: false, error: L("המסמך אינו ממתין לבדיקה", "This document is not pending review") };
    const ok = str(fd, "decision") === "approve";
    const reason = str(fd, "reason");
    if (!ok && reason.length < 3) return { ok: false, fieldErrors: { reason: L("נימוק חובה", "A reason is required") }, error: L("נימוק חובה לדחייה", "A reason is required to reject") };
    if (ok) {
      // only now does it supersede earlier versions of the same type: it takes over their "required" flag (so the new
      // version keeps gating payments and expiry reminders), and the older versions stop gating
      const inherits = (await db.document.count({ where: { supplierId: s.id, type: d.type, id: { not: d.id }, required: true } })) > 0;
      await db.$transaction([
        db.document.update({ where: { id: d.id }, data: { status: docState({ validUntil: d.validUntil, status: "valid" }), required: d.required || inherits } }),
        db.document.updateMany({ where: { supplierId: s.id, type: d.type, id: { not: d.id }, required: true }, data: { required: false } }),
      ]);
    } else {
      await db.document.update({ where: { id: d.id }, data: { status: "rejected", required: false } });
      if (s.email) await sendMail(ctx.org.id, s.email, `המסמך שהעליתם נדחה · Document rejected (${s.number})`, `<p>${esc(d.name)}: ${esc(reason)}</p><p>נא להעלות מסמך תקין באזור האישי. · Please upload a valid document in your portal.</p>${btn(appUrl("/portal"), "לאזור האישי · Open portal")}`, "doc-rejected");
    }
    await audit(ctx, { action: ok ? "document.approved" : "document.rejected", entityType: "Document", entityId: d.id, entityLabel: `${s.number} · ${d.code}`, before: { status: "pending" }, after: { status: ok ? "valid" : "rejected", reason: reason || undefined } });
    return { ok: true, message: ok ? L(`${d.code} אושר`, `${d.code} approved`) : L(`${d.code} נדחה והספק עודכן`, `${d.code} rejected and the supplier was notified`) };
  });
}

export async function toggleRequiredAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const d = await db.document.findFirst({ where: { id: str(fd, "docId"), organizationId: ctx.org.id, supplierId: str(fd, "id") } });
    if (!d) return { ok: false, error: L("המסמך לא נמצא", "Document not found") };
    await db.document.update({ where: { id: d.id }, data: { required: !d.required } });
    await audit(ctx, { action: "document.required", entityType: "Document", entityId: d.id, entityLabel: d.code, before: { required: d.required }, after: { required: !d.required } });
    return { ok: true, message: !d.required ? L("סומן כמסמך חובה", "Marked as required") : L("המסמך אינו חובה עוד", "No longer required") };
  });
}

export async function requestDocAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!canEdit(ctx, "suppliers") && !canEdit(ctx, "receipts")) deny(L);
    const s = await loadSupplier(ctx, str(fd, "id"));
    const type = str(fd, "type");
    if (!DOC_TYPES[type]) return { ok: false, fieldErrors: { type: L("יש לבחור סוג", "Choose a type") }, error: L("יש לבחור סוג מסמך", "Choose a document type") };
    if (!s.email) return { ok: false, error: L("לספק אין אימייל — עדכנו פרטי קשר", "Supplier has no email — update contact details") };
    const paymentId = str(fd, "paymentId") || null;
    if (paymentId && !(await db.payment.findFirst({ where: { id: paymentId, organizationId: ctx.org.id, request: { supplierId: s.id } } }))) return { ok: false, error: "payment not found" };
    const r = await createDocRequest({ orgId: ctx.org.id, supplier: s, type, period: str(fd, "period") || null, note: str(fd, "note") || null, paymentId, createdById: ctx.user.id });
    await audit(ctx, { action: "document.requested", entityType: "Supplier", entityId: s.id, entityLabel: s.number, after: { type, period: r.period, paymentId } });
    return { ok: true, message: L(`בקשה נשלחה ל־${s.email}`, `Request sent to ${s.email}`) };
  });
}

export async function remindDocRequestAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!canEdit(ctx, "suppliers") && !canEdit(ctx, "receipts")) deny(L);
    const r = await db.documentRequest.findFirst({ where: { id: str(fd, "reqId"), organizationId: ctx.org.id, status: "pending" }, include: { supplier: true } });
    if (!r || !r.supplier.email) return { ok: false, error: L("הבקשה לא נמצאה", "Request not found") };
    const dt = DOC_TYPES[r.type] ?? [r.type, r.type];
    const link = appUrl(`/upload/${r.token}`);
    await sendMail(ctx.org.id, r.supplier.email, `תזכורת: ${dt[0]} · Reminder: ${dt[1]}`, `<p>שלום ${r.supplier.name},</p><p>תזכורת להעלאת ${dt[0]}${r.period ? ` לתקופה ${r.period}` : ""}.</p><p>Reminder to upload: ${dt[1]}.</p>${btn(link, "העלאה · Upload")}`, "doc_request_reminder");
    await db.documentRequest.update({ where: { id: r.id }, data: { reminders: { increment: 1 }, lastReminderAt: new Date() } });
    await audit(ctx, { action: "document.reminded", entityType: "Supplier", entityId: r.supplierId, entityLabel: r.supplier.number, after: { type: r.type } });
    return { ok: true, message: L("תזכורת נשלחה", "Reminder sent") };
  });
}

// ───────── budgets ─────────
async function budgetCtx(L: LFn) {
  const ctx = await requireAction(null);
  if (!canEdit(ctx, "suppliers") && !can(ctx, "editBudget")) deny(L);
  return ctx;
}

export async function openBudgetAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { L } = await getI18n();
    const ctx = await budgetCtx(L);
    const s = await loadSupplier(ctx, str(fd, "id"));
    const project = str(fd, "project"), month = str(fd, "month"), amount = numv(fd, "amount"), clientId = str(fd, "clientId") || null;
    const fe: Record<string, string> = {};
    if (!project) fe.project = L("שדה חובה", "Required");
    if (!/^\d{4}-\d{2}$/.test(month)) fe.month = L("חודש לא תקין", "Invalid month");
    if (isNaN(amount) || amount <= 0) fe.amount = L("סכום חיובי", "Positive amount");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות", "Fix the fields") };
    if (clientId && !(await db.client.findFirst({ where: { id: clientId, organizationId: ctx.org.id } }))) return { ok: false, fieldErrors: { clientId: "?" }, error: L("לקוח לא נמצא", "Client not found") };
    const b = await db.supplierBudget.create({ data: { organizationId: ctx.org.id, supplierId: s.id, clientId, project, month, budget: amount, status: "open" } });
    await audit(ctx, { action: "budget.opened", entityType: "SupplierBudget", entityId: b.id, entityLabel: `${s.number} · ${project}`, after: { month, amount, clientId } });
    return { ok: true, message: L(`תקציב נפתח · ${project}`, `Budget opened · ${project}`) };
  });
}

export async function toggleBudgetAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { L } = await getI18n();
    const ctx = await budgetCtx(L);
    const b = await db.supplierBudget.findFirst({ where: { id: str(fd, "budgetId"), organizationId: ctx.org.id } });
    if (!b) return { ok: false, error: L("התקציב לא נמצא", "Budget not found") };
    const to = b.status === "open" ? "closed" : "open";
    await db.supplierBudget.update({ where: { id: b.id }, data: { status: to } });
    await audit(ctx, { action: to === "open" ? "budget.reopened" : "budget.closed", entityType: "SupplierBudget", entityId: b.id, entityLabel: b.project, before: { status: b.status }, after: { status: to } });
    return { ok: true, message: to === "open" ? L("התקציב נפתח מחדש", "Budget reopened") : L("התקציב נסגר להגשות", "Budget closed for submissions") };
  });
}

export async function budgetModeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { L } = await getI18n();
    const ctx = await budgetCtx(L);
    const s = await loadSupplier(ctx, str(fd, "id"));
    const mode = str(fd, "mode");
    if (!["system", "on", "off"].includes(mode)) return { ok: false, error: "bad mode" };
    await db.supplier.update({ where: { id: s.id }, data: { budgetMode: mode } });
    await audit(ctx, { action: "supplier.budget_mode", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { budgetMode: s.budgetMode }, after: { budgetMode: mode } });
    return { ok: true, message: L("בקרת התקציב עודכנה", "Budget control updated") };
  });
}

// ───────── contracts ─────────
export async function sendContractAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    if (!s.email) return { ok: false, error: L("לספק אין אימייל לשליחת ההסכם", "Supplier has no email to send the contract to") };
    if (["archived", "blocked"].includes(s.status)) return { ok: false, error: L("לא ניתן לשלוח הסכם לספק חסום / בארכיון", "Can't send a contract to a blocked / archived supplier") };
    const tpl = await db.contractTemplate.findFirst({ where: { id: str(fd, "templateId"), organizationId: ctx.org.id } });
    if (!tpl) return { ok: false, fieldErrors: { templateId: L("יש לבחור תבנית", "Choose a template") }, error: L("יש לבחור תבנית הסכם", "Choose a contract template") };
    if (prefillFields(tpl).some((f) => f.required !== false)) return { ok: false, error: L("לתבנית זו יש שדות שהשולח ממלא לפני השליחה — יש לשלוח ממסך החוזים", "This template has fields the sender fills in before sending — send it from the Contracts screen") };
    let res;
    try {
      res = await createContractFromTemplate({ orgId: ctx.org.id, supplierId: s.id, templateId: tpl.id, createdById: ctx.user.id, title: str(fd, "title") || tpl.name, value: str(fd, "value") || undefined, send: true });
    } catch (e) {
      return { ok: false, error: L("שירות החוזים אינו זמין כעת: ", "Contracts service unavailable: ") + (e instanceof Error ? e.message : String(e)) };
    }
    const c = await db.contract.findUnique({ where: { id: res.contractId } });
    await audit(ctx, { action: "contract.sent", entityType: "Contract", entityId: res.contractId, entityLabel: `${s.number} · ${c?.number ?? ""}`, after: { template: tpl.code, title: c?.title } });
    return { ok: true, message: L(`${c?.number ?? "ההסכם"} נשלח לחתימה ל־${s.email}`, `${c?.number ?? "Contract"} sent for signature to ${s.email}`) };
  });
}

// ───────── recurring commitments ─────────
export async function saveRecurringAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    const name = str(fd, "name"), amount = numv(fd, "amount"), day = numv(fd, "dayOfMonth"), start = str(fd, "startMonth"), end = str(fd, "endMonth");
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שדה חובה", "Required");
    if (isNaN(amount) || amount <= 0) fe.amount = L("סכום חיובי", "Positive amount");
    if (isNaN(day) || day < 1 || day > 28) fe.dayOfMonth = L("יום 1–28", "Day 1–28");
    if (!/^\d{4}-\d{2}$/.test(start)) fe.startMonth = L("חודש לא תקין", "Invalid month");
    if (end && (!/^\d{4}-\d{2}$/.test(end) || end < start)) fe.endMonth = L("חודש סיום לפני ההתחלה", "End before start");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות", "Fix the fields") };
    const data = { name, amount, currency: ["ILS", "USD", "EUR"].includes(str(fd, "currency")) ? str(fd, "currency") : s.currency, dayOfMonth: day, startMonth: start, endMonth: end || null, active: str(fd, "active") ? bool(fd, "active") : undefined as boolean | undefined };
    const rid = str(fd, "recId");
    if (rid) {
      const r = await db.recurringCommitment.findFirst({ where: { id: rid, supplierId: s.id, organizationId: ctx.org.id } });
      if (!r) return { ok: false, error: L("לא נמצא", "Not found") };
      await db.recurringCommitment.update({ where: { id: r.id }, data });
      const d = diff(r as unknown as Record<string, unknown>, data);
      await audit(ctx, { action: "recurring.updated", entityType: "RecurringCommitment", entityId: r.id, entityLabel: `${s.number} · ${name}`, before: d.before, after: d.after });
    } else {
      const r = await db.recurringCommitment.create({ data: { ...data, organizationId: ctx.org.id, supplierId: s.id } });
      await audit(ctx, { action: "recurring.created", entityType: "RecurringCommitment", entityId: r.id, entityLabel: `${s.number} · ${name}`, after: data });
    }
    return { ok: true, message: L("ההתחייבות נשמרה", "Commitment saved") };
  });
}

export async function recurringOpAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const r = await db.recurringCommitment.findFirst({ where: { id: str(fd, "recId"), organizationId: ctx.org.id, supplierId: str(fd, "id") } });
    if (!r) return { ok: false, error: L("לא נמצא", "Not found") };
    if (str(fd, "op") === "delete") {
      await db.recurringCommitment.delete({ where: { id: r.id } });
      await audit(ctx, { action: "recurring.deleted", entityType: "RecurringCommitment", entityId: r.id, entityLabel: r.name, before: { name: r.name, amount: r.amount } });
      return { ok: true, message: L("ההתחייבות נמחקה", "Commitment deleted") };
    }
    await db.recurringCommitment.update({ where: { id: r.id }, data: { active: !r.active } });
    await audit(ctx, { action: "recurring.updated", entityType: "RecurringCommitment", entityId: r.id, entityLabel: r.name, before: { active: r.active }, after: { active: !r.active } });
    return { ok: true, message: r.active ? L("ההתחייבות הושהתה", "Commitment paused") : L("ההתחייבות הופעלה", "Commitment activated") };
  });
}

// ───────── notes & portal ─────────
export async function addNoteAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (ctx.screens.suppliers === "none" || ctx.role === "viewer") deny(L);
    const s = await loadSupplier(ctx, str(fd, "id"));
    const text = str(fd, "text");
    if (!text) return { ok: false, fieldErrors: { text: L("ההערה ריקה", "Empty note") }, error: L("ההערה ריקה", "Empty note") };
    const m = await db.message.create({ data: { organizationId: ctx.org.id, entityType: "supplier", entityId: s.id, channel: "internal", authorName: ctx.user.name, authorUserId: ctx.user.id, text: text.slice(0, 4000) } });
    await audit(ctx, { action: "supplier.note", entityType: "Supplier", entityId: s.id, entityLabel: s.number, after: { messageId: m.id } });
    return { ok: true, message: L("ההערה נשמרה · פנימית בלבד", "Note saved · internal only") };
  });
}

export async function portalAccessAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const s = await loadSupplier(ctx, str(fd, "id"));
    if (!["active", "hold", "signature"].includes(s.status)) return { ok: false, error: L("גישה לפורטל נפתחת רק לספק מאושר", "Portal access is for approved suppliers only") };
    if (!s.email) return { ok: false, error: L("לספק אין אימייל", "Supplier has no email") };
    if (!s.portalEnabled) await db.supplier.update({ where: { id: s.id }, data: { portalEnabled: true } });
    await sendPortalAccessMail(ctx, s);
    return { ok: true, message: L(`מייל גישה לפורטל נשלח ל־${s.email}`, `Portal access email sent to ${s.email}`) };
  });
}

