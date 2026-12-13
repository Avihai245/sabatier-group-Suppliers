import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Card, Pill, Notice } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { dateTime, ago } from "@/lib/format";
import { parseReport } from "@/lib/jobs";
import { mayViewSettings, mayEditOrg } from "../_shared/guard";
import { runJobsAction } from "./actions";

const JOBS: Record<string, [string, string, string, string]> = {
  sla: ["זמן יעד והסלמה", "SLA & escalation", "תזכורת למאשר אחרי זמן היעד; מעל פי 2 — העברה לממלא מקום או לדרג הבא + חריגת זמן יעד", "Reminder after SLA; over 2× — reassign to delegate or next level + SLA exception"],
  documents: ["תוקף מסמכים", "Document expiry", "עדכון סטטוס לפי תוקף (30 יום) והתראה לספק ולאחראי", "Recompute status by validity (30 days) and notify supplier and owner"],
  receipts: ["קבלות אחרי תשלום", "Receipts after payment", "תזכורות לספק ביום 3/7/14; אחרי 3 — חריגה", "Supplier reminders on day 3/7/14; after 3 — exception"],
  invitations: ["הזמנות ספקים", "Supplier invitations", "תזכורת ביום 3 ו־7; פקיעה בתום התוקף", "Reminders on day 3 and 7; expiry when the link lapses"],
  recurring: ["התחייבויות חוזרות", "Recurring commitments", "אין דרישה לחודש אחרי יום החיוב+5 — חריגת פער", "No request this month after billing day +5 — gap exception"],
  overdue: ["תשלומים באיחור", "Overdue payments", "מאושר/מתוזמן שעבר את מועד התשלום — חריגה", "Approved/scheduled past due date — exception"],
  contracts: ["חוזים", "Contracts", "30 יום לפני סיום — לחידוש; אחרי — פג", "30 days before end — renew; after — expired"],
  digest: ["סיכום יומי", "Daily digest", "מייל אחד עם ההתראות שלא נקראו למי שבחר סיכום יומי", "One email of unread notifications for digest users"],
  webhooks: ["Webhooks", "Webhooks", "ניסיון חוזר למשלוחים שנכשלו", "Retry failed deliveries"],
  database: ["מסד נתונים", "Database", "רענון סטטיסטיקות לבחירת אינדקסים", "Refresh query-planner statistics"],
  lock: ["נעילה", "Lock", "ריצה מקבילה דולגה", "Overlapping run skipped"],
};

export default async function JobsPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const runs = await db.auditEvent.findMany({ where: { organizationId: ctx.org.id, action: "jobs.run" }, orderBy: { createdAt: "desc" }, take: 6 });
  const last = runs[0];
  const report = parseReport(last?.after);
  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("משימות מתוזמנות", "Scheduled jobs")} subtitle={L("רצות פעם ביום; ריצה חוזרת אינה משכפלת תזכורות או חריגות", "Run once a day; running again never duplicates reminders or exceptions")}
        actions={mayEditOrg(ctx) ? <ActionButton action={runJobsAction} variant="primary">{L("הרצת המשימות היומיות עכשיו", "Run daily jobs now")}</ActionButton> : undefined} />
      <Card title={L("ריצה אחרונה", "Last run")} subtitle={last ? <>{dateTime(last.createdAt)} · {ago(last.createdAt, locale)} · {last.actorName} · {last.source}</> : L("המשימות טרם הורצו", "Jobs have not run yet")} pad={false}>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>{L("משימה", "Job")}</th><th>{L("מה היא עושה", "What it does")}</th><th>{L("פעולות", "Actions")}</th><th>{L("פירוט", "Detail")}</th></tr></thead>
            <tbody>
              {Object.entries(JOBS).map(([k, [he, en, dhe, den]]) => {
                const r = report.find((x) => x.name === k);
                return (
                  <tr key={k}>
                    <td className="font-medium">{locale === "en" ? en : he}</td>
                    <td className="max-w-[420px] text-[12.5px] text-ink-2">{locale === "en" ? den : dhe}</td>
                    <td>{r ? <Pill tone={r.note?.startsWith("error") ? "bad" : r.affected ? "info" : "neutral"}>{r.affected}</Pill> : "—"}</td>
                    <td className="ltr text-[12px] text-ink-3">{r?.note ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      {runs.length > 1 && (
        <Card title={L("ריצות קודמות", "Previous runs")}>
          <ul className="space-y-1 text-[13px]">
            {runs.slice(1).map((r) => <li key={r.id} className="flex gap-3"><span className="text-ink-2">{dateTime(r.createdAt)}</span><span>{r.actorName}</span><span className="text-ink-3">{parseReport(r.after).reduce((s, x) => s + x.affected, 0)} {L("פעולות", "actions")}</span></li>)}
          </ul>
        </Card>
      )}
      <Notice tone="info" title={L("הרצה אוטומטית", "Automatic schedule")}>
        <span>{L("הגדירו CRON_SECRET בסביבה וקראו פעם ביום ל־", "Set CRON_SECRET in the environment and call once a day: ")}</span>
        <code className="ltr block mt-1 text-[12px]">curl -X POST -H &quot;x-cron-secret: $CRON_SECRET&quot; {process.env.APP_URL || "http://localhost:3000"}/api/cron</code>
        <span className="mt-1 block">{process.env.CRON_SECRET ? L("CRON_SECRET מוגדר.", "CRON_SECRET is set.") : L("CRON_SECRET אינו מוגדר — נקודת הקצה כבויה.", "CRON_SECRET is not set — the endpoint is disabled.")}</span>
      </Notice>
    </div>
  );
}
