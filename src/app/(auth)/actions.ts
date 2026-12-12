"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { createSession, getCtx, getRawCtx, verifyPassword, hashPassword, clientIp, tooManyFailures } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { run, str, numv, type ActionResult } from "@/lib/action";

authenticator.options = { window: 1 };
const INVITE_DAYS = 14;

export async function loginAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const email = str(fd, "email"), password = str(fd, "password");
    const he = (await cookies()).get("lang")?.value !== "en";
    if (!email || !password) return { ok: false, error: he ? "נא למלא אימייל וסיסמה" : "Enter email and password" };
    const ip = await clientIp(), label = email.toLowerCase().slice(0, 120);
    if (await tooManyFailures("auth.login_failed", { label, ip })) return { ok: false, error: he ? "יותר מדי ניסיונות כניסה. נסו שוב בעוד 15 דקות." : "Too many sign-in attempts. Try again in 15 minutes." };
    const user = await verifyPassword(email, password);
    if (!user) {
      const known = await db.user.findFirst({ where: { email: label }, select: { organizationId: true } });
      const org = known?.organizationId ?? (await db.organization.findFirst({ select: { id: true } }))?.id;
      if (org) await audit(null, { orgId: org, actorName: label, action: "auth.login_failed", entityType: "User", entityLabel: label });
      return { ok: false, error: he ? "אימייל או סיסמה שגויים" : "Wrong email or password" };
    }
    await createSession(user.id, !user.mfaEnabled);
    await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const c = await cookies();
    c.set("lang", user.locale === "en" ? "en" : "he", { path: "/", maxAge: 31536000 });
    c.set("theme", user.theme === "light" ? "light" : "dark", { path: "/", maxAge: 31536000 });
    await audit(null, { orgId: user.organizationId, actorId: user.id, actorName: user.name, action: "auth.login", entityType: "User", entityId: user.id });
    // Server-side redirect: works with or without client JS.
    redirect(user.mfaEnabled ? "/mfa" : "/");
  });
}

export async function mfaVerifyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await getRawCtx();
    if (!ctx) return { ok: false, redirect: "/login", error: "session expired" };
    const en = ctx.user.locale === "en";
    if (await tooManyFailures("auth.mfa_failed", { actorId: ctx.user.id })) return { ok: false, error: en ? "Too many wrong codes. Try again in 15 minutes." : "יותר מדי קודים שגויים. נסו שוב בעוד 15 דקות." };
    const code = str(fd, "code").replace(/\s/g, "");
    if (!ctx.user.mfaSecret || !authenticator.check(code, ctx.user.mfaSecret)) {
      await audit(ctx, { action: "auth.mfa_failed", entityType: "User", entityId: ctx.user.id });
      return { ok: false, error: en ? "Invalid code" : "קוד שגוי" };
    }
    await db.session.update({ where: { id: ctx.session.id }, data: { mfaPassed: true, reauthAt: new Date() } });
    redirect("/");
  });
}

/** Start MFA enrollment: generate a secret and return the QR as a data URL. */
export async function mfaBeginAction(): Promise<{ secret: string; qr: string }> {
  const ctx = await getRawCtx();
  if (!ctx) redirect("/login");
  // enrolment is only for accounts without MFA; an enrolled account must disable it first (which needs a valid code)
  if (ctx.user.mfaEnabled) redirect(ctx.session.mfaPassed ? "/settings/profile" : "/mfa");
  const secret = authenticator.generateSecret();
  const uri = authenticator.keyuri(ctx.user.email, `Payrail · ${ctx.org.name}`, secret);
  return { secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
}

export async function mfaEnableAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await getRawCtx();
    if (!ctx) return { ok: false, error: "not signed in" };
    // Never replace an existing second factor from here: a password-only session must not be able to re-enrol.
    if (ctx.user.mfaEnabled) return { ok: false, error: ctx.user.locale === "en" ? "Two-factor authentication is already on. Turn it off first (requires a current code)." : "אימות דו־שלבי כבר פעיל. יש לבטל אותו קודם (נדרש קוד עדכני)." };
    const secret = str(fd, "secret"), code = str(fd, "code").replace(/\s/g, "");
    if (!/^[A-Z2-7]{16,64}$/.test(secret)) return { ok: false, error: "bad secret" };
    if (!authenticator.check(code, secret)) return { ok: false, error: ctx.user.locale === "en" ? "Invalid code — check the clock on your phone" : "קוד שגוי — בדקו את השעון בטלפון" };
    await db.user.update({ where: { id: ctx.user.id }, data: { mfaEnabled: true, mfaSecret: secret } });
    await db.session.update({ where: { id: ctx.session.id }, data: { mfaPassed: true, reauthAt: new Date() } });
    await audit(ctx, { action: "user.mfa_enabled", entityType: "User", entityId: ctx.user.id });
    return { ok: true, message: ctx.user.locale === "en" ? "Two-factor authentication enabled" : "אימות דו־שלבי הופעל", redirect: str(fd, "next") || "/" };
  });
}

export async function mfaDisableAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await getCtx();
    if (!ctx) return { ok: false, error: "not signed in" };
    const code = str(fd, "code").replace(/\s/g, "");
    if (await tooManyFailures("auth.mfa_failed", { actorId: ctx.user.id })) return { ok: false, error: "Too many wrong codes. Try again in 15 minutes. / יותר מדי קודים שגויים. נסו שוב בעוד 15 דקות." };
    if (!ctx.user.mfaSecret || !authenticator.check(code, ctx.user.mfaSecret)) {
      await audit(ctx, { action: "auth.mfa_failed", entityType: "User", entityId: ctx.user.id, entityLabel: ctx.user.email, after: { via: "mfa_disable" } });
      return { ok: false, error: "Invalid code / קוד שגוי" };
    }
    await db.user.update({ where: { id: ctx.user.id }, data: { mfaEnabled: false, mfaSecret: null } });
    await audit(ctx, { action: "user.mfa_disabled", entityType: "User", entityId: ctx.user.id });
    return { ok: true, message: "MFA disabled / אימות דו־שלבי בוטל" };
  });
}

/** Re-authenticate (password) before sensitive actions — bank change, permissions, mass export. */
export async function reauthAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await getCtx();
    if (!ctx) return { ok: false, error: "not signed in" };
    const en = ctx.user.locale === "en";
    if (await tooManyFailures("auth.reauth_failed", { actorId: ctx.user.id })) return { ok: false, error: en ? "Too many attempts. Try again in 15 minutes." : "יותר מדי ניסיונות. נסו שוב בעוד 15 דקות." };
    const u = await verifyPassword(ctx.user.email, str(fd, "password"));
    if (!u) {
      await audit(ctx, { action: "auth.reauth_failed", entityType: "User", entityId: ctx.user.id, entityLabel: ctx.user.email });
      return { ok: false, error: en ? "Wrong password" : "סיסמה שגויה" };
    }
    await db.session.update({ where: { id: ctx.session.id }, data: { reauthAt: new Date() } });
    return { ok: true, message: ctx.user.locale === "en" ? "Identity confirmed for 15 minutes" : "הזהות אומתה ל־15 דקות" };
  });
}

/** First-run organization setup wizard (spec screen 02). */
export async function setupOrgAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await getCtx();
    if (!ctx || ctx.realRole !== "admin") return { ok: false, error: "admin only" };
    const vat = numv(fd, "vatRate"), terms = numv(fd, "defaultTerms"), usd = numv(fd, "usdRate");
    await db.organization.update({
      where: { id: ctx.org.id },
      data: {
        name: str(fd, "name") || ctx.org.name, nameEn: str(fd, "nameEn") || null, legalId: str(fd, "legalId") || null,
        defaultCurrency: str(fd, "currency") || "ILS", vatRate: isNaN(vat) ? 18 : vat, defaultTerms: isNaN(terms) ? 30 : terms,
        usdRate: isNaN(usd) ? 3.67 : usd, brandColor: str(fd, "brandColor") || ctx.org.brandColor,
        welcomeText: str(fd, "welcomeText") || null, setupDone: true,
      },
    });
    await audit(ctx, { action: "org.setup", entityType: "Organization", entityId: ctx.org.id });
    return { ok: true, redirect: "/" };
  });
}

/** Accept a user invitation: set a password. */
export async function acceptInviteAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const t = str(fd, "token"), p = str(fd, "password");
    if (p.length < 8) return { ok: false, error: "סיסמה של 8 תווים לפחות · At least 8 characters" };
    const u = t.length >= 16 ? await db.user.findUnique({ where: { inviteToken: t } }) : null;
    // only a pending invitation can be accepted: a disabled or already-active account never is, and links expire
    if (!u || u.status !== "invited" || Date.now() - (u.inviteSentAt ?? u.createdAt).getTime() > INVITE_DAYS * 86400000) return { ok: false, error: "ההזמנה אינה תקפה · Invitation is not valid" };
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(p), status: "active", inviteToken: null } });
    await createSession(u.id, !u.mfaEnabled);
    return { ok: true, redirect: "/" };
  });
}
