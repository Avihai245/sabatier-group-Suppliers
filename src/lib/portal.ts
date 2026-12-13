import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { token, secureCookie } from "./auth";

// Supplier portal auth: email + one-time code (a link alone is not enough — spec §11).
export const PORTAL_COOKIE = "pr_portal";

export async function getPortalSupplier() {
  const c = await cookies();
  const t = c.get(PORTAL_COOKIE)?.value;
  if (!t) return null;
  const s = await db.portalSession.findUnique({ where: { token: t } });
  if (!s || s.expiresAt < new Date()) return null;
  return db.supplier.findUnique({ where: { id: s.supplierId }, include: { organization: true } });
}

/** Suppliers in these states cannot use the portal, even with a live session. */
export const BLOCKED_STATUSES = ["archived", "expired"];
export const portalOpen = (s: { portalEnabled: boolean; status: string }) => s.portalEnabled && !BLOCKED_STATUSES.includes(s.status);

export async function requirePortalSupplier() {
  const s = await getPortalSupplier();
  if (!s) redirect("/portal/login");
  return s;
}

export async function createPortalSession(supplierId: string) {
  const t = token();
  await db.portalSession.create({ data: { token: t, supplierId, expiresAt: new Date(Date.now() + 7 * 86400000) } });
  const c = await cookies();
  c.set(PORTAL_COOKIE, t, { httpOnly: true, sameSite: "lax", secure: secureCookie(), path: "/", maxAge: 7 * 86400 });
}

export async function destroyPortalSession() {
  const c = await cookies();
  const t = c.get(PORTAL_COOKIE)?.value;
  if (t) await db.portalSession.deleteMany({ where: { token: t } });
  c.delete(PORTAL_COOKIE);
}

// ───────────── in-memory request limiter (single instance) ─────────────
// Counts attempts per key in a sliding window. Used for portal sign-in code requests (identical for registered and
// unregistered addresses, so the answer never reveals which is which) and for public upload links.
const buckets = new Map<string, number[]>();

/** Record one attempt for `key`. Returns { ok: false, retryMinutes } once `max` attempts fall inside `windowMs`. */
export function limitHit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => t > now - windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return { ok: false as const, retryMinutes: Math.max(1, Math.ceil((hits[0] + windowMs - now) / 60000)) };
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (!v.some((t) => t > now - windowMs)) buckets.delete(k);
  return { ok: true as const, retryMinutes: 0 };
}

/** Only same-origin portal paths survive as a post-login destination (no "//host", no other app areas). */
export function safePortalNext(n: unknown) {
  const s = typeof n === "string" ? n : "";
  return /^\/portal(\/[A-Za-z0-9_\-/]*)?(\?[A-Za-z0-9_=&%.-]*)?(#[\w-]*)?$/.test(s) && !s.startsWith("/portal/login") && !s.includes("//") ? s : "/portal";
}
