"use server";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { audit, diff } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { hashPassword, tooManyFailures } from "@/lib/auth";
import { mfaDisableAction } from "@/app/(auth)/actions";
import { actionCtx } from "../_shared/guard";

const anyone = () => true;

export async function saveProfileAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(anyone);
    const name = str(fd, "name");
    if (!name) return { ok: false, error: L("נדרש שם", "Name is required"), fieldErrors: { name: L("שדה חובה", "Required") } };
    const data = { name, locale: str(fd, "locale") === "en" ? "en" : "he", theme: str(fd, "theme") === "light" ? "light" : "dark", digest: str(fd, "digest") === "on" };
    const d = diff(ctx.user as unknown as Record<string, unknown>, data);
    if (!d.changed) return { ok: true, message: L("אין שינויים", "No changes") };
    await db.user.update({ where: { id: ctx.user.id }, data });
    const c = await cookies();
    c.set("lang", data.locale, { path: "/", maxAge: 31536000 });
    c.set("theme", data.theme, { path: "/", maxAge: 31536000 });
    await audit(ctx, { action: "user.profile", entityType: "User", entityId: ctx.user.id, entityLabel: ctx.user.email, before: d.before, after: d.after });
    return { ok: true, message: data.locale === "en" ? "Profile saved" : "הפרופיל נשמר" };
  });
}

export async function changePasswordAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(anyone);
    const cur = str(fd, "current"), next = String(fd.get("password") ?? ""), confirm = String(fd.get("confirm") ?? "");
    // the new password's rules are checked first, so a correct current password can't be told apart by the error
    if (next.length < 8) return { ok: false, error: L("סיסמה של 8 תווים לפחות", "At least 8 characters"), fieldErrors: { password: L("8 תווים לפחות", "At least 8 characters") } };
    if (next !== confirm) return { ok: false, error: L("הסיסמאות אינן תואמות", "Passwords don't match"), fieldErrors: { confirm: L("אינה תואמת", "Doesn't match") } };
    // same throttle as re-authentication: wrong current passwords count toward one limit
    if (await tooManyFailures("auth.reauth_failed", { actorId: ctx.user.id })) return { ok: false, error: L("יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.", "Too many attempts. Try again in 15 minutes.") };
    const u = await db.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!u.passwordHash || !(await bcrypt.compare(cur, u.passwordHash))) await audit(ctx, { action: "auth.reauth_failed", entityType: "User", entityId: u.id, entityLabel: u.email, after: { via: "password_change" } });
    if (!u.passwordHash || !(await bcrypt.compare(cur, u.passwordHash))) return { ok: false, error: L("הסיסמה הנוכחית שגויה", "Current password is wrong"), fieldErrors: { current: L("סיסמה שגויה", "Wrong password") } };
    if (next.length < 8) return { ok: false, error: L("סיסמה של 8 תווים לפחות", "At least 8 characters"), fieldErrors: { password: L("8 תווים לפחות", "At least 8 characters") } };
    if (next !== confirm) return { ok: false, error: L("הסיסמאות אינן תואמות", "Passwords don't match"), fieldErrors: { confirm: L("אינה תואמת", "Doesn't match") } };
    if (next === cur) return { ok: false, error: L("הסיסמה החדשה זהה לנוכחית", "The new password is the same as the current one"), fieldErrors: { password: L("בחרו סיסמה אחרת", "Choose a different password") } };
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next) } });
    // other sessions are signed out after a password change; this one is re-authenticated
    const { count } = await db.session.deleteMany({ where: { userId: u.id, id: { not: ctx.session.id } } });
    await db.session.update({ where: { id: ctx.session.id }, data: { reauthAt: new Date() } });
    await audit(ctx, { action: "user.password_changed", entityType: "User", entityId: u.id, entityLabel: u.email, after: { otherSessionsSignedOut: count } });
    return { ok: true, message: L(`הסיסמה עודכנה${count ? ` · ${count} התחברויות אחרות נותקו` : ""}`, `Password updated${count ? ` · ${count} other sessions signed out` : ""}`) };
  });
}

export async function disableMfaAction(prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(anyone);
    if (ctx.org.mfaRequired && (ctx.actions.pay || ctx.actions.verifyBank || ctx.realRole === "admin")) return { ok: false, error: L("הארגון מחייב אימות דו־שלבי לתפקיד שלך — אי אפשר לבטל", "Your organization requires MFA for your role — it can't be turned off") };
    return mfaDisableAction(prev, fd);
  });
}

export async function signOutOthersAction(): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(anyone);
    const { count } = await db.session.deleteMany({ where: { userId: ctx.user.id, id: { not: ctx.session.id } } });
    await audit(ctx, { action: "session.signed_out_others", entityType: "User", entityId: ctx.user.id, entityLabel: ctx.user.email, after: { sessions: count } });
    return { ok: true, message: L(`${count} התחברויות אחרות נותקו`, `${count} other sessions signed out`) };
  });
}

export async function revokeSessionAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(anyone);
    const id = str(fd, "id");
    if (id === ctx.session.id) return { ok: false, error: L("זו ההתחברות הנוכחית — השתמשו ביציאה", "This is the current session — use sign out") };
    await db.session.deleteMany({ where: { id, userId: ctx.user.id } });
    await audit(ctx, { action: "session.revoked", entityType: "User", entityId: ctx.user.id, entityLabel: ctx.user.email });
    return { ok: true, message: L("ההתחברות נותקה", "Session signed out") };
  });
}
