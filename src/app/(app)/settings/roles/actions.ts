"use server";
import { db, j } from "@/lib/db";
import { audit } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { ROLES, SCREENS, SENSITIVE, ACTIONS, ROLE_DEFAULTS, ROLE_LABELS, type Access, type Role } from "@/lib/perms";
import { actionCtx, assertReauth, mayManageUsers } from "../_shared/guard";

type RoleCfg = { labelHe: string; labelEn: string; screens: Record<string, Access>; sensitive: Record<string, boolean>; actions: Record<string, boolean>; approvalLimit: number | null };

export async function saveRolesAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    // the roles matrix defines what every role may do: only a real administrator changes it
    const { ctx, L } = await actionCtx((c) => mayManageUsers(c) && c.realRole === "admin" && c.role === "admin");
    await assertReauth(ctx);
    const input = j<Record<string, RoleCfg>>(str(fd, "config"), {});
    const existing = await db.roleConfig.findMany({ where: { organizationId: ctx.org.id } });
    const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
    let changedRoles = 0;
    for (const role of ROLES) {
      const c = input[role];
      if (!c) continue;
      const d = ROLE_DEFAULTS[role];
      const screens = Object.fromEntries(SCREENS.map((s) => [s, (["full", "read", "none"] as const).includes(c.screens?.[s]) ? c.screens[s] : d.screens[s]]));
      const sensitive = Object.fromEntries(SENSITIVE.map((s) => [s, !!c.sensitive?.[s]]));
      const actions = Object.fromEntries(ACTIONS.map((a) => [a, !!c.actions?.[a]]));
      // lock-out protection: the admin role always keeps every screen, user management and rules
      if (role === "admin") { for (const sc of SCREENS) screens[sc] = "full"; actions.manageUsers = true; actions.manageRules = true; }
      const lim = c.approvalLimit === null || c.approvalLimit === undefined || String(c.approvalLimit) === "" ? null : Number(c.approvalLimit);
      if (lim !== null && (isNaN(lim) || lim < 0)) return { ok: false, error: L(`תקרת אישור לא תקינה (${role})`, `Invalid approval limit (${role})`) };
      const labelHe = (c.labelHe || ROLE_LABELS[role as Role][0]).trim().slice(0, 40), labelEn = (c.labelEn || ROLE_LABELS[role as Role][1]).trim().slice(0, 40);
      const rc = existing.find((x) => x.role === role);
      const prev: RoleCfg = rc
        ? { labelHe: rc.labelHe, labelEn: rc.labelEn, screens: { ...d.screens, ...j(rc.screens, {}) }, sensitive: { ...d.sensitive, ...j(rc.sensitive, {}) }, actions: { ...d.actions, ...j(rc.actions, {}) }, approvalLimit: rc.approvalLimit }
        : { labelHe: ROLE_LABELS[role][0], labelEn: ROLE_LABELS[role][1], screens: d.screens, sensitive: d.sensitive, actions: d.actions, approvalLimit: d.approvalLimit };
      const next: RoleCfg = { labelHe, labelEn, screens, sensitive, actions, approvalLimit: lim };
      const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
      for (const k of ["labelHe", "labelEn", "approvalLimit"] as const) if (prev[k] !== next[k]) { b[k] = prev[k]; a[k] = next[k]; }
      for (const group of ["screens", "sensitive", "actions"] as const) {
        for (const k of Object.keys(next[group])) {
          const pv = (prev[group] as Record<string, unknown>)[k], nv = (next[group] as Record<string, unknown>)[k];
          if (pv !== nv) { b[`${group}.${k}`] = pv; a[`${group}.${k}`] = nv; }
        }
      }
      if (!Object.keys(a).length) continue;
      changedRoles++;
      before[role] = b; after[role] = a;
      const data = { labelHe, labelEn, screens: JSON.stringify(screens), sensitive: JSON.stringify(sensitive), actions: JSON.stringify(actions), approvalLimit: lim };
      await db.roleConfig.upsert({ where: { organizationId_role: { organizationId: ctx.org.id, role } }, update: data, create: { organizationId: ctx.org.id, role, builtIn: true, ...data } });
    }
    if (!changedRoles) return { ok: true, message: L("אין שינויים לשמירה", "Nothing to save") };
    await audit(ctx, { action: "roles.updated", entityType: "RoleConfig", entityLabel: Object.keys(after).join(", "), before, after });
    return { ok: true, message: L(`ההרשאות נשמרו (${changedRoles} תפקידים) — השינוי חל מיד על כל המשתמשים בתפקיד`, `Permissions saved (${changedRoles} roles) — applies immediately to everyone in the role`) };
  });
}
