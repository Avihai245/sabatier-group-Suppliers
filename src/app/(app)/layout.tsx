import { requireUser } from "@/lib/auth";
import { navCounts } from "@/lib/counts";
import { getI18n } from "@/i18n";
import { resolveNav } from "@/components/shell/resolve";
import { Shell } from "@/components/shell/Shell";
import { ROLES, ROLE_LABELS } from "@/lib/perms";
import { settleNotifications } from "@/app/(app)/notifications/settle";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireUser();
  const { locale } = await getI18n();
  await settleNotifications(ctx); // tasks already done elsewhere no longer count as unread
  const counts = await navCounts(ctx);
  const { groups, bottom, admin } = resolveNav(ctx);
  return (
    <Shell
      groups={groups}
      bottom={bottom}
      admin={admin}
      counts={counts}
      user={{ name: ctx.user.name, email: ctx.user.email, role: ctx.role, realRole: ctx.realRole, roleLabel: locale === "en" ? ctx.roleLabel[1] : ctx.roleLabel[0] }}
      org={{ name: locale === "en" ? ctx.org.nameEn || ctx.org.name : ctx.org.name, brand: ctx.org.brandColor }}
      roles={ROLES.map((r) => ({ key: r, label: locale === "en" ? ROLE_LABELS[r][1] : ROLE_LABELS[r][0] }))}
      canAi={!!ctx.actions.useAi}
    >
      {children}
    </Shell>
  );
}
