import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { db } from "@/lib/db";
import { PageHeader, Denied, Pill } from "@/components/ui";
import { monthLabel, dateTime } from "@/lib/format";
import { plural } from "@/lib/plural";
import { SECTIONS, GROUPS } from "./_shared/tabs";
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
    users: `${L(...plural(users, "משתמש פעיל אחד", "{n} פעילים", "1 active", "{n} active"))}${invited ? ` · ${L(...plural(invited, "הזמנה אחת ממתינה", "{n} הוזמנו", "1 invited", "{n} invited"))}` : ""}`,
    rules: L(...plural(rules, "חוק פעיל אחד", "{n} חוקים פעילים", "1 active rule", "{n} active rules")),
    forms: L(...plural(forms, "תבנית פעילה אחת", "{n} תבניות פעילות", "1 active template", "{n} active templates")),
    outbox: L(...plural(outbox, "הודעה אחת", "{n} הודעות", "1 message", "{n} messages")),
    jobs: lastJobs ? `${L("ריצה אחרונה", "Last run")}: ${dateTime(lastJobs.createdAt)}` : L("טרם רץ", "Never run"),
  };
  return (
    <div className="space-y-6">
      <PageHeader kicker={ctx.org.name} title={L("הגדרות מערכת", "Settings")} subtitle={L("מי רואה מה, מי מאשר כל דרישה, ואיך מידע נכנס למערכת", "Who sees what, who approves each request, and how data gets in")} />
      {GROUPS.map((g) => {
        const items = SECTIONS.filter((s) => s.group === g.key && s.show(ctx));
        if (!items.length) return null;
        return (
          <section key={g.key} aria-label={L(g.he, g.en)}>
            <h2 className="mb-2 text-[13px] font-medium text-ink-3">{L(g.he, g.en)}</h2>
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {items.map((s) => (
                <Link key={s.key} href={s.href} className="card card-pad group block transition-colors hover:border-line-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="flex-1 text-[15px] group-hover:text-accent">{L(s.he, s.en)}</h3>
                    {meta[s.key] && <Pill>{meta[s.key]}</Pill>}
                  </div>
                  <p className="mt-1.5 text-[13px] text-ink-2">{L(s.descHe, s.descEn)}</p>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
