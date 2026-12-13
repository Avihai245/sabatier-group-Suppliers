import Link from "next/link";
import { requireUser, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Pill, Avatar, Notice, Card } from "@/components/ui";
import { ago, money, date } from "@/lib/format";
import { plural } from "@/lib/plural";
import { DEPARTMENTS } from "@/lib/status";
import { ACTIONS, ROLES, SCREENS, ROLE_DEFAULTS, ROLE_LABELS, privilegedConfig, type Role } from "@/lib/perms";
import { mayViewSettings, mayManageUsers } from "../_shared/guard";
import { ACTION_LABELS, SCREEN_LABELS } from "../_shared/labels";
import { ReauthBox } from "../_shared/client";
import { mediaUsers } from "@/app/(app)/media-budgets/access";
import { InviteUser, UserActions, type URow } from "./UsersClient";

export default async function UsersSettings({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const { status = "all", q = "" } = await searchParams;
  const O = ctx.org.id;
  const editable = mayManageUsers(ctx);
  const authed = recentlyAuthed(ctx);
  const [all, configs] = await Promise.all([
    db.user.findMany({ where: { organizationId: O }, orderBy: [{ status: "asc" }, { createdAt: "asc" }] }),
    db.roleConfig.findMany({ where: { organizationId: O } }),
  ]);
  const users = all.filter((u) => (status === "all" || u.status === status) && (!q || `${u.name} ${u.email} ${u.code}`.toLowerCase().includes(q.toLowerCase())));
  const roleLabel = (r: string) => { const rc = configs.find((c) => c.role === r); const d = ROLE_LABELS[r as Role] ?? [r, r]; return locale === "en" ? rc?.labelEn ?? d[1] : rc?.labelHe ?? d[0]; };
  const roleActions = Object.fromEntries(ROLES.map((r) => [r, { ...ROLE_DEFAULTS[r].actions, ...j(configs.find((c) => c.role === r)?.actions, {}) }]));
  const realAdminHere = ctx.realRole === "admin" && ctx.role === "admin";
  const roleScreensMap = Object.fromEntries(ROLES.map((r) => [r, { ...ROLE_DEFAULTS[r].screens, ...j<Record<string, string>>(configs.find((c) => c.role === r)?.screens, {}) }])) as Record<string, Record<string, string>>;
  const roleLimits = Object.fromEntries(ROLES.map((r) => { const rc = configs.find((c) => c.role === r); return [r, rc ? rc.approvalLimit : ROLE_DEFAULTS[r].approvalLimit]; }));
  const byId = new Map(all.map((u) => [u.id, u]));
  const mediaNames = mediaUsers(ctx).map((id) => byId.get(id)?.name).filter((n): n is string => !!n);
  const now = new Date();
  const rows: URow[] = users.map((u) => ({
    id: u.id, code: u.code, name: u.name, email: u.email, role: u.role, status: u.status, mfa: u.mfaEnabled, lastLogin: u.lastLoginAt?.toISOString() ?? null,
    approvalLimit: u.approvalLimit, departments: j<string[]>(u.departments, []), delegateId: u.delegateId, awayUntil: u.awayUntil?.toISOString() ?? null, overrides: j(u.permOverrides, {}), screens: j(u.screenOverrides, {}),
  }));
  const common = {
    // a user manager who is not an administrator is offered only the roles they may grant
    roles: ROLES.filter((r) => realAdminHere || !privilegedConfig(r, roleScreensMap[r], roleActions[r], roleLimits[r])).map((r) => ({ key: r, label: roleLabel(r) })),
    allRoles: ROLES.map((r) => ({ key: r, label: roleLabel(r) })),
    depts: DEPARTMENTS.map(([k, he, en]) => ({ key: k, label: locale === "en" ? en : he })),
    actions: ACTIONS.map((a) => ({ key: a, label: locale === "en" ? ACTION_LABELS[a][1] : ACTION_LABELS[a][0], note: "" })),
    screens: SCREENS.map((s) => ({ key: s, label: locale === "en" ? SCREEN_LABELS[s][1] : SCREEN_LABELS[s][0] })),
    roleScreens: Object.fromEntries(ROLES.map((r) => [r, { ...ROLE_DEFAULTS[r].screens, ...j<Record<string, string>>(configs.find((c) => c.role === r)?.screens, {}) }])),
    roleActions, roleLimits, people: all.filter((u) => u.status === "active").map((u) => ({ key: u.id, label: u.name })),
    authed, editable, isAdmin: ctx.realRole === "admin", meId: ctx.user.id, mediaNames,
  };
  const counts = { all: all.length, active: all.filter((u) => u.status === "active").length, invited: all.filter((u) => u.status === "invited").length, disabled: all.filter((u) => u.status === "disabled").length };
  const statusPill = (s: string) => s === "active" ? <Pill tone="ok" shape="solid">{L("פעיל", "Active")}</Pill> : s === "invited" ? <Pill tone="info" shape="hollow">{L("הוזמן", "Invited")}</Pill> : <Pill tone="neutral" shape="cross">{L("מושבת", "Disabled")}</Pill>;

  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("משתמשים", "Users")} subtitle={L("תפקידים, תקרות אישור וממלאי מקום — מאשר בחופשה הוא הסיבה הנפוצה ביותר לתקיעת תשלום. תפקיד משנים בחלון העריכה.", "Roles, approval limits and delegates — an approver on vacation is the most common reason a payment gets stuck. Change a role in the edit dialog.")}
        actions={editable ? <InviteUser roles={common.roles} depts={common.depts} screens={common.screens} roleScreens={common.roleScreens} mediaNames={mediaNames} isAdmin={ctx.realRole === "admin" && ctx.role === "admin"} /> : undefined} />
      {editable && !authed && <ReauthBox />}
      {!editable && <Notice tone="info">{L("צפייה בלבד — ניהול משתמשים דורש הרשאת ״ניהול משתמשים והרשאות״.", "Read-only — managing users requires the “Manage users & roles” permission.")}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        {(["all", "active", "invited", "disabled"] as const).map((s) => (
          <Link key={s} href={`/settings/users?status=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className="chip" aria-current={status === s ? "page" : undefined}>
            {{ all: L("הכל", "All"), active: L("פעילים", "Active"), invited: L("הוזמנו", "Invited"), disabled: L("מושבתים", "Disabled") }[s]} <span className="n">{counts[s]}</span>
          </Link>
        ))}
        <div className="flex-1" />
        <form className="flex gap-2"><input type="hidden" name="status" value={status} /><input name="q" defaultValue={q} className="inp inp-sm w-56" placeholder={L("חיפוש שם / אימייל…", "Search name / email…")} /><button className="btn btn-sm">{L("חיפוש", "Search")}</button></form>
      </div>

      <Card pad={false}>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr>
              <th>{L("משתמש", "User")}</th><th><span className="sr-only">{L("פעולות", "Actions")}</span></th><th>{L("תפקיד", "Role")}</th><th>{L("אבטחה", "Security")}</th><th>{L("סטטוס", "Status")}</th>
              <th>{L("כניסה אחרונה", "Last login")}</th><th>{L("תקרת אישור", "Approval limit")}</th>
            </tr></thead>
            <tbody>
              {rows.map((u, i) => {
                const del = u.delegateId ? byId.get(u.delegateId) : null;
                const away = u.awayUntil && new Date(u.awayUntil) > now;
                const ov = Object.keys(u.overrides).length;
                const lim = u.approvalLimit ?? roleLimits[u.role];
                const mfaNeeded = ctx.org.mfaRequired && (roleActions[u.role]?.pay || roleActions[u.role]?.verifyBank || u.role === "admin");
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={u.name} tone={i} />
                        <div className="min-w-0"><div className="font-medium">{u.name}{u.id === ctx.user.id && <span className="text-ink-3"> · {L("את/ה", "you")}</span>}</div><div className="ltr text-[12px] text-ink-3">{u.email}</div></div>
                      </div>
                    </td>
                    <td data-user={u.email}><UserActions key={`${u.id}:${u.role}:${u.status}:${JSON.stringify([u.screens, u.overrides, u.approvalLimit, u.delegateId, u.awayUntil, u.departments, u.name])}`} u={u} c={common} /></td>
                    <td className="min-w-[140px]">
                      <div>{roleLabel(u.role)}</div>
                      {Object.keys(u.screens).length > 0 && u.role !== "admin" && <div className="text-[12px] text-info-ink" data-testid="screens-badge">{L("מסכים אישיים", "Personal screens")}: {SCREENS.filter((x) => (u.screens[x] ?? common.roleScreens[u.role]?.[x] ?? "none") !== "none").length}/{SCREENS.length}</div>}
                      {ov > 0 && <div className="text-[12px] text-info-ink">{L(...plural(ov, "הרשאה אישית אחת", "{n} הרשאות אישיות", "1 personal permission", "{n} personal permissions"))}</div>}
                    </td>
                    <td>{u.mfa ? <Pill tone="ok" shape="solid">{L("אימות דו־שלבי", "Two-factor on")}</Pill> : <Pill tone={mfaNeeded ? "bad" : "warn"} shape="hollow">{L("ללא אימות דו־שלבי", "No two-factor")}</Pill>}</td>
                    <td>
                      {statusPill(u.status)}
                      {away && <div className="mt-1 text-[12px] text-warn-ink">{L("בחופשה עד", "Away until")} {date(u.awayUntil)}{del ? ` · ${L("ממלא מקום", "delegate")}: ${del.name}` : ""}</div>}
                    </td>
                    <td className="text-[12.5px] text-ink-2">{u.lastLogin ? ago(u.lastLogin, locale) : "—"}</td>
                    <td><span className="num">{lim == null ? L("ללא תקרה", "No limit") : lim === 0 ? "—" : money(lim)}</span>{u.approvalLimit != null && <span className="text-[11px] text-ink-3"> · {L("אישי", "personal")}</span>}</td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td colSpan={7} className="py-8 text-center text-ink-3">{L("אין משתמשים התואמים לסינון", "No users match the filter")} · <Link href="/settings/users" className="text-accent">{L("ניקוי", "Clear")}</Link></td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-[12.5px] text-ink-3">{L("שינוי תפקיד, תקרה או הרשאה אישית נרשם ביומן הביקורת ודורש אימות מחדש. בתפריט ⋯ של כל שורה: שליחת הזמנה מחדש, השבתה, וצפייה במערכת בתור התפקיד.", "Role, limit and personal-permission changes are audited and require re-authentication. Each row's ⋯ menu: resend invitation, disable, and view the system as that role.")}</p>
    </div>
  );
}
