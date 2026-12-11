import { requireUser } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Notice } from "@/components/ui";
import { logoUrl } from "@/lib/branding";
import { mayViewSettings, mayEditOrg } from "../_shared/guard";
import { BrandingEditor } from "./BrandingClient";

export default async function BrandingSettings() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const o = ctx.org;
  return (
    <div className="space-y-6">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("מיתוג", "Branding")} subtitle={L("לוגו, צבעים והודעת פתיחה — כך הספק פוגש את הארגון", "Logo, colours and welcome text — how suppliers meet your organization")} />
      {!mayEditOrg(ctx) && <Notice tone="info">{L("צפייה בלבד.", "Read-only.")}</Notice>}
      <BrandingEditor key={`${o.brandColor}${o.logoPath}${o.welcomeText}${o.welcomeTextEn}`} editable={mayEditOrg(ctx)} initial={{ orgName: o.name, orgNameEn: o.nameEn ?? "", brandColor: o.brandColor, welcomeText: o.welcomeText ?? "", welcomeTextEn: o.welcomeTextEn ?? "", logo: logoUrl(o) }} />
    </div>
  );
}
