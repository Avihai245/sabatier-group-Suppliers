// Shared tab bars for sections that are one item in the sidebar:
//   "דוחות ותובנות" (/reports, /analytics, /forecast, /calendar) · "מדיה" (/ads, /media-budgets) · "לקוחות" (/clients, /partners).
// Each page of the section renders its bar at the top: <InsightsTabs current="/reports" />. Tabs follow the same access
// rules as the sidebar (a closed screen has no tab; media budgets only for the named users).
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { sectionTabs } from "@/components/shell/resolve";
import { SECTION_CLIENTS, SECTION_INSIGHTS, SECTION_MEDIA, type NavSub } from "@/components/shell/nav";

async function SectionTabs({ subs, current, he, en }: { subs: NavSub[]; current: string; he: string; en: string }) {
  const ctx = await requireUser();
  const { L } = await getI18n();
  const tabs = sectionTabs(ctx, subs);
  if (tabs.length < 2) return null; // a single screen needs no tab bar
  return (
    <nav className="tabs" aria-label={L(he, en)}>
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className="tab" aria-current={t.href === current ? "page" : undefined}>{L(t.he, t.en)}</Link>
      ))}
    </nav>
  );
}

export function InsightsTabs({ current }: { current: "/reports" | "/analytics" | "/forecast" | "/calendar" }) {
  return <SectionTabs subs={SECTION_INSIGHTS} current={current} he="דוחות ותובנות" en="Reports & insights" />;
}

export function MediaTabs({ current }: { current: "/ads" | "/media-budgets" }) {
  return <SectionTabs subs={SECTION_MEDIA} current={current} he="מדיה" en="Media" />;
}

export function ClientsTabs({ current }: { current: "/clients" | "/partners" }) {
  return <SectionTabs subs={SECTION_CLIENTS} current={current} he="לקוחות" en="Clients" />;
}
