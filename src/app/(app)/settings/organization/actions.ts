"use server";
import { db, j } from "@/lib/db";
import { audit, diff } from "@/lib/audit";
import { run, str, numv, bool, type ActionResult } from "@/lib/action";
import { addMonths, ym } from "@/lib/format";
import { sees } from "@/lib/auth";
import { actionCtx, assertReauth, mayEditOrg, mayClosePeriod } from "../_shared/guard";

export async function saveOrgAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    const fe: Record<string, string> = {};
    const name = str(fd, "name");
    const vat = numv(fd, "vatRate"), usd = numv(fd, "usdRate"), terms = numv(fd, "defaultTerms"), sla = numv(fd, "slaDays");
    if (!name) fe.name = L("שדה חובה", "Required");
    if (isNaN(vat) || vat < 0 || vat > 50) fe.vatRate = L("בין 0 ל־50", "Between 0 and 50");
    if (isNaN(usd) || usd <= 0 || usd > 20) fe.usdRate = L("שער לא תקין", "Invalid rate");
    if (isNaN(terms) || terms < 0 || terms > 180 || !Number.isInteger(terms)) fe.defaultTerms = L("מספר ימים שלם 0–180", "Whole days 0–180");
    if (isNaN(sla) || sla < 1 || sla > 30 || !Number.isInteger(sla)) fe.slaDays = L("1–30 ימים", "1–30 days");
    const cur = str(fd, "defaultCurrency") || "ILS";
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    const data = { name, nameEn: str(fd, "nameEn") || null, legalId: str(fd, "legalId") || null, defaultCurrency: cur, vatRate: vat, usdRate: usd, defaultTerms: terms, slaDays: sla };
    const d = diff(ctx.org as unknown as Record<string, unknown>, data);
    if (!d.changed) return { ok: true, message: L("אין שינויים", "No changes") };
    await db.organization.update({ where: { id: ctx.org.id }, data });
    await audit(ctx, { action: "org.updated", entityType: "Organization", entityId: ctx.org.id, entityLabel: name, before: d.before, after: d.after });
    return { ok: true, message: L("פרטי הארגון נשמרו", "Organization details saved") };
  });
}

export async function closeMonthAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayClosePeriod);
    const mode = str(fd, "mode");
    const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.org.id } });
    const current = ym();
    if (mode === "reopen") {
      if (!mayEditOrg(ctx)) return { ok: false, error: L("פתיחה מחדש של חודש — מנהל מערכת בלבד", "Reopening a month is admin-only") };
      if (!org.lockedMonth) return { ok: false, error: L("אין חודש נעול", "No month is locked") };
      const prev = addMonths(org.lockedMonth, -1);
      await db.organization.update({ where: { id: org.id }, data: { lockedMonth: prev } });
      await audit(ctx, { action: "period.reopened", entityType: "Organization", entityId: org.id, entityLabel: org.lockedMonth, before: { lockedMonth: org.lockedMonth }, after: { lockedMonth: prev } });
      return { ok: true, message: L(`החודש ${org.lockedMonth} נפתח מחדש`, `${org.lockedMonth} reopened`) };
    }
    const target = str(fd, "month") || (org.lockedMonth ? addMonths(org.lockedMonth, 1) : addMonths(current, -1));
    if (!/^\d{4}-\d{2}$/.test(target)) return { ok: false, error: L("חודש לא תקין", "Invalid month") };
    if (org.lockedMonth && target <= org.lockedMonth) return { ok: false, error: L("החודש כבר סגור", "That month is already closed") };
    if (target >= current) return { ok: false, error: L("אפשר לסגור רק חודש שהסתיים", "Only a finished month can be closed") };
    // open requests billed in the closed period are listed as a warning (not blocked)
    const open = await db.paymentRequest.count({ where: { organizationId: org.id, billingMonth: { lte: target }, status: { in: ["draft", "submitted", "review", "manager", "finance", "changes"] } } });
    await db.organization.update({ where: { id: org.id }, data: { lockedMonth: target } });
    await audit(ctx, { action: "period.closed", entityType: "Organization", entityId: org.id, entityLabel: target, before: { lockedMonth: org.lockedMonth }, after: { lockedMonth: target, openRequestsInPeriod: open } });
    return { ok: true, message: L(`חודש ${target} נסגר — חשבוניות לחודש זה ולפניו לא יתקבלו`, `${target} closed — invoices for it and earlier are no longer accepted`) + (open ? L(` · ${open} דרישות פתוחות בתקופה`, ` · ${open} open requests in the period`) : "") };
  });
}

type SourceAccount = { id: string; label: string; bank: string; branch: string; account: string; currency: string };

export async function saveSourceAccountsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx((c) => mayEditOrg(c) && sees(c, "bank"));
    await assertReauth(ctx);
    const rows = j<SourceAccount[]>(str(fd, "accounts"), []);
    const clean: SourceAccount[] = [];
    for (const [i, r] of rows.entries()) {
      const account = String(r.account ?? "").replace(/\D/g, ""), bank = String(r.bank ?? "").replace(/\D/g, ""), branch = String(r.branch ?? "").replace(/\D/g, "");
      if (!r.label?.trim() || !account || !bank) return { ok: false, error: L(`שורה ${i + 1}: נדרשים תיאור, בנק ומספר חשבון`, `Row ${i + 1}: label, bank and account are required`) };
      clean.push({ id: r.id || `SA${Date.now().toString(36)}${i}`, label: r.label.trim(), bank, branch, account, currency: r.currency === "USD" || r.currency === "EUR" ? r.currency : "ILS" });
    }
    const before = j<SourceAccount[]>(ctx.org.sourceAccounts, []);
    await db.organization.update({ where: { id: ctx.org.id }, data: { sourceAccounts: JSON.stringify(clean) } });
    const mask = (xs: SourceAccount[]) => xs.map((x) => `${x.label} · ${x.bank}-${x.branch} ••${x.account.slice(-4)} ${x.currency}`);
    await audit(ctx, { action: "org.source_accounts", entityType: "Organization", entityId: ctx.org.id, entityLabel: ctx.org.name, before: mask(before), after: mask(clean) });
    return { ok: true, message: L("חשבונות המקור נשמרו", "Source accounts saved") };
  });
}

export async function setBudgetControlAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    const on = str(fd, "on") === "on";
    await db.organization.update({ where: { id: ctx.org.id }, data: { budgetControl: on } });
    await audit(ctx, { action: "org.budget_control", entityType: "Organization", entityId: ctx.org.id, entityLabel: ctx.org.name, before: { budgetControl: ctx.org.budgetControl }, after: { budgetControl: on } });
    return { ok: true, message: on ? L("בקרת תקציב הופעלה ברמת המערכת", "Budget control is on system-wide") : L("בקרת תקציב כובתה ברמת המערכת", "Budget control is off system-wide") };
  });
}

const NEXT_MODE: Record<string, string> = { system: "on", on: "off", off: "system" };
export async function cycleSupplierBudgetAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    const s = await db.supplier.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!s) return { ok: false, error: L("ספק לא נמצא", "Supplier not found") };
    const next = NEXT_MODE[s.budgetMode] ?? "system";
    await db.supplier.update({ where: { id: s.id }, data: { budgetMode: next } });
    await audit(ctx, { action: "supplier.budget_mode", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { budgetMode: s.budgetMode }, after: { budgetMode: next } });
    return { ok: true };
  });
}

export async function setMfaRequiredAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    await assertReauth(ctx);
    const on = bool(fd, "on") || str(fd, "on") === "on";
    if (on && !ctx.user.mfaEnabled) return { ok: false, error: L("הפעילו קודם אימות דו־שלבי לחשבון שלכם (הפרופיל שלי) — אחרת תינעלו מחוץ למערכת", "Enable two-factor on your own account first (My profile) — otherwise you'd be locked out") };
    await db.organization.update({ where: { id: ctx.org.id }, data: { mfaRequired: on } });
    await audit(ctx, { action: "org.mfa_required", entityType: "Organization", entityId: ctx.org.id, entityLabel: ctx.org.name, before: { mfaRequired: ctx.org.mfaRequired }, after: { mfaRequired: on } });
    return { ok: true, message: on ? L("אימות דו־שלבי חובה לתפקידים עם הרשאת תשלום / אימות בנק ולמנהלי מערכת", "Two-step verification is now required for pay / bank-verify roles and admins") : L("חובת אימות דו־שלבי בוטלה", "Two-step verification is no longer required") };
  });
}
