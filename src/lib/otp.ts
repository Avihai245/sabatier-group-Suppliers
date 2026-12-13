import "server-only";
import crypto from "crypto";
import { db } from "./db";
import { sha256 } from "./auth";
import { sendMail, esc } from "./mail";

type Purpose = "login" | "sign" | "invite";

/** What the code is for, in words the recipient recognises (subject + one line in the body). */
function purposeText(purpose: Purpose, refId: string | undefined, locale: "he" | "en") {
  const bank = purpose === "login" && !!refId?.startsWith("bank:");
  if (locale === "en")
    return bank ? { subj: "Code to change bank details", line: "to confirm a change of bank details in the supplier portal" }
      : purpose === "login" ? { subj: "Supplier portal sign-in code", line: "to sign in to the supplier portal" }
        : purpose === "sign" ? { subj: "Code to sign a document", line: "to view and sign a document sent to you" }
          : { subj: "Verification code", line: "to confirm your email address" };
  return bank ? { subj: "קוד אימות לשינוי פרטי בנק", line: "לאישור שינוי פרטי הבנק בפורטל הספקים" }
    : purpose === "login" ? { subj: "קוד כניסה לפורטל הספקים", line: "לכניסה לפורטל הספקים" }
      : purpose === "sign" ? { subj: "קוד אימות לחתימה על מסמך", line: "לצפייה ולחתימה על מסמך שנשלח אליך" }
        : { subj: "קוד אימות", line: "לאימות כתובת האימייל שלך" };
}

/**
 * Email a 6-digit code (valid 10 minutes, 5 attempts). The subject names the organization, the purpose and the code
 * ("סבטייר גרופ · קוד כניסה לפורטל הספקים: 123456"); the body repeats them in both languages, the requester's first.
 */
export async function sendOtp(orgId: string, email: string, purpose: Purpose, opts: { supplierId?: string; refId?: string; locale?: "he" | "en" } = {}) {
  const code = String(crypto.randomInt(100000, 1000000));
  await db.portalOtp.create({ data: { email: email.toLowerCase(), purpose, supplierId: opts.supplierId, refId: opts.refId, codeHash: sha256(code), expiresAt: new Date(Date.now() + 10 * 60000) } });
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { name: true, nameEn: true } });
  const loc = opts.locale ?? "he";
  const orgHe = org?.name ?? "Payrail", orgEn = org?.nameEn || orgHe;
  const he = purposeText(purpose, opts.refId, "he"), en = purposeText(purpose, opts.refId, "en");
  const subject = loc === "en" ? `${orgEn} · ${en.subj}: ${code}` : `${orgHe} · ${he.subj}: ${code}`;
  const heBlock = `<div style="direction:rtl;text-align:right"><p>קוד חד־פעמי מ־${esc(orgHe)} ${he.line}:</p><p style="font-size:26px;letter-spacing:6px;font-weight:700">${code}</p><p>הקוד בתוקף ל־10 דקות.</p><p style="color:#78838f">לא ביקשתם קוד? אפשר להתעלם מהמייל — בלי הקוד אי אפשר להיכנס.</p></div>`;
  const enBlock = `<div style="direction:ltr;text-align:left"><p>A one-time code from ${esc(orgEn)} ${en.line}${loc === "en" ? ":" : `: <b>${code}</b>`}</p>${loc === "en" ? `<p style="font-size:26px;letter-spacing:6px;font-weight:700">${code}</p>` : ""}<p>Valid for 10 minutes.</p><p style="color:#78838f">Didn't ask for a code? You can ignore this email — nobody can sign in without it.</p></div>`;
  const heShort = `<div style="direction:rtl;text-align:right"><p>קוד חד־פעמי מ־${esc(orgHe)} ${he.line}: <b>${code}</b> · בתוקף ל־10 דקות. לא ביקשתם? אפשר להתעלם.</p></div>`;
  const html = loc === "en" ? `${enBlock}<hr>${heShort}` : `${heBlock}<hr>${enBlock}`;
  await sendMail(orgId, email, subject, html, "otp");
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
