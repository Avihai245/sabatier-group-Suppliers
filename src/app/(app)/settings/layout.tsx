import { requireUser } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { navGroups } from "./_shared/tabs";
import { SettingsNav } from "./_shared/client";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireUser();
  const { L } = await getI18n();
  const nav = navGroups(ctx, L);
  // someone who only reaches their own profile gets no settings menu at all
  if (!nav.groups.length) return <div>{children}</div>;
  return (
    <div className="lg:grid lg:grid-cols-[208px_minmax(0,1fr)] lg:items-start lg:gap-8">
      <SettingsNav overview={nav.overview} groups={nav.groups} title={L("הגדרות מערכת", "Settings")} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
