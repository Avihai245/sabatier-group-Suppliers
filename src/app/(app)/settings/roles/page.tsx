import { requireUser, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Notice, Card } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { ROLES, SCREENS, SENSITIVE, ACTIONS, ROLE_DEFAULTS, ROLE_LABELS } from "@/lib/perms";
import { mayViewSettings, mayManageUsers } from "../_shared/guard";
import { SCREEN_LABELS, ACTION_LABELS, SENSITIVE_LABELS } from "../_shared/labels";
import { ReauthBox } from "../_shared/client";
import { viewAsRoleAction } from "../users/actions";
import { RolesMatrix, type RoleCfg } from "./RolesMatrix";

export default async function RolesSettings() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const editable = mayManageUsers(ctx) && ctx.realRole === "admin" && ctx.role === "admin";
  const authed = recentlyAuthed(ctx);
  const configs = await db.roleConfig.findMany({ where: { organizationId: ctx.org.id } });
  const counts = await db.user.groupBy({ by: ["role"], where: { organizationId: ctx.org.id, status: "active" }, _count: true });
  const initial: Record<string, RoleCfg> = {};
  for (const r of ROLES) {
    const d = ROLE_DEFAULTS[r], rc = configs.find((c) => c.role === r);
    initial[r] = {
      labelHe: rc?.labelHe ?? ROLE_LABELS[r][0], labelEn: rc?.labelEn ?? ROLE_LABELS[r][1],
      screens: { ...d.screens, ...j(rc?.screens, {}) }, sensitive: { ...d.sensitive, ...j(rc?.sensitive, {}) }, actions: { ...d.actions, ...j(rc?.actions, {}) },
      approvalLimit: rc ? rc.approvalLimit : d.approvalLimit,
    };
  }
  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("הרשאות ותפקידים", "Roles & permissions")} subtitle={L("מי רואה מה בכל מסך, אילו נתונים רגישים נחשפים ומה מותר לעשות", "Who sees what on each screen, which sensitive data is exposed and what each role may do")} />
      {editable && !authed && <ReauthBox />}
      {!editable && <Notice tone="info">{L("צפייה בלבד — רק מנהל מערכת משנה את מטריצת ההרשאות.", "Read-only — only an administrator changes the roles matrix.")}</Notice>}
      {ctx.role !== ctx.realRole && <Notice tone="warn">{L("את/ה צופה במערכת בתור תפקיד אחר — ההרשאות המוצגות הן של הארגון כולו.", "You are viewing as another role — the matrix shows the organization-wide configuration.")}</Notice>}

      <div className="grid gap-3 lg:grid-cols-2">
        <Notice tone="info" title={L("כלל שאינו ניתן לכיבוי · הפרדת סמכויות", "Non-disableable rule · segregation of duties")}>
          {L("המשתמש שאישר דרישה אינו יכול לסמן אותה כשולמה — נאכף בשרת, ללא קשר להרשאות שלמטה.", "The user who approved a request can never mark it paid — enforced on the server regardless of the permissions below.")} <span className="pill pill-neutral ms-1">{L("נעול", "Locked")}</span>
        </Notice>
        <Notice tone="info" title={L("כלל שאינו ניתן לכיבוי · אימות בנק", "Non-disableable rule · bank verification")}>
          {L("מי שהזין את פרטי חשבון הבנק אינו מי שמאמת אותם — נאכף בשרת.", "Whoever entered bank details is never the one who verifies them — enforced on the server.")} <span className="pill pill-neutral ms-1">{L("נעול", "Locked")}</span>
        </Notice>
      </div>

      {ctx.realRole === "admin" && (
        <Card title={L("צפייה בתור תפקיד", "View as role")} subtitle={L("בחירת תפקיד מדמה את המערכת מנקודת מבטו — מסכים שנחסמו יציגו ״אין הרשאה״ ונתונים רגישים יוסתרו.", "Simulate the system from a role's point of view — blocked screens show “no access” and sensitive data is hidden.")}>
          <div className="flex flex-wrap gap-2">
            {ROLES.filter((r) => r !== "admin").map((r) => (
              <ActionButton key={r} action={viewAsRoleAction} fields={{ role: r }} size="sm">
                {locale === "en" ? initial[r].labelEn : initial[r].labelHe} <span className="text-ink-3">· {counts.find((c) => c.role === r)?._count ?? 0}</span>
              </ActionButton>
            ))}
          </div>
        </Card>
      )}

      <RolesMatrix
        roles={[...ROLES]} initial={initial} editable={editable} authed={authed}
        screens={SCREENS.map((s) => ({ key: s, he: SCREEN_LABELS[s][0], en: SCREEN_LABELS[s][1] }))}
        sensitive={SENSITIVE.map((s) => ({ key: s, he: SENSITIVE_LABELS[s][0], en: SENSITIVE_LABELS[s][1] }))}
        actions={ACTIONS.map((a) => ({ key: a, he: ACTION_LABELS[a][0], en: ACTION_LABELS[a][1], noteHe: ACTION_LABELS[a][2], noteEn: ACTION_LABELS[a][3] }))}
      />
    </div>
  );
}
