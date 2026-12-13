// Per-user sidebar: which items and section tabs this user sees (same rules as the screens themselves).
import "server-only";
import { canView, type Ctx } from "@/lib/auth";
import { hasMediaAccess, canManageMediaAccess } from "@/app/(app)/media-budgets/access";
import { NAV, NAV_BOTTOM, NAV_ADMIN, ROLE_CORE, type NavGroup, type NavItem, type NavSub } from "./nav";

/** A section route is open when its screen is, and the media-budget area only for its named users (and the admin who names them). */
export function subVisible(ctx: Ctx, s: NavSub) {
  if (s.media) return hasMediaAccess(ctx) || canManageMediaAccess(ctx);
  return canView(ctx, s.screen);
}

/** The item as this user sees it, or null when every screen behind it is closed. */
function resolveItem(ctx: Ctx, i: NavItem): (NavItem & { full: boolean }) | null {
  if (i.subs) {
    const subs = i.subs.filter((s) => subVisible(ctx, s));
    if (!subs.length) return null;
    const full = subs.some((s) => (s.media ? hasMediaAccess(ctx) : ctx.screens[s.screen] === "full"));
    return { ...i, href: subs[0].href, routes: subs.map((s) => s.href), screen: subs[0].screen, subs: undefined, full };
  }
  if (!canView(ctx, i.screen)) return null;
  return { ...i, routes: [i.href], full: ctx.screens[i.screen] === "full" };
}

export function resolveNav(ctx: Ctx) {
  const core = ctx.role === "admin" ? null : ROLE_CORE[ctx.role] ?? null;
  const more: NavItem[] = [];
  const strip = ({ full, ...i }: NavItem & { full: boolean }): NavItem => ({ ...i, count: i.key === "notifications" || full ? i.count : undefined }); // badges only where the user can act
  const groups: NavGroup[] = NAV.map((g) => {
    const items: NavItem[] = [];
    for (const raw of g.items) {
      const r = resolveItem(ctx, raw);
      if (!r) continue;
      if (core && !core.includes(r.key) && !r.full) more.push(strip(r));
      else items.push(strip(r));
    }
    return { ...g, items };
  }).filter((g) => g.items.length);
  if (more.length) groups.push({ key: "more", he: "עוד", en: "More", items: more, collapsible: true, defaultCollapsed: true });
  const bottom = NAV_BOTTOM.map((i) => resolveItem(ctx, i)).filter((x): x is NavItem & { full: boolean } => !!x).map(strip);
  const adminItems = NAV_ADMIN.items.map((i) => resolveItem(ctx, i)).filter((x): x is NavItem & { full: boolean } => !!x).map(strip);
  const admin: NavGroup | null = adminItems.length ? { ...NAV_ADMIN, items: adminItems } : null;
  return { groups, bottom, admin };
}

/** First screen this user may open (for users whose dashboard is hidden). */
export function firstScreen(ctx: Ctx) {
  const { groups, bottom, admin } = resolveNav(ctx);
  return [...groups.flatMap((g) => g.items), ...bottom, ...(admin?.items ?? [])].find((i) => i.href !== "/")?.href;
}

/** Visible tabs of a section, for the section tab bar. */
export function sectionTabs(ctx: Ctx, subs: NavSub[]) {
  return subs.filter((s) => subVisible(ctx, s));
}
