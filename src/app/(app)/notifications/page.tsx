import Link from "next/link";
import { requireUser, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { ago } from "@/lib/format";
import { plural } from "@/lib/plural";
import { Card, PageHeader, Empty } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { getSlackWebhook } from "@/lib/slack";
import { NOTIF_EVENTS, displayKind, receivable } from "./events";
import { NotifList, PrefMatrix } from "./NotifClient";
import { markAllRead } from "./actions";
import { settleNotifications } from "./settle";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  const sp = await searchParams;
  await settleNotifications(ctx);
  const [raw, prefsRaw, slack] = await Promise.all([
    db.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.notificationPref.findMany({ where: { userId: ctx.user.id } }),
    getSlackWebhook(ctx.org.id),
  ]);
  const all = raw.map((n) => ({ ...n, kind: displayKind(n) }));
  const kinds = NOTIF_EVENTS.filter((e) => all.some((n) => n.kind === e.key));
  const f = sp.f === "unread" || kinds.some((k) => k.key === sp.f) ? sp.f! : "all";
  const unread = all.filter((n) => !n.read).length;
  const list = all.filter((n) => (f === "all" ? true : f === "unread" ? !n.read : n.kind === f));
  const filters = [
    { key: "all", label: L("הכל", "All"), n: all.length },
    { key: "unread", label: L("לא נקראו", "Unread"), n: unread },
    ...kinds.map((k) => ({ key: k.key, label: locale === "en" ? k.en : k.he, n: all.filter((n) => n.kind === k.key).length })),
  ];
  // only the event types this role can receive at all
  const can = new Set(receivable(ctx));
  const prefs = NOTIF_EVENTS.filter((e) => e.key !== "system" && can.has(e.key)).map((e) => {
    const p = prefsRaw.find((x) => x.event === e.key);
    return { event: e.key, email: p ? p.email : ["approval", "ready", "exception", "bank"].includes(e.key), app: p ? p.app : true, slack: p ? p.slack : false };
  });
  const admin = canEdit(ctx, "settings");

  return (
    <div className="space-y-6">
      <PageHeader title={L("התראות", "Notifications")}
        subtitle={unread ? L(...plural(unread, "התראה אחת שלא נקראה", "{n} התראות שלא נקראו", "1 unread notification", "{n} unread notifications")) : L("אין התראות שלא נקראו", "No unread notifications")}
        actions={unread > 0 ? <ActionButton action={markAllRead}>{L("סימון הכל כנקרא", "Mark all read")}</ActionButton> : undefined} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
        <Card pad={false}>
          <div className="flex flex-wrap gap-1.5 border-b border-line px-5 py-3">
            {filters.map((x) => (
              <Link key={x.key} href={x.key === "all" ? "/notifications" : `/notifications?f=${x.key}`} scroll={false} className="chip" aria-current={f === x.key ? "page" : undefined}>
                {x.label} <span className="n num">{x.n}</span>
              </Link>
            ))}
          </div>
          {list.length === 0 ? (
            f === "unread" || (f === "all" && all.length > 0) ? (
              <Empty tone="positive" title={L("אין התראות שלא נקראו", "No unread notifications")} body={L("כל ההתראות טופלו. התראות חדשות יופיעו כאן.", "Everything is handled. New notifications will show up here.")}
                action={all.length > 0 ? <Link className="btn btn-sm" href="/notifications">{L("הצגת כל ההתראות", "Show all notifications")}</Link> : undefined} />
            ) : f === "all" ? (
              <Empty tone="positive" title={L("אין עדיין התראות", "No notifications yet")} body={L("התראות על אישורים, חריגות ותשלומים יופיעו כאן.", "Approvals, exceptions and payments will show up here.")} />
            ) : (
              <Empty title={L("אין התראות מסוג זה", "No notifications of this kind")} action={<Link className="btn btn-sm" href="/notifications">{L("ניקוי סינון", "Clear filter")}</Link>} />
            )
          ) : (
            <NotifList items={list.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, read: n.read, when: ago(n.createdAt, locale) }))} />
          )}
        </Card>

        <div className="space-y-4">
          <Card title={L("איך לקבל התראות", "How to receive notifications")} subtitle={L("מייל · במערכת · Slack", "Email · in-app · Slack")} pad={false}>
            <PrefMatrix prefs={prefs} digest={ctx.user.digest} slackReady={!!slack} />
            <div className="border-t border-line px-3 py-2.5 text-[12px] text-ink-3">
              {slack ? L("Slack מחובר: התראות שסימנת ל־Slack נשלחות לערוץ הארגוני.", "Slack is connected: notifications you set to Slack go to the organization channel.")
                : L("Slack עדיין לא חובר לארגון, ולכן העמודה נשמרת בלבד.", "Slack isn't connected for the organization yet, so that column is only stored.")}
              {admin && <> <Link href="/settings/integrations" className="text-accent underline-offset-2 hover:underline">{L("הגדרת Slack באינטגרציות", "Set up Slack in Integrations")}</Link></>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
