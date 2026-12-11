import { requireUser } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { navTabs } from "./_shared/tabs";
import { SettingsNav } from "./_shared/client";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireUser();
  const { L } = await getI18n();
  return (
    <div>
      <SettingsNav tabs={navTabs(ctx, L)} />
      {children}
    </div>
  );
}
