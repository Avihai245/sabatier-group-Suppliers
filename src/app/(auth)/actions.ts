"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { createSession, getCtx, verifyPassword, hashPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { run, str, numv, type ActionResult } from "@/lib/action";

authenticator.options = { window: 1 };

export async function loginAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const email = str(fd, "email"), password = str(fd, "password");
    const he = (await cookies()).get("lang")?.value !== "en";
    if (!email || !password) return { ok: false, error: he ? "נא למלא אימייל וסיסמה" : "Enter email and password" };
    const user = await verifyPassword(email, password);
    if (!user) {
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
    const ctx = await getCtx();
    if (!ctx) return { ok: false, redirect: "/login", error: "session expired" };
    const code = str(fd, "code").replace(/\s/g, "");
    if (!ctx.user.mfaSecret || !authenticator.check(code, ctx.user.mfaSecret)) return { ok: false, error: ctx.user.locale === "en" ? "Invalid code" : "קוד שגוי" };
    await db.session.update({ where: { id: ctx.session.id }, data: { mfaPassed: true, reauthAt: new Date() } });
    redirect("/");
  });
}

/** Start MFA enrollment: generate a secret and return the QR as a data URL. */
export async function mfaBeginAction(): Promise<{ secret: string; qr: string }> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const secret = authenticator.generateSecret();
  const uri = authenticator.keyuri(ctx.user.email, `Payrail · ${ctx.org.name}`, secret);
  return { secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
}

export async function mfaEnableAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await getCtx();
    if (!ctx) return { ok: false, error: "not signed in" };
    const secret = str(fd, "secret"), code = str(fd, "code").replace(/\s/g, "");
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
    if (!ctx.user.mfaSecret || !authenticator.check(code, ctx.user.mfaSecret)) return { ok: false, error: "Invalid code / קוד שגוי" };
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
    const u = await verifyPassword(ctx.user.email, str(fd, "password"));
    if (!u) return { ok: false, error: ctx.user.locale === "en" ? "Wrong password" : "סיסמה שגויה" };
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
    const u = await db.user.findUnique({ where: { inviteToken: t } });
    if (!u) return { ok: false, error: "ההזמנה אינה תקפה · Invitation is not valid" };
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(p), status: "active", inviteToken: null } });
    await createSession(u.id, true);
    return { ok: true, redirect: "/" };
  });
}
