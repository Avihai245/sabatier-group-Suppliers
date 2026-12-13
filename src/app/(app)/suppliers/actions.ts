"use server";
// Suppliers module — list-level actions, manual create, invitations, CSV import.
import { db, j } from "@/lib/db";
import { requireAction, can, type Ctx } from "@/lib/auth";
import { run, str, numv, bool, dateOrNull, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { nextNumber } from "@/lib/numbering";
import { sendMail, appUrl, btn } from "@/lib/mail";
import { openException } from "@/lib/engine/requests";
import { getI18n } from "@/i18n";
import { CATEGORIES, DEPARTMENTS, DOC_TYPES, ENTITY_TYPES } from "@/lib/status";
import { emailValid, israeliIdValid, phoneValid, bankCodeOf, bankNameOf } from "./_lib/form";
import { findDuplicates, dupMessage, createDocRequest, type DupHit } from "./_lib/server";
import { createInvitation, sendPortalAccessMail, type InviteBase } from "./_lib/contract";

const CAT_KEYS = CATEGORIES.map((c) => c[0]);
const DEPT_KEYS = DEPARTMENTS.map((c) => c[0]);

async function ownerOk(ctx: Ctx, id: string | null | undefined) {
  if (!id) return null;
  const u = await db.user.findFirst({ where: { id, organizationId: ctx.org.id } });
  return u ? u.id : null;
}

// ───────── saved views ─────────
export async function saveViewAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    const name = str(fd, "name");
    if (!name) return { ok: false, fieldErrors: { name: L("נדרש שם", "Name required") }, error: L("נדרש שם לתצוגה", "View name required") };
    const params: Record<string, string> = {};
    for (const k of ["view", "cat", "q", "owner", "sort", "dir"]) { const v = str(fd, k); if (v) params[k] = v; }
    const same = await db.savedView.findFirst({ where: { organizationId: ctx.org.id, userId: ctx.user.id, screen: "suppliers", name: name.slice(0, 60) } });
    const v = same
      ? await db.savedView.update({ where: { id: same.id }, data: { params: JSON.stringify(params) } })
      : await db.savedView.create({ data: { organizationId: ctx.org.id, userId: ctx.user.id, screen: "suppliers", name: name.slice(0, 60), params: JSON.stringify(params) } });
    await audit(ctx, { action: "view.saved", entityType: "SavedView", entityId: v.id, entityLabel: v.name, after: params });
    return { ok: true, message: L(`התצוגה ״${v.name}״ נשמרה`, `View “${v.name}” saved`) };
  });
}

export async function deleteViewAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    const v = await db.savedView.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id, userId: ctx.user.id } });
    if (!v) return { ok: false, error: L("התצוגה לא נמצאה", "View not found") };
    await db.savedView.delete({ where: { id: v.id } });
    await audit(ctx, { action: "view.deleted", entityType: "SavedView", entityId: v.id, entityLabel: v.name });
    return { ok: true, message: L("התצוגה נמחקה", "View deleted") };
  });
}

// ───────── bulk actions ─────────
function ids(fd: FormData) {
  return j<string[]>(str(fd, "ids"), []).filter((x) => typeof x === "string").slice(0, 1000);
}

export async function bulkRequestDocsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const type = str(fd, "type");
    if (!DOC_TYPES[type]) return { ok: false, fieldErrors: { type: L("יש לבחור סוג מסמך", "Choose a document type") }, error: L("יש לבחור סוג מסמך", "Choose a document type") };
    const period = str(fd, "period") || null;
    const note = str(fd, "note") || null;
    const sups = await db.supplier.findMany({ where: { id: { in: ids(fd) }, organizationId: ctx.org.id } });
    if (!sups.length) return { ok: false, error: L("לא נבחרו ספקים", "No suppliers selected") };
    let sent = 0;
    const noEmail: string[] = [];
    for (const s of sups) {
      const r = await createDocRequest({ orgId: ctx.org.id, supplier: s, type, period, note, createdById: ctx.user.id });
      if (s.email) sent++; else noEmail.push(s.number);
      await audit(ctx, { action: "document.requested", entityType: "Supplier", entityId: s.id, entityLabel: s.number, after: { type, period, requestId: r.id } });
    }
    return { ok: true, message: L(`נשלחו ${sent} בקשות מסמך`, `${sent} document requests sent`) + (noEmail.length ? L(` · ללא אימייל: ${noEmail.join(", ")}`, ` · no email: ${noEmail.join(", ")}`) : "") };
  });
}

export async function bulkAssignOwnerAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const owner = await ownerOk(ctx, str(fd, "ownerId"));
    if (!owner) return { ok: false, fieldErrors: { ownerId: L("יש לבחור Owner", "Choose an owner") }, error: L("יש לבחור Owner", "Choose an owner") };
    const sups = await db.supplier.findMany({ where: { id: { in: ids(fd) }, organizationId: ctx.org.id } });
    for (const s of sups) {
      if (s.ownerId === owner) continue;
      await db.supplier.update({ where: { id: s.id }, data: { ownerId: owner } });
      await audit(ctx, { action: "supplier.updated", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { ownerId: s.ownerId }, after: { ownerId: owner } });
    }
    const u = await db.user.findUnique({ where: { id: owner } });
    return { ok: true, message: L(`${sups.length} ספקים שויכו ל־${u?.name}`, `${sups.length} suppliers assigned to ${u?.name}`) };
  });
}

// ───────── manual create ─────────
export async function createSupplierAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L, locale } = await getI18n();
    const fe: Record<string, string> = {};
    const name = str(fd, "name");
    const legalId = str(fd, "legalId");
    const entityType = str(fd, "entityType") || "company";
    const email = str(fd, "email").toLowerCase();
    const phone = str(fd, "phone");
    const sendPortal = bool(fd, "sendPortal");
    const accountNumber = str(fd, "accountNumber"), iban = str(fd, "iban").replace(/\s/g, "").toUpperCase();
    const hasBank = !!(accountNumber || iban);
    // bank details are sensitive: only roles allowed to edit bank accounts may enter them (still pending + dual control)
    if (hasBank && !can(ctx, "editBank")) fe.accountNumber = L("אין לך הרשאה להזין פרטי בנק — השאירו ריק והספק ימלא בפורטל", "You may not enter bank details — leave empty and the supplier will fill them in the portal");
    if (!name) fe.name = L("שדה חובה", "Required");
    if (!ENTITY_TYPES[entityType]) fe.entityType = L("סוג ישות לא תקין", "Invalid entity type");
    if (legalId && entityType !== "foreign" && !israeliIdValid(legalId)) fe.legalId = L("מספר לא תקין (ספרת ביקורת)", "Invalid number (check digit)");
    if (!legalId && entityType !== "foreign") fe.legalId = L("נדרש ח.פ / ע.מ לספק ישראלי", "Company / dealer ID required for an Israeli supplier");
    if (email && !emailValid(email)) fe.email = L("כתובת אימייל לא תקינה", "Invalid email");
    if (sendPortal && !email) fe.email = L("נדרש אימייל כדי לשלוח גישה לפורטל", "Email required to send portal access");
    if (phone && !phoneValid(phone)) fe.phone = L("מספר טלפון לא תקין", "Invalid phone");
    const terms = numv(fd, "paymentTerms"), wh = numv(fd, "withholdingRate");
    if (isNaN(terms) || terms < 0 || terms > 180) fe.paymentTerms = L("ימים בין 0 ל־180", "0–180 days");
    if (!isNaN(wh) && (wh < 0 || wh > 50)) fe.withholdingRate = L("שיעור בין 0 ל־50", "Rate 0–50");
    if (hasBank) {
      if (!str(fd, "holderName")) fe.holderName = L("שם בעל החשבון חובה", "Account holder required");
      if (!str(fd, "bankName")) fe.bankName = L("שם הבנק חובה", "Bank required");
      if (accountNumber && !/^\d{3,12}$/.test(accountNumber)) fe.accountNumber = L("ספרות בלבד", "Digits only");
    }
    const cat = str(fd, "category"), dept = str(fd, "department");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields") };

    const dups = await findDuplicates(ctx.org.id, { legalId, email, accountNumber, branch: str(fd, "branch"), iban });
    if (dups.length) return dupResult(dups, locale, L);

    const owner = await ownerOk(ctx, str(fd, "ownerId"));
    const number = await nextNumber(ctx.org.id, "SUP");
    const s = await db.supplier.create({
      data: {
        organizationId: ctx.org.id, number, name, legalId: legalId || null, entityType, category: CAT_KEYS.includes(cat) ? cat : null, department: DEPT_KEYS.includes(dept) ? dept : null,
        ownerId: owner ?? ctx.user.id, status: "active", currency: str(fd, "currency") === "USD" ? "USD" : str(fd, "currency") === "EUR" ? "EUR" : "ILS",
        paymentTerms: terms, withholdingRate: isNaN(wh) ? 0 : wh, withholdingUntil: dateOrNull(fd, "withholdingUntil"), taxFileNo: str(fd, "taxFileNo") || null,
        email: email || null, phone: phone || null, address: str(fd, "address") || null, contactName: str(fd, "contactName") || null,
        since: new Date(), portalEnabled: sendPortal, statusNote: L("נוצר ידנית", "Created manually"),
      },
    });
    if (str(fd, "contactName")) await db.supplierContact.create({ data: { supplierId: s.id, name: str(fd, "contactName"), email: email || null, phone: phone || null, isPrimary: true, role: "billing" } });
    await audit(ctx, { action: "supplier.created", entityType: "Supplier", entityId: s.id, entityLabel: number, after: { name, legalId, status: "active", source: "manual" } });
    if (hasBank) {
      const bankName = str(fd, "bankName");
      const b = await db.bankAccount.create({
        data: {
          supplierId: s.id, code: await nextNumber(ctx.org.id, "BNK"), bankName: bankNameOf(bankName) || bankName, bankCode: str(fd, "bankCode") || bankCodeOf(bankName),
          branch: str(fd, "branch") || null, accountNumber: accountNumber || iban, iban: iban || null, swift: str(fd, "swift").toUpperCase() || null,
          holderName: str(fd, "holderName"), currency: s.currency, status: "pending", enteredBy: ctx.user.id, enteredByName: ctx.user.name,
        },
      });
      await openException({ orgId: ctx.org.id, type: "bank_change", severity: "medium", title: `חשבון בנק חדש ממתין לאימות · ${s.name}`, titleEn: `New bank account pending verification · ${s.name}`, detail: `${b.bankName} · ${b.branch ?? ""} · ••••${b.accountNumber.slice(-4)} · הוזן ידנית על ידי ${ctx.user.name}`, detailEn: `${b.bankName} · ${b.branch ?? ""} · ••••${b.accountNumber.slice(-4)} · entered manually by ${ctx.user.name}`, supplierId: s.id, bankAccountId: b.id });
      await audit(ctx, { action: "bank.requested", entityType: "BankAccount", entityId: b.id, entityLabel: `${number} · ${b.code}`, after: { bank: b.bankName, branch: b.branch, last4: b.accountNumber.slice(-4), status: "pending" } });
    }
    if (sendPortal && email) await sendPortalAccessMail(ctx, s);
    return { ok: true, message: L(`${number} נוצר כספק פעיל`, `${number} created as an active supplier`) + (sendPortal ? L(" · נשלח מייל גישה לפורטל", " · portal access email sent") : ""), redirect: `/suppliers/${s.id}` };
  });
}

function dupResult(d: DupHit[], locale: "he" | "en", L: (h: string, e: string) => string): ActionResult {
  return { ok: false, error: L("ספק קיים במערכת: ", "Supplier already exists: ") + dupMessage(d, locale), data: { duplicates: d } };
}

// ───────── invitations ─────────
type InviteInput = InviteBase & { recipients: { email: string; name?: string; legalId?: string }[] };

export async function sendInvitationsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction("invite", "suppliers");
    const { L, locale } = await getI18n();
    const i = j<InviteInput | null>(str(fd, "payload"), null);
    if (!i || !Array.isArray(i.recipients) || !i.recipients.length) return { ok: false, error: L("אין נמענים", "No recipients") };
    if (i.recipients.length > 100) return { ok: false, error: L("עד 100 נמענים בהזמנה אחת", "Up to 100 recipients per send") };
    const bad = i.recipients.filter((r) => !emailValid(r.email));
    if (bad.length) return { ok: false, error: L("אימייל לא תקין: ", "Invalid email: ") + bad.map((b) => b.email || "—").join(", ") };
    const seen = new Set<string>();
    for (const r of i.recipients) {
      const e = r.email.trim().toLowerCase();
      if (seen.has(e)) return { ok: false, error: L(`האימייל ${e} מופיע פעמיים`, `${e} appears twice`) };
      seen.add(e);
      if (r.legalId && !israeliIdValid(r.legalId) && !/[a-z]/i.test(r.legalId)) return { ok: false, error: L(`ח.פ לא תקין: ${r.legalId}`, `Invalid company ID: ${r.legalId}`) };
    }
    const tpl = await db.formTemplate.findFirst({ where: { id: i.formTemplateId, organizationId: ctx.org.id } });
    if (!tpl) return { ok: false, error: L("יש לבחור תבנית שאלון", "Choose a form template") };
    if (![0, 7, 14, 30].includes(Number(i.expiryDays))) return { ok: false, error: L("תוקף קישור לא תקין", "Invalid link expiry") };
    const allDups: (DupHit & { email: string })[] = [];
    for (const r of i.recipients) {
      const d = await findDuplicates(ctx.org.id, { email: r.email, legalId: r.legalId });
      allDups.push(...d.map((x) => ({ ...x, email: r.email })));
    }
    if (allDups.length) return { ok: false, error: L("ספק קיים במערכת: ", "Supplier already exists: ") + dupMessage(allDups, locale), data: { duplicates: allDups } };
    const out = [];
    for (const r of i.recipients) out.push(await createInvitation(ctx, { ...i, email: r.email, name: r.name, legalId: r.legalId }));
    return {
      ok: true,
      message: out.length === 1 ? L(`ההזמנה נשלחה ל־${out[0].email} · ${out[0].code}`, `Invitation sent to ${out[0].email} · ${out[0].code}`) : L(`${out.length} הזמנות נשלחו`, `${out.length} invitations sent`),
      data: { sent: out.map((o) => ({ ...o, path: `/onboard/${o.token}` })) },
    };
  });
}

/** Resend an invitation (new expiry, same token) — used from the supplier profile. */
export async function resendInvitationAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction("invite", "suppliers");
    const { L } = await getI18n();
    const inv = await db.invitation.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id }, include: { supplier: true } });
    if (!inv || !inv.supplier) return { ok: false, error: L("ההזמנה לא נמצאה", "Invitation not found") };
    if (["submitted", "approved", "cancelled"].includes(inv.status)) return { ok: false, error: L("ההזמנה כבר הושלמה", "Invitation already completed") };
    const expiresAt = new Date(Date.now() + 14 * 86400000);
    await db.invitation.update({ where: { id: inv.id }, data: { expiresAt, status: inv.status === "expired" ? "sent" : inv.status, remindersSent: { increment: 1 } } });
    if (inv.supplier.status === "expired") await db.supplier.update({ where: { id: inv.supplier.id }, data: { status: "invited" } });
    const link = appUrl(`/onboard/${inv.token}`);
    await sendMail(ctx.org.id, inv.email, `תזכורת: השלמת פרטי ספק · Reminder: complete your supplier details`,
      `<p>שלום ${inv.name ?? ""},</p><p>נשמח שתשלימו את שאלון הקליטה של ${ctx.org.name}. הקישור בתוקף עד ${expiresAt.toLocaleDateString("he-IL")}.</p><p>Please complete your onboarding for ${ctx.org.nameEn || ctx.org.name}.</p>${btn(link, "המשך מילוי · Continue")}`, "invitation_reminder");
    await audit(ctx, { action: "supplier.invite_resent", entityType: "Supplier", entityId: inv.supplier.id, entityLabel: inv.supplier.number, after: { invitation: inv.code, expiresAt } });
    return { ok: true, message: L(`ההזמנה ${inv.code} נשלחה שוב ל־${inv.email}`, `${inv.code} resent to ${inv.email}`) };
  });
}

// ───────── CSV import ─────────
export type ImportRow = Partial<Record<"name" | "legalId" | "entityType" | "email" | "phone" | "contactName" | "address" | "category" | "department" | "terms" | "currency" | "bankName" | "bankCode" | "branch" | "accountNumber" | "iban" | "swift" | "holderName", string>>;
export type RowCheck = { idx: number; errors: string[]; dups: DupHit[]; inFile: number | null };

function normCat(v: string | undefined, list: [string, string, string][]) {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  const hit = list.find((c) => c[0] === s || c[1] === String(v).trim() || c[2].toLowerCase() === s);
  return hit ? hit[0] : null;
}
function normEntity(v: string | undefined) {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  for (const [k, [he, en]] of Object.entries(ENTITY_TYPES)) if (k === s || he === String(v).trim() || en.toLowerCase() === s) return k;
  if (/בע"?״?מ|ltd|company/.test(s)) return "company";
  if (/מורשה|licensed/.test(s)) return "licensed";
  if (/פטור|exempt/.test(s)) return "exempt";
  if (/חו"?״?ל|foreign/.test(s)) return "foreign";
  return null;
}

async function checkRows(ctx: Ctx, rows: ImportRow[], L: (h: string, e: string) => string): Promise<RowCheck[]> {
  const out: RowCheck[] = [];
  const firstBy: Record<string, number> = {};
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const errors: string[] = [];
    const ent = normEntity(r.entityType);
    if (!r.name?.trim()) errors.push(L("חסר שם", "Name missing"));
    if (r.email && !emailValid(r.email)) errors.push(L("אימייל לא תקין", "Invalid email"));
    if (r.legalId && ent !== "foreign" && !/[a-z]/i.test(r.legalId) && !israeliIdValid(r.legalId)) errors.push(L("ח.פ לא תקין", "Invalid company ID"));
    if (r.entityType && !ent) errors.push(L("סוג ישות לא מזוהה", "Unknown entity type"));
    if (r.category && !normCat(r.category, CATEGORIES)) errors.push(L("קטגוריה לא מזוהה", "Unknown category"));
    if (r.terms && !/^\d{1,3}$/.test(String(r.terms).replace(/\D+$/, "").replace(/^\D+/, ""))) errors.push(L("תנאי תשלום לא תקינים", "Invalid terms"));
    if ((r.accountNumber || r.iban) && !r.holderName) errors.push(L("חסר שם בעל חשבון", "Account holder missing"));
    const dups = await findDuplicates(ctx.org.id, { legalId: r.legalId, email: r.email, accountNumber: r.accountNumber, branch: r.branch, iban: r.iban });
    let inFile: number | null = null;
    for (const key of [r.legalId ? "id:" + r.legalId.replace(/\D/g, "") : "", r.email ? "em:" + r.email.trim().toLowerCase() : ""].filter((k) => k.length > 4)) {
      if (firstBy[key] !== undefined) inFile = firstBy[key]; else firstBy[key] = i;
    }
    out.push({ idx: i, errors, dups, inFile });
  }
  return out;
}

export async function checkImportAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const rows = j<ImportRow[]>(str(fd, "rows"), []);
    if (!rows.length) return { ok: false, error: L("לא נמצאו שורות בקובץ", "No rows found in the file") };
    if (rows.length > 5000) return { ok: false, error: L("עד 5,000 שורות בקובץ", "Up to 5,000 rows per file") };
    return { ok: true, data: { checks: await checkRows(ctx, rows, L) } };
  });
}

export async function runImportAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "suppliers");
    const { L } = await getI18n();
    const rows = j<ImportRow[]>(str(fd, "rows"), []);
    const mode = str(fd, "mode") === "invited" ? "invited" : "active";
    if (mode === "invited" && !can(ctx, "invite")) return { ok: false, error: L("אין הרשאה לשלוח הזמנות", "No permission to send invitations") };
    const templateId = str(fd, "templateId");
    const tpl = mode === "invited" ? await db.formTemplate.findFirst({ where: { id: templateId, organizationId: ctx.org.id } }) : null;
    if (mode === "invited" && !tpl) return { ok: false, error: L("יש לבחור תבנית שאלון להזמנה", "Choose a form template for invitations") };
    const checks = await checkRows(ctx, rows, L);
    const report: { idx: number; ok: boolean; number?: string; id?: string; reason?: string }[] = [];
    let bankImported = 0;
    for (const c of checks) {
      const r = rows[c.idx];
      if (c.errors.length) { report.push({ idx: c.idx, ok: false, reason: c.errors.join(" · ") }); continue; }
      if (c.dups.length) { report.push({ idx: c.idx, ok: false, reason: L("כפילות: ", "Duplicate: ") + c.dups.map((d) => d.number).join(", ") }); continue; }
      if (c.inFile !== null) { report.push({ idx: c.idx, ok: false, reason: L(`כפילות בקובץ (שורה ${c.inFile + 2})`, `Duplicate in file (row ${c.inFile + 2})`) }); continue; }
      const terms = Number(String(r.terms ?? "").replace(/\D/g, "")) || ctx.org.defaultTerms;
      const currency = ["ILS", "USD", "EUR"].includes(String(r.currency ?? "").toUpperCase().trim()) ? String(r.currency).toUpperCase().trim() : "ILS";
      const cat = normCat(r.category, CATEGORIES) ?? undefined, dept = normCat(r.department, DEPARTMENTS) ?? undefined;
      if (mode === "invited") {
        if (!r.email || !emailValid(r.email)) { report.push({ idx: c.idx, ok: false, reason: L("נדרש אימייל להזמנה", "Email required to invite") }); continue; }
        const inv = await createInvitation(ctx, { email: r.email, name: r.name, legalId: r.legalId, phone: r.phone, category: cat, department: dept, currency, paymentTerms: terms, formTemplateId: tpl!.id, contractTemplateId: null, requiredDocs: j<string[]>(tpl!.requiredDocs, []), expiryDays: 14 });
        report.push({ idx: c.idx, ok: true, number: inv.number, id: inv.supplierId });
        continue;
      }
      const number = await nextNumber(ctx.org.id, "SUP");
      const s = await db.supplier.create({
        data: {
          organizationId: ctx.org.id, number, name: r.name!.trim(), legalId: r.legalId?.trim() || null, entityType: normEntity(r.entityType) ?? "company",
          category: cat ?? null, department: dept ?? null, ownerId: ctx.user.id, status: "active", currency, paymentTerms: terms,
          email: r.email?.trim().toLowerCase() || null, phone: r.phone?.trim() || null, address: r.address?.trim() || null, contactName: r.contactName?.trim() || null,
          since: new Date(), statusNote: L("יובא מ־CSV", "Imported from CSV"),
        },
      });
      if (r.contactName) await db.supplierContact.create({ data: { supplierId: s.id, name: r.contactName.trim(), email: s.email, phone: s.phone, isPrimary: true } });
      // per-supplier record of who created it (the bank dual-control rule relies on it)
      await audit(ctx, { action: "supplier.imported", entityType: "Supplier", entityId: s.id, entityLabel: number, after: { name: s.name, email: s.email, source: "csv" } });
      if ((r.accountNumber || r.iban) && can(ctx, "editBank")) {
        const b = await db.bankAccount.create({
          data: {
            supplierId: s.id, code: await nextNumber(ctx.org.id, "BNK"), bankName: bankNameOf(r.bankName) || r.bankName || "—", bankCode: r.bankCode || bankCodeOf(r.bankName),
            branch: r.branch || null, accountNumber: (r.accountNumber || r.iban || "").replace(/\s/g, ""), iban: r.iban?.replace(/\s/g, "") || null, swift: r.swift || null,
            holderName: r.holderName || s.name, currency, status: "pending", enteredBy: ctx.user.id, enteredByName: `${ctx.user.name} (CSV)`,
          },
        });
        bankImported++;
        await openException({ orgId: ctx.org.id, type: "bank_change", severity: "low", title: `חשבון בנק מיובא ממתין לאימות · ${s.name}`, titleEn: `Imported bank account pending verification · ${s.name}`, detail: `יובא מ־CSV על ידי ${ctx.user.name}`, detailEn: `Imported from CSV by ${ctx.user.name}`, supplierId: s.id, bankAccountId: b.id });
      }
      await audit(ctx, { action: "supplier.created", entityType: "Supplier", entityId: s.id, entityLabel: number, after: { name: s.name, source: "csv" } });
      report.push({ idx: c.idx, ok: true, number, id: s.id });
    }
    const n = report.filter((r) => r.ok).length;
    await audit(ctx, { action: "supplier.imported", entityType: "Supplier", entityLabel: `CSV · ${n}/${rows.length}`, after: { created: n, skipped: rows.length - n, mode } });
    const withBank = mode === "active" ? report.filter((x) => x.ok && (rows[x.idx]?.accountNumber || rows[x.idx]?.iban)).length : 0;
    const skippedBank = !can(ctx, "editBank") && withBank > 0;
    return {
      ok: true,
      message: L(`יובאו ${n} מתוך ${rows.length} שורות`, `Imported ${n} of ${rows.length} rows`) + (skippedBank ? L(" · פרטי בנק לא יובאו", " · bank details were not imported") : ""),
      data: { report, created: n, skipped: rows.length - n, bankImported, bankSkipped: skippedBank ? withBank : 0, mode },
    };
  });
}
