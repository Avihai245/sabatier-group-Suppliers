"use server";
import { db, j } from "@/lib/db";
import { audit, diff } from "@/lib/audit";
import { run, str, numv, type ActionResult } from "@/lib/action";
import { token } from "@/lib/auth";
import { nextCode } from "../_shared/codes";
import { sendMail, appUrl, btn } from "@/lib/mail";
import { ROLES, ACTIONS, SCREENS, ROLE_LABELS, ROLE_DEFAULTS, FIN_POWERS, privilegedConfig, type Role } from "@/lib/perms";
import { DEPARTMENTS } from "@/lib/status";
import { redirect } from "next/navigation";
import { viewAs } from "@/app/actions/prefs";
import { actionCtx, assertReauth, mayManageUsers } from "../_shared/guard";
import type { Organization, User } from "@prisma/client";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function sendInvite(org: Organization, u: User, inviterName: string) {
  const link = appUrl(`/invite/${u.inviteToken}`);
  const [he, en] = ROLE_LABELS[u.role as Role] ?? [u.role, u.role];
  await sendMail(org.id, u.email, `הוזמנת ל־Payrail · ${org.name} · You're invited`,
    `<p>שלום ${u.name}, ${inviterName} הזמין/ה אותך למערכת Payrail של ${org.name} בתפקיד ${he}.</p><p>Hello ${u.name}, ${inviterName} invited you to ${org.nameEn || org.name}'s Payrail as ${en}.</p>${btn(link, "הגדרת סיסמה וכניסה · Set password & sign in")}<p style="font-size:12px;color:#78838f">${link}</p>`, "user-invite");
}

/** Personal screen access from the form: only known screens and levels survive. */
function parseScreens(raw: string) {
  const o = j<Record<string, unknown>>(raw, {});
  const clean: Record<string, string> = {};
  for (const s of SCREENS) if (o[s] === "full" || o[s] === "read" || o[s] === "none") clean[s] = o[s] as string;
  return clean;
}
/** Settings and the audit log are opened to a non-admin only by a real administrator. */
const ADMIN_GRANTED = ["settings", "audit"];

/**
 * Privileged roles: admin, or any role whose configuration opens settings or the audit log. Only a real administrator
 * assigns them, edits users who hold them, or changes personal permissions and approval limits — otherwise a user
 * manager could raise someone (or an accomplice) above themselves.
 */
async function privilegedRole(orgId: string, role: string) {
  if (role === "admin") return true;
  const rc = await db.roleConfig.findUnique({ where: { organizationId_role: { organizationId: orgId, role } } });
  const screens = { ...(ROLE_DEFAULTS[role as Role]?.screens ?? {}), ...j<Record<string, string>>(rc?.screens, {}) } as Record<string, string>;
  const actions = { ...(ROLE_DEFAULTS[role as Role]?.actions ?? {}), ...j<Record<string, boolean>>(rc?.actions, {}) } as Record<string, boolean>;
  return privilegedConfig(role, screens, actions, rc ? rc.approvalLimit : ROLE_DEFAULTS[role as Role]?.approvalLimit);
}
/** A user is privileged by role, or by personal overrides that grant the same powers or open settings / audit. */
async function privilegedUser(orgId: string, u: { role: string; permOverrides: string; screenOverrides: string }) {
  if (await privilegedRole(orgId, u.role)) return true;
  const o = j<Record<string, boolean>>(u.permOverrides, {}), sc = j<Record<string, string>>(u.screenOverrides, {});
  return FIN_POWERS.some((a) => o[a] === true) || ADMIN_GRANTED.some((s) => sc[s] && sc[s] !== "none");
}
const realAdmin = (ctx: { realRole: string; role: string }) => ctx.realRole === "admin" && ctx.role === "admin";

const parseDepts = (fd: FormData) => fd.getAll("departments").map(String).filter((d) => DEPARTMENTS.some((x) => x[0] === d));

export async function inviteUserAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageUsers);
    const name = str(fd, "name"), email = str(fd, "email").toLowerCase(), role = str(fd, "role") as Role;
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שדה חובה", "Required");
    if (!EMAIL.test(email)) fe.email = L("אימייל לא תקין", "Invalid email");
    if (!ROLES.includes(role)) fe.role = L("בחרו תפקיד", "Choose a role");
    const limit = numv(fd, "approvalLimit");
    if (!isNaN(limit) && limit < 0) fe.approvalLimit = L("סכום לא תקין", "Invalid amount");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    if (!realAdmin(ctx) && ROLES.includes(role) && (await privilegedRole(ctx.org.id, role))) return { ok: false, error: L("רק מנהל מערכת יכול להזמין משתמש בתפקיד זה (מנהל, הגדרות או יומן ביקורת)", "Only an administrator can invite a user with this role (admin, settings or audit access)"), fieldErrors: { role: L("דורש מנהל מערכת", "Requires an administrator") } };
    if (!realAdmin(ctx) && !isNaN(limit)) return { ok: false, error: L("רק מנהל מערכת קובע תקרת אישור אישית", "Only an administrator sets a personal approval limit"), fieldErrors: { approvalLimit: L("דורש מנהל מערכת", "Requires an administrator") } };
    const screens = role === "admin" ? {} : parseScreens(str(fd, "screens"));
    if (ctx.realRole !== "admin" && ADMIN_GRANTED.some((s) => screens[s] && screens[s] !== "none")) return { ok: false, error: L("רק מנהל מערכת יכול לפתוח את מסכי ההגדרות ויומן הביקורת", "Only an administrator can open the settings and audit screens") };
    if (role === "admin" || Object.keys(screens).length) await assertReauth(ctx);
    const exists = await db.user.findFirst({ where: { organizationId: ctx.org.id, email } });
    if (exists) return { ok: false, error: L("משתמש עם אימייל זה כבר קיים", "A user with this email already exists"), fieldErrors: { email: L("כבר קיים", "Already exists") } };
    const u = await db.user.create({
      data: {
        organizationId: ctx.org.id, code: await nextCode(ctx.org.id, "USR"), name, email, role, status: "invited", inviteToken: token(24), inviteSentAt: new Date(),
        departments: JSON.stringify(parseDepts(fd)), approvalLimit: isNaN(limit) ? null : limit, locale: str(fd, "locale") === "en" ? "en" : "he",
        screenOverrides: JSON.stringify(screens),
      },
    });
    await sendInvite(ctx.org, u, ctx.user.name);
    await audit(ctx, { action: "user.invited", entityType: "User", entityId: u.id, entityLabel: `${u.name} <${u.email}>`, after: { role, departments: j(u.departments, []), approvalLimit: u.approvalLimit, ...(Object.keys(screens).length ? { screens } : {}) } });
    return { ok: true, message: L(`${u.name} הוזמן/ה · ההזמנה נשלחה ל־${email}`, `${u.name} invited · invitation sent to ${email}`) };
  });
}

export async function resendInviteAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageUsers);
    const u = await db.user.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id, status: "invited" } });
    if (!u) return { ok: false, error: L("ההזמנה אינה פעילה", "Invitation is not pending") };
    const fresh = await db.user.update({ where: { id: u.id }, data: { inviteToken: token(24), inviteSentAt: new Date() } }); // old link stops working
    await sendInvite(ctx.org, fresh, ctx.user.name);
    await audit(ctx, { action: "user.invite_resent", entityType: "User", entityId: u.id, entityLabel: `${u.name} <${u.email}>` });
    return { ok: true, message: L(`ההזמנה נשלחה שוב ל־${u.email}`, `Invitation re-sent to ${u.email}`) };
  });
}

export async function setUserStatusAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageUsers);
    const u = await db.user.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!u) return { ok: false, error: L("משתמש לא נמצא", "User not found") };
    const to = str(fd, "status") === "disabled" ? "disabled" : u.passwordHash ? "active" : "invited";
    if (u.id === ctx.user.id) return { ok: false, error: L("אי אפשר להשבית את עצמך", "You can't disable yourself") };
    if (!realAdmin(ctx) && (await privilegedUser(ctx.org.id, u))) return { ok: false, error: L("רק מנהל מערכת יכול לשנות סטטוס של משתמש בתפקיד זה", "Only an administrator can change the status of a user with this role") };
    if (to === "disabled" && u.role === "admin") {
      const admins = await db.user.count({ where: { organizationId: ctx.org.id, role: "admin", status: "active" } });
      if (admins <= 1) return { ok: false, error: L("חייב להישאר לפחות מנהל מערכת פעיל אחד", "At least one active admin must remain") };
    }
    await db.user.update({ where: { id: u.id }, data: { status: to } });
    if (to === "disabled") {
      await db.session.deleteMany({ where: { userId: u.id } });
      // one-time links mailed to this user stop working too
      await db.approvalStep.updateMany({ where: { approverId: u.id, decision: "pending" }, data: { emailToken: null } });
    }
    await audit(ctx, { action: to === "disabled" ? "user.disabled" : "user.enabled", entityType: "User", entityId: u.id, entityLabel: `${u.name} <${u.email}>`, before: { status: u.status }, after: { status: to } });
    return { ok: true, message: to === "disabled" ? L(`${u.name} הושבת/ה — כל ההתחברויות נותקו`, `${u.name} disabled — all sessions signed out`) : L(`${u.name} הופעל/ה מחדש`, `${u.name} re-enabled`) };
  });
}

/** Edit a user. Role / approval limit / personal overrides are permission changes → re-auth required. */
export async function updateUserAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageUsers);
    const u = await db.user.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!u) return { ok: false, error: L("משתמש לא נמצא", "User not found") };
    const fe: Record<string, string> = {};
    const data: Record<string, unknown> = {};
    if (fd.has("name")) { const n = str(fd, "name"); if (!n) fe.name = L("שדה חובה", "Required"); else data.name = n; }
    if (fd.has("role")) {
      const role = str(fd, "role") as Role;
      if (!ROLES.includes(role)) fe.role = L("תפקיד לא תקין", "Invalid role");
      else data.role = role;
    }
    if (fd.has("approvalLimit")) {
      const raw = str(fd, "approvalLimit"), lim = numv(fd, "approvalLimit");
      if (raw && (isNaN(lim) || lim < 0)) fe.approvalLimit = L("סכום לא תקין", "Invalid amount");
      else data.approvalLimit = raw ? lim : null;
    }
    if (fd.has("deptsField")) data.departments = JSON.stringify(parseDepts(fd));
    if (fd.has("delegateId")) {
      const d = str(fd, "delegateId");
      if (d && d === u.id) fe.delegateId = L("ממלא מקום לא יכול להיות המשתמש עצמו", "A user can't delegate to themselves");
      else if (d && d === ctx.user.id && d !== u.delegateId && !realAdmin(ctx)) fe.delegateId = L("אי אפשר למנות את עצמך כממלא מקום — רק מנהל מערכת", "You can't make yourself someone's delegate — only an administrator can");
      else if (d && !(await db.user.findFirst({ where: { id: d, organizationId: ctx.org.id, status: "active" } }))) fe.delegateId = L("משתמש לא פעיל", "Not an active user");
      else data.delegateId = d || null;
    }
    if (fd.has("awayUntil")) {
      const a = str(fd, "awayUntil");
      const dt = a ? new Date(`${a}T23:59:59`) : null;
      if (dt && isNaN(dt.getTime())) fe.awayUntil = L("תאריך לא תקין", "Invalid date");
      else data.awayUntil = dt;
      if (dt && !(data.delegateId ?? u.delegateId)) fe.delegateId = L("בחופשה נדרש ממלא מקום", "A delegate is required while away");
    }
    if (fd.has("overrides")) {
      const o = j<Record<string, unknown>>(str(fd, "overrides"), {});
      const clean: Record<string, boolean> = {};
      for (const a of ACTIONS) if (typeof o[a] === "boolean") clean[a] = o[a] as boolean;
      data.permOverrides = JSON.stringify(clean);
    }
    if (fd.has("screens")) {
      const screens = ((data.role as string | undefined) ?? u.role) === "admin" ? {} : parseScreens(str(fd, "screens"));
      data.screenOverrides = JSON.stringify(screens);
      const before = j<Record<string, string>>(u.screenOverrides, {});
      const changed = SCREENS.filter((s) => (before[s] ?? "") !== (screens[s] ?? ""));
      if (changed.length && u.id === ctx.user.id) return { ok: false, error: L("אי אפשר לשנות את הגישה למסכים של עצמך", "You can't change your own screen access") };
      // closing settings/audit (or clearing an override back to the non-privileged role default) is allowed; opening them is not
      if (ctx.realRole !== "admin" && changed.some((s) => ADMIN_GRANTED.includes(s) && screens[s] && screens[s] !== "none")) return { ok: false, error: L("רק מנהל מערכת יכול לשנות גישה למסכי ההגדרות ויומן הביקורת", "Only an administrator can change access to the settings and audit screens") };
    } else if (data.role === "admin") data.screenOverrides = "{}";
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };

    const d = diff(u as unknown as Record<string, unknown>, data);
    if (!d.changed) return { ok: true, message: L("אין שינויים", "No changes") };
    const permChange = ["role", "approvalLimit", "permOverrides", "screenOverrides"].some((k) => k in d.after);
    if (permChange) await assertReauth(ctx);
    if (!realAdmin(ctx)) {
      const deny = (he: string, en: string) => ({ ok: false as const, error: L(he, en) });
      if (await privilegedUser(ctx.org.id, u)) return deny("רק מנהל מערכת יכול לערוך משתמש בתפקיד מנהל, הגדרות או יומן ביקורת", "Only an administrator can edit a user with admin, settings or audit access");
      if ("role" in d.after && (await privilegedRole(ctx.org.id, String(data.role)))) return deny("רק מנהל מערכת יכול להקצות תפקיד זה", "Only an administrator can assign this role");
      if ("permOverrides" in d.after || "approvalLimit" in d.after) return deny("רק מנהל מערכת משנה הרשאות פעולה אישיות ותקרות אישור", "Only an administrator changes personal action permissions and approval limits");
    }
    if (u.id === ctx.user.id && ("permOverrides" in d.after || "approvalLimit" in d.after)) return { ok: false, error: L("אי אפשר לשנות את ההרשאות או תקרת האישור של עצמך", "You can't change your own permissions or approval limit") };
    if ("role" in d.after && u.id === ctx.user.id) return { ok: false, error: L("אי אפשר לשנות את התפקיד של עצמך", "You can't change your own role") };
    if ("role" in d.after && u.role === "admin" && u.status === "active") {
      const admins = await db.user.count({ where: { organizationId: ctx.org.id, role: "admin", status: "active" } });
      if (admins <= 1) return { ok: false, error: L("חייב להישאר לפחות מנהל מערכת פעיל אחד", "At least one active admin must remain") };
    }
    await db.user.update({ where: { id: u.id }, data });
    await audit(ctx, { action: permChange ? "user.permissions" : "user.updated", entityType: "User", entityId: u.id, entityLabel: `${u.name} <${u.email}>`, before: d.before, after: d.after });
    return { ok: true, message: L(`${u.name} עודכן/ה`, `${u.name} updated`) };
  });
}

/** Admin "view as": simulate this user's role (navigation, screens, sensitive data). */
export async function viewAsRoleAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx((c) => c.realRole === "admin");
    const role = str(fd, "role");
    if (!ROLES.includes(role as Role)) return { ok: false, error: L("תפקיד לא תקין", "Invalid role") };
    await viewAs(role);
    void ctx;
    // server-side redirect: the current settings page may be hidden for the simulated role (client would unmount)
    redirect("/");
  });
}
