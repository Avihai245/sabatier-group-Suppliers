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
