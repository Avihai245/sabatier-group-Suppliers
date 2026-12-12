"use server";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { clientIp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { sendOtp, checkOtp } from "@/lib/otp";
import { getI18n } from "@/i18n";
import { run, str, type ActionResult } from "@/lib/action";
import { signatureByToken, signBlocker, applySignature, declineSignature } from "@/lib/contracts";
import { markSignVerified, isSignVerified, maskEmail } from "@/lib/signing";

async function load(token: string) {
  const sig = await signatureByToken(token);
  if (!sig) throw new Error("קישור חתימה לא תקין · Invalid signing link");
  return sig;
}
const jsonObj = (raw: string): Record<string, string> => { try { const v = JSON.parse(raw || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const completedOf = (c: { finalPdfPath: string | null; status: string }) => !!c.finalPdfPath && ["active", "renew", "expired"].includes(c.status);

export async function requestCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { L } = await getI18n();
    const sig = await load(str(fd, "token"));
    const block = signBlocker(sig);
    if (block && !completedOf(sig.contract)) return { ok: false, error: L("הקישור אינו פעיל לחתימה כרגע", "This link is not open for signing right now") };
    if (!sig.email) return { ok: false, error: L("לא הוגדר אימייל לחותם", "No email on file for this signer") };
    const recent = await db.portalOtp.count({ where: { purpose: "sign", refId: sig.id, createdAt: { gt: new Date(Date.now() - 15 * 60000) } } });
    if (recent >= 5) return { ok: false, error: L("נשלחו יותר מדי קודים. נסו שוב בעוד כמה דקות.", "Too many codes were sent. Try again in a few minutes.") };
    await sendOtp(sig.contract.organizationId, sig.email, "sign", { refId: sig.id, supplierId: sig.signerRole === "supplier" ? sig.contract.supplierId : undefined });
    return { ok: true, message: L(`קוד נשלח אל ${maskEmail(sig.email)}`, `Code sent to ${maskEmail(sig.email)}`), data: { sent: true } };
  });
}

export async function verifyCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { L } = await getI18n();
    const sig = await load(str(fd, "token"));
    const code = str(fd, "code").replace(/\D/g, "");
    if (code.length !== 6) return { ok: false, error: L("הקוד כולל 6 ספרות", "The code has 6 digits"), fieldErrors: { code: L("6 ספרות", "6 digits") } };
    const otp = await checkOtp(sig.email ?? "", "sign", code, sig.id);
    if (!otp) return { ok: false, error: L("הקוד שגוי או שפג תוקפו", "The code is wrong or expired"), fieldErrors: { code: L("קוד שגוי", "Wrong code") } };
    await markSignVerified(sig);
    await audit(null, { orgId: sig.contract.organizationId, actorName: sig.name, actorId: sig.userId, source: "portal", action: "contract.otp", entityType: "Contract", entityId: sig.contractId, entityLabel: sig.contract.number, after: { signer: sig.name, ip: await clientIp(), method: "email-otp" } });
    return { ok: true, message: L("הזהות אומתה", "Identity verified") };
  });
}

export async function signDocument(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { L } = await getI18n();
    const token = str(fd, "token");
    const sig = await load(token);
    if (!(await isSignVerified(sig))) return { ok: false, error: L("פג תוקף האימות — יש לאמת שוב את הזהות", "Verification expired — please verify again") };
    if (!str(fd, "consent")) return { ok: false, error: L("יש לאשר את הצהרת החתימה", "Please accept the signing statement"), fieldErrors: { consent: L("חובה", "Required") } };
    const h = await headers();
    const r = await applySignature(token, { imageData: str(fd, "imageData"), typedName: str(fd, "typedName"), ip: await clientIp(), userAgent: h.get("user-agent") ?? "", otpVerified: true, values: jsonObj(str(fd, "values")) });
    return { ok: true, message: r.completed ? L("החוזה נחתם על ידי כל הצדדים", "Signed by all parties") : L("החתימה נקלטה · תודה", "Signature received · thank you") };
  });
}

export async function declineDocument(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { L } = await getI18n();
    const token = str(fd, "token");
    const sig = await load(token);
    if (!(await isSignVerified(sig))) return { ok: false, error: L("פג תוקף האימות — יש לאמת שוב את הזהות", "Verification expired — please verify again") };
    const reason = str(fd, "reason");
    if (reason.length < 3) return { ok: false, error: L("נדרש נימוק", "A reason is required"), fieldErrors: { reason: L("נימוק חובה", "Reason required") } };
    const h = await headers();
    await declineSignature(token, reason, { ip: await clientIp(), userAgent: h.get("user-agent") ?? "" });
    return { ok: true, message: L("הסירוב נשלח לחברה", "Your decline was sent") };
  });
}
