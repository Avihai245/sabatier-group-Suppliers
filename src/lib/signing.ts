// Short-lived proof that the holder of a signing link passed the email OTP (spec §11: a link alone is not enough).
// Stored as an HMAC-signed, httpOnly cookie per signature: `prs_<signatureId>` = `<expiresMs>.<hmac>`.
// The HMAC covers the current link token and signer email, so a resend (new token) or an email change revokes it.
import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";

const TTL_MIN = 30;
const secret = () => process.env.SESSION_SECRET || "payrail-dev-secret";
type SigRef = { id: string; token: string; email: string | null };
const mac = (s: SigRef, exp: number) => crypto.createHmac("sha256", secret()).update(`sign:${s.id}:${s.token}:${(s.email ?? "").toLowerCase()}:${exp}`).digest("base64url");
const name = (sigId: string) => `prs_${sigId}`;

export async function markSignVerified(sig: SigRef) {
  const exp = Date.now() + TTL_MIN * 60000;
  const c = await cookies();
  c.set(name(sig.id), `${exp}.${mac(sig, exp)}`, { httpOnly: true, sameSite: "lax", path: "/", maxAge: TTL_MIN * 60, secure: process.env.NODE_ENV === "production" && !!process.env.APP_URL?.startsWith("https") });
}

export async function isSignVerified(sig: SigRef) {
  const c = await cookies();
  const v = c.get(name(sig.id))?.value;
  if (!v) return false;
  const [e, h] = v.split(".");
  const exp = Number(e);
  if (!exp || exp < Date.now() || !h) return false;
  const want = mac(sig, exp);
  return want.length === h.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(h));
}

export async function clearSignVerified(sigId: string) {
  const c = await cookies();
  c.delete(name(sigId));
}

/** a***@domain.com */
export function maskEmail(e: string | null | undefined) {
  if (!e) return "—";
  const [u, d] = e.split("@");
  return `${u.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(6, u.length - 1)))}@${d}`;
}
