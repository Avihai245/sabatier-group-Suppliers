import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { db } from "@/lib/db";
import { PageHeader, Denied, Pill } from "@/components/ui";
import { monthLabel } from "@/lib/format";
import { SECTIONS } from "./_shared/tabs";
import { mayViewSettings } from "./_shared/guard";

export default async function SettingsHub() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const O = ctx.org.id;
  const [users, invited, rules, forms, outbox, lastJobs] = await Promise.all([
    db.user.count({ where: { organizationId: O, status: "active" } }),
    db.user.count({ where: { organizationId: O, status: "invited" } }),
    db.automationRule.count({ where: { organizationId: O, active: true } }),
    db.formTemplate.count({ where: { organizationId: O, active: true } }),
    db.emailOutbox.count({ where: { organizationId: O } }),
    db.auditEvent.findFirst({ where: { organizationId: O, action: "jobs.run" }, orderBy: { createdAt: "desc" } }),
  ]);
  const meta: Record<string, string | undefined> = {
    organization: `${L("חודש נעול", "Locked month")}: ${monthLabel(ctx.org.lockedMonth, locale)}`,
    users: `${users} ${L("פעילים", "active")}${invited ? ` · ${invited} ${L("הוזמנו", "invited")}` : ""}`,
    rules: `${rules} ${L("חוקים פעילים", "active rules")}`,
    forms: `${forms} ${L("תבניות פעילות", "active templates")}`,
    outbox: `${outbox} ${L("הודעות", "messages")}`,
    jobs: lastJobs ? `${L("ריצה אחרונה", "Last run")}: ${lastJobs.createdAt.toLocaleString("en-GB")}` : L("טרם רץ", "Never run"),
    branding: ctx.org.brandColor,
  };
  return (
    <div className="space-y-6">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("הגדרות הארגון", "Organization settings")} subtitle={L("מי רואה מה, איך זורמים אישורים, ואיך מידע נכנס למערכת", "Who sees what, how approvals flow, and how data gets in")} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {SECTIONS.filter((s) => s.show(ctx)).map((s) => (
          <Link key={s.key} href={s.href} className="card card-pad group block transition-colors hover:border-line-2">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-[15px] group-hover:text-accent">{L(s.he, s.en)}</h3>
              {meta[s.key] && <Pill>{meta[s.key]}</Pill>}
            </div>
            <p className="mt-1.5 text-[13px] text-ink-2">{L(s.descHe, s.descEn)}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
