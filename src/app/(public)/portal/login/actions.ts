"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { sendOtp } from "@/lib/otp";
import { audit } from "@/lib/audit";
import { createPortalSession, destroyPortalSession, limitHit, safePortalNext } from "@/lib/portal";
import { run, str, type ActionResult } from "@/lib/action";
import { getI18n } from "@/i18n";
import { CONTACT_COOKIE, checkPortalOtp, portalSuppliersByEmail, recentOtps } from "../_lib/ctx";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Step 1 — request a code. The answer is identical whether or not the address belongs to a supplier. */
export async function requestPortalCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run<unknown>(async () => {
    const { L, locale } = await getI18n();
    const email = str(fd, "email").toLowerCase();
    if (!email) return { ok: false, fieldErrors: { email: L("נא להזין כתובת אימייל", "Please enter an email address") } };
    if (!EMAIL.test(email)) return { ok: false, fieldErrors: { email: L("כתובת האימייל לא תקינה — למשל name@company.co.il", "That email address isn't valid — e.g. name@company.com") } };
    // every answer takes the same minimum time, so response time does not reveal whether the address is registered
    const done = new Promise((r) => setTimeout(r, 400 + Math.random() * 100));
    // per-address limiter in memory, applied before any lookup — registered and unregistered addresses hit it alike
    const lim = limitHit(`portal-code:${email}`, 5, 15 * 60000);
    if (!lim.ok) {
      await done;
      return { ok: true, data: { step: "code", email, throttled: true }, message: L(`כבר שלחנו כמה קודים לכתובת זו. השתמשו בקוד האחרון שקיבלתם או נסו שוב בעוד ${lim.retryMinutes} דקות`, `We've already sent several codes to this address. Use the latest code you received or try again in ${lim.retryMinutes} minutes`) };
    }
    // second, silent guard in the database: at most 5 unused codes per address per 15 minutes (same answer either way)
    if ((await recentOtps(email, null)) < 5) {
      const [sup] = await portalSuppliersByEmail(email);
      if (sup) await sendOtp(sup.organizationId, email, "login", { supplierId: sup.id, locale });
    }
    await done;
    return { ok: true, data: { step: "code", email }, message: L("אם הכתובת רשומה אצלנו, נשלח אליה קוד בן 6 ספרות", "If this address is registered, a 6-digit code was sent to it") };
  });
}

/** Step 2 — verify the code and open a portal session. */
export async function verifyPortalCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { L } = await getI18n();
    const email = str(fd, "email").toLowerCase();
    const code = str(fd, "code");
    const bad: ActionResult = { ok: false, fieldErrors: { code: L("הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.", "The code is wrong or has expired. You can request a new one.") } };
    if (!code) return { ok: false, fieldErrors: { code: L("נא להזין את הקוד בן 6 הספרות מהמייל", "Enter the 6-digit code from the email") } };
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) return { ok: false, fieldErrors: { code: L("הקוד מורכב מ־6 ספרות", "The code has 6 digits") } };
    const otp = await checkPortalOtp(email, "login", code, null);
    if (!otp?.supplierId) return bad;
    const sups = await portalSuppliersByEmail(email);
    const sup = sups.find((s) => s.id === otp.supplierId);
    if (!sup) return bad; // portal was closed between sending and verifying
    await createPortalSession(sup.id);
    const contact = sup.contacts.find((c) => c.email?.toLowerCase() === email) ?? sup.contacts.find((c) => c.isPrimary) ?? null;
    const c = await cookies();
    if (contact) c.set(CONTACT_COOKIE, contact.id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 7 * 86400 });
    else c.delete(CONTACT_COOKIE);
    await audit(null, { orgId: sup.organizationId, actorName: contact?.name || sup.contactName || sup.name, action: "portal.login", entityType: "Supplier", entityId: sup.id, entityLabel: sup.number, after: { email }, source: "portal" });
    await db.portalOtp.updateMany({ where: { email, purpose: "login", used: false, refId: null }, data: { used: true } });
    return { ok: true, redirect: safePortalNext(str(fd, "next")) };
  });
}

export async function portalLogout() {
  await destroyPortalSession();
  const c = await cookies();
  c.delete(CONTACT_COOKIE);
  redirect("/portal/login");
}
