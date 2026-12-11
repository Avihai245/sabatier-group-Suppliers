import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Card, Pill, KV } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { dateTime, ago, money } from "@/lib/format";
import { MfaEnroll } from "@/components/shell/MfaEnroll";
import { ProfileForm, PasswordForm, MfaDisable } from "./ProfileClient";
import { signOutOthersAction, revokeSessionAction } from "./actions";

function device(ua: string | null) {
  if (!ua) return "—";
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : ua.includes("Headless") ? "Headless" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return `${b}${os ? ` · ${os}` : ""}`;
}

export default async function ProfilePage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  const u = ctx.user;
  const sessions = await db.session.findMany({ where: { userId: u.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  const delegate = u.delegateId ? await db.user.findUnique({ where: { id: u.delegateId }, select: { name: true } }) : null;
  const mfaLocked = ctx.org.mfaRequired && (ctx.actions.pay || ctx.actions.verifyBank || ctx.realRole === "admin");
  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות", "Settings")} title={L("הפרופיל שלי", "My profile")} subtitle={<span>{ctx.roleLabel[locale === "en" ? 1 : 0]} · <span className="ltr">{u.email}</span></span>} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={L("פרטים והעדפות", "Details & preferences")}><ProfileForm u={{ name: u.name, email: u.email, locale: u.locale, theme: u.theme, digest: u.digest }} /></Card>
        <Card title={L("התפקיד שלי", "My role")}>
          <KV rows={[
            [L("תפקיד", "Role"), ctx.roleLabel[locale === "en" ? 1 : 0]],
            [L("תקרת אישור", "Approval limit"), ctx.approvalLimit == null ? L("ללא תקרה", "No limit") : ctx.approvalLimit === 0 ? "—" : <span className="num">{money(ctx.approvalLimit)}</span>],
            [L("ממלא מקום", "Delegate"), delegate?.name ?? "—"],
            [L("בחופשה עד", "Away until"), u.awayUntil && u.awayUntil > new Date() ? dateTime(u.awayUntil) : "—"],
            [L("כניסה אחרונה", "Last login"), u.lastLoginAt ? dateTime(u.lastLoginAt) : "—"],
          ]} />
          <div className="mt-2 text-[12px] text-ink-3">{L("שינוי תפקיד, תקרה או ממלא מקום — דרך מנהל המערכת (הגדרות ← משתמשים).", "Role, limit and delegate changes go through your administrator (Settings → Users).")}</div>
        </Card>
        <Card title={L("סיסמה", "Password")}><PasswordForm /></Card>
        <Card title={L("אימות דו־שלבי (MFA)", "Two-factor authentication (MFA)")} actions={u.mfaEnabled ? <Pill tone="ok" shape="solid">{L("פעיל", "On")}</Pill> : <Pill tone={mfaLocked ? "bad" : "warn"} shape="hollow">{L("כבוי", "Off")}</Pill>}>
          {u.mfaEnabled ? (
            <div className="space-y-3"><p className="text-[13px] text-ink-2">{L("הכניסה מוגנת בקוד מאפליקציית אימות (TOTP).", "Sign-in is protected by a code from an authenticator app (TOTP).")}</p><MfaDisable locked={mfaLocked} /></div>
          ) : (
            <div>
              <p className="text-[13px] text-ink-2">{L("סרקו את הקוד באפליקציית אימות (Google Authenticator, 1Password, Authy) והזינו את הקוד שמופיע.", "Scan the code with an authenticator app (Google Authenticator, 1Password, Authy) and enter the code it shows.")}</p>
              <MfaEnroll next="/settings/profile" />
            </div>
          )}
        </Card>
      </div>
      <Card title={L("התחברויות פעילות", "Active sessions")} subtitle={`${sessions.length} ${L("התחברויות", "sessions")}`} actions={sessions.length > 1 ? <ActionButton action={signOutOthersAction} size="sm" confirm={L("לנתק את כל ההתחברויות האחרות?", "Sign out all other sessions?")}>{L("ניתוק כל השאר", "Sign out others")}</ActionButton> : undefined} pad={false}>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>{L("מכשיר", "Device")}</th><th>IP</th><th>{L("התחברות", "Signed in")}</th><th>MFA</th><th>{L("תוקף", "Expires")}</th><th /></tr></thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>{device(s.userAgent)}{s.id === ctx.session.id && <span className="ms-2"><Pill tone="info">{L("נוכחית", "current")}</Pill></span>}</td>
                  <td className="ltr text-[12.5px]">{s.ip ?? "—"}</td>
                  <td className="text-[12.5px]" title={dateTime(s.createdAt)}>{ago(s.createdAt, locale)}</td>
                  <td>{s.mfaPassed ? <Pill tone="ok">✓</Pill> : "—"}</td>
                  <td className="text-[12.5px] text-ink-3">{dateTime(s.expiresAt)}</td>
                  <td className="text-end">{s.id !== ctx.session.id && <ActionButton action={revokeSessionAction} fields={{ id: s.id }} size="sm" variant="ghost">{L("ניתוק", "Sign out")}</ActionButton>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
