import { requireUser, canView } from "@/lib/auth";
import { navCounts } from "@/lib/counts";
import { getI18n } from "@/i18n";
import { NAV, NAV_BOTTOM } from "@/components/shell/nav";
import { Shell } from "@/components/shell/Shell";
import { ROLES, ROLE_LABELS } from "@/lib/perms";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireUser();
  const { locale } = await getI18n();
  const counts = await navCounts(ctx);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => canView(ctx, i.screen)) })).filter((g) => g.items.length);
  const bottom = NAV_BOTTOM.filter((i) => canView(ctx, i.screen));
  return (
    <Shell
      groups={groups}
      bottom={bottom}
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
