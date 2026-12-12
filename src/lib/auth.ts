// Session auth, RBAC context and server-side enforcement.
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { db, j } from "./db";
import { ROLE_DEFAULTS, ROLE_LABELS, SCREENS, restrictActions, type Access, type Action, type Role, type Screen, type Sensitive } from "./perms";
import type { Organization, User, Session } from "@prisma/client";

export const SESSION_COOKIE = "pr_session";
const SESSION_DAYS = 14;

export type Ctx = {
  user: User;
  org: Organization;
  session: Session;
  role: Role; // effective role (may be simulated by admin "view as")
  realRole: Role;
  screens: Record<Screen, Access>;
  sensitive: Record<Sensitive, boolean>;
  actions: Record<Action, boolean>;
  approvalLimit: number | null;
  roleLabel: [string, string];
};

export function token(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}
export function sha256(s: string | Buffer) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

/**
 * Client address for audit records. X-Forwarded-For is a list the client can prepend to, so only the entry written by
 * our own reverse proxy is trusted: the last one by default, or TRUSTED_PROXY_HOPS entries from the end when several
 * proxies sit in front of the app. (Without any proxy the header is whatever the client sent — deploy behind one.)
 */
export async function clientIp() {
  const h = await headers();
  const list = (h.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  return list[list.length - hops] || list[0] || h.get("x-real-ip") || "127.0.0.1";
}

/** Cookies are Secure whenever the app runs in production over https (APP_URL), i.e. everywhere but local http. */
export const secureCookie = () => process.env.NODE_ENV === "production" && !(process.env.APP_URL ?? "").startsWith("http://");

/** Server-side secret for HMACs. Production refuses to run on a missing or sample value. */
export function appSecret() {
  const s = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === "production" && (!s || s.length < 24 || s.startsWith("change-me"))) throw new Error("SESSION_SECRET is not set to a strong value");
  return s || "payrail-dev-secret";
}

const WINDOW_MS = 15 * 60000;
/** Brute-force guard: failed attempts are audit events; too many in 15 minutes for one account (or one address) locks further tries. */
export async function tooManyFailures(action: "auth.login_failed" | "auth.mfa_failed" | "auth.reauth_failed", key: { label?: string; actorId?: string; ip?: string }) {
  const since = new Date(Date.now() - WINDOW_MS);
  const [byKey, byIp] = await Promise.all([
    key.label || key.actorId ? db.auditEvent.count({ where: { action, createdAt: { gt: since }, ...(key.actorId ? { actorId: key.actorId } : { entityLabel: key.label }) } }) : 0,
    key.ip ? db.auditEvent.count({ where: { action, createdAt: { gt: since }, ip: key.ip } }) : 0,
  ]);
  return byKey >= 8 || byIp >= 40;
}

export async function createSession(userId: string, mfaPassed: boolean) {
  const h = await headers();
  const t = token();
  const s = await db.session.create({
    data: {
      token: t, userId, mfaPassed,
      ip: await clientIp(), userAgent: h.get("user-agent")?.slice(0, 250),
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86400000), reauthAt: new Date(),
    },
  });
  const c = await cookies();
  c.set(SESSION_COOKIE, t, { httpOnly: true, sameSite: "lax", secure: secureCookie(), path: "/", maxAge: SESSION_DAYS * 86400 });
  return s;
}

export async function destroySession() {
  const c = await cookies();
  const t = c.get(SESSION_COOKIE)?.value;
  if (t) await db.session.deleteMany({ where: { token: t } });
  c.delete(SESSION_COOKIE);
}

export async function verifyPassword(email: string, password: string) {
  const user = await db.user.findFirst({ where: { email: email.toLowerCase().trim(), status: "active" } });
  if (!user?.passwordHash) return null;
  const ok = await bcrypt.compare(password, user.passwordHash);
  return ok ? user : null;
}

export async function hashPassword(p: string) {
  return bcrypt.hash(p, 10);
}

async function loadRoleConfig(orgId: string, role: Role) {
  const rc = await db.roleConfig.findUnique({ where: { organizationId_role: { organizationId: orgId, role } } });
  const d = ROLE_DEFAULTS[role] ?? ROLE_DEFAULTS.viewer;
  return {
    screens: { ...d.screens, ...j(rc?.screens, {}) } as Record<Screen, Access>,
    sensitive: { ...d.sensitive, ...j(rc?.sensitive, {}) } as Record<Sensitive, boolean>,
    actions: { ...d.actions, ...j(rc?.actions, {}) } as Record<Action, boolean>,
    approvalLimit: rc ? rc.approvalLimit : d.approvalLimit,
    label: (rc ? [rc.labelHe, rc.labelEn] : ROLE_LABELS[role]) as [string, string],
  };
}

/** The session as stored, even when its second factor is still pending. Only the sign-in / MFA screens use this. */
export const getRawCtx = cache(loadCtx);

/** Why a signed-in session may not use the app yet: MFA code not entered, or MFA enrolment the organization requires. */
export function mfaBlock(ctx: Ctx): "verify" | "enroll" | null {
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) return "verify";
  if (ctx.org.mfaRequired && !ctx.user.mfaEnabled && (ctx.actions.pay || ctx.actions.verifyBank || ctx.realRole === "admin")) return "enroll";
  return null;
}

/**
 * Current session context or null (no redirect). A session that has not completed MFA counts as signed out here, so
 * every page, server action and route handler is closed to it by default. Memoized per request.
 */
export async function getCtx(): Promise<Ctx | null> {
  const ctx = await getRawCtx();
  return ctx && !mfaBlock(ctx) ? ctx : null;
}
async function loadCtx(): Promise<Ctx | null> {
  const c = await cookies();
  const t = c.get(SESSION_COOKIE)?.value;
  if (!t) return null;
  const session = await db.session.findUnique({ where: { token: t }, include: { user: { include: { organization: true } } } });
  if (!session || session.expiresAt < new Date() || session.user.status !== "active") return null;
  const { user } = session;
  const realRole = user.role as Role;
  const role = (realRole === "admin" && session.viewAsRole ? session.viewAsRole : realRole) as Role;
  const rc = await loadRoleConfig(user.organizationId, role);
  const actions = { ...rc.actions };
  // personal overrides (only when not simulating another role)
  if (role === realRole) Object.assign(actions, j<Record<string, boolean>>(user.permOverrides, {}));
  // personal screen access: which screens this user sees, on top of the role (never for admins, never while simulating)
  const screens = { ...rc.screens };
  let acts = actions;
  if (role === realRole && realRole !== "admin") {
    const so = j<Record<string, string>>(user.screenOverrides, {});
    for (const s of SCREENS) if (so[s] === "full" || so[s] === "read" || so[s] === "none") screens[s] = so[s] as Access;
    acts = restrictActions(actions, so, realRole) as typeof actions;
  }
  const { organization, ...u } = user;
  return {
    user: u as User, org: organization, session, role, realRole,
    screens, sensitive: rc.sensitive, actions: acts,
    approvalLimit: user.approvalLimit ?? rc.approvalLimit, roleLabel: rc.label,
  };
}

/** For pages: redirect to /login when signed out, to /mfa when MFA pending. */
export async function requireUser(): Promise<Ctx> {
  const ctx = await getRawCtx();
  if (!ctx) redirect("/login");
  const block = mfaBlock(ctx);
  if (block === "verify") redirect("/mfa");
  if (block === "enroll") redirect("/mfa/setup");
  if (!ctx.org.setupDone && ctx.realRole === "admin") {
    const h = await headers();
    const path = h.get("x-pathname") || "";
    if (!path.startsWith("/setup")) redirect("/setup");
  }
  return ctx;
}

export const canView = (ctx: Ctx, s: Screen) => ctx.screens[s] !== "none";
export const canEdit = (ctx: Ctx, s: Screen) => ctx.screens[s] === "full";
export const can = (ctx: Ctx, a: Action) => !!ctx.actions[a];
export const sees = (ctx: Ctx, s: Sensitive) => !!ctx.sensitive[s];

export class PermissionError extends Error {
  constructor(msg = "permission denied") { super(msg); this.name = "PermissionError"; }
}

/** For server actions: throws when not allowed. Enforcement lives on the server, not only in the UI. */
export async function requireAction(a: Action | null, screen?: Screen): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) throw new PermissionError("not signed in");
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) throw new PermissionError("mfa required");
  if (screen && ctx.screens[screen] !== "full") throw new PermissionError(`no edit access to ${screen}`);
  if (a && !ctx.actions[a]) throw new PermissionError(`missing permission: ${a}`);
  return ctx;
}

/** Sensitive actions require a re-auth within the last 15 minutes (spec §11). */
export function recentlyAuthed(ctx: Ctx) {
  return !!ctx.session.reauthAt && Date.now() - ctx.session.reauthAt.getTime() < 15 * 60000;
}
