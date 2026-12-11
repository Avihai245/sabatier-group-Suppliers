import "server-only";
import crypto from "crypto";
import { db } from "./db";
import { sha256 } from "./auth";
import { sendMail } from "./mail";

/** Email a 6-digit code (valid 10 minutes, 5 attempts). */
export async function sendOtp(orgId: string, email: string, purpose: "login" | "sign" | "invite", opts: { supplierId?: string; refId?: string } = {}) {
  const code = String(crypto.randomInt(100000, 1000000));
  await db.portalOtp.create({ data: { email: email.toLowerCase(), purpose, supplierId: opts.supplierId, refId: opts.refId, codeHash: sha256(code), expiresAt: new Date(Date.now() + 10 * 60000) } });
  await sendMail(orgId, email, "קוד האימות שלך · Your verification code", `<p>קוד האימות שלך · Your code:</p><p style="font-size:26px;letter-spacing:6px;font-weight:700">${code}</p><p>בתוקף ל־10 דקות · Valid for 10 minutes.</p>`, "otp");
  return code;
}

export async function checkOtp(email: string, purpose: string, code: string, refId?: string) {
  const otp = await db.portalOtp.findFirst({ where: { email: email.toLowerCase(), purpose, used: false, refId: refId ?? undefined, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!otp || otp.attempts >= 5) return null;
  if (otp.codeHash !== sha256(code.trim())) {
    await db.portalOtp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return null;
  }
  await db.portalOtp.update({ where: { id: otp.id }, data: { used: true } });
  return otp;
}
