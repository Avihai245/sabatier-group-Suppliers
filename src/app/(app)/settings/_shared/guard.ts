// Settings module: who may see / change what. Server-side (pages + actions).
import "server-only";
import { getCtx, can, canEdit, canView, recentlyAuthed, PermissionError, type Ctx } from "@/lib/auth";
import { getI18n } from "@/i18n";

export const mayViewSettings = (ctx: Ctx) => canView(ctx, "settings");
export const mayEditOrg = (ctx: Ctx) => canEdit(ctx, "settings");
export const mayManageUsers = (ctx: Ctx) => can(ctx, "manageUsers") && canView(ctx, "settings");
export const mayManageRules = (ctx: Ctx) => can(ctx, "manageRules") && canView(ctx, "settings");
/** Forms & templates: settings editors, or vendor managers who invite suppliers. */
export const mayViewForms = (ctx: Ctx) => canView(ctx, "settings") || canEdit(ctx, "suppliers");
export const mayEditForms = (ctx: Ctx) => canEdit(ctx, "settings") || (can(ctx, "invite") && canEdit(ctx, "suppliers"));
/** Period close: settings editors and finance leadership. */
export const mayClosePeriod = (ctx: Ctx) => canEdit(ctx, "settings") || ["finmgr", "cfo"].includes(ctx.role);

/** For server actions: signed-in, MFA passed, plus a module check. Throws a bilingual error. */
export async function actionCtx(check: (ctx: Ctx) => boolean) {
  const ctx = await getCtx();
  const { L } = await getI18n();
  if (!ctx) throw new PermissionError(L("לא מחובר/ת", "Not signed in"));
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) throw new PermissionError(L("נדרש אימות דו־שלבי", "MFA required"));
  if (!check(ctx)) throw new PermissionError(L("אין לך הרשאה לפעולה זו", "You don't have permission for this action"));
  return { ctx, L };
}

export const REAUTH_CODE = "REAUTH_REQUIRED";
/** Sensitive changes (permissions, bank, mass export) need a password re-auth within 15 minutes. */
export async function assertReauth(ctx: Ctx) {
  if (recentlyAuthed(ctx)) return;
  const { L } = await getI18n();
  throw new Error(L("נדרש אימות מחדש (סיסמה) לפני שינוי זה · " + REAUTH_CODE, "Re-authentication (password) is required before this change · " + REAUTH_CODE));
}
