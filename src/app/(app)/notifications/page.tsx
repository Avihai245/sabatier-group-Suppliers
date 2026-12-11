import Link from "next/link";
import { requireUser, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { ago } from "@/lib/format";
import { Card, PageHeader, Empty, Pill } from "@/components/ui";
import { ActionButton, ActionForm, SubmitButton } from "@/components/ui/client";
import { getSlackWebhook } from "@/lib/slack";
import { NOTIF_EVENTS } from "./events";
import { NotifList, PrefMatrix } from "./NotifClient";
import { markAllRead, saveSlackWebhook, testSlack } from "./actions";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  const sp = await searchParams;
  const [all, prefsRaw, slack] = await Promise.all([
    db.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.notificationPref.findMany({ where: { userId: ctx.user.id } }),
    getSlackWebhook(ctx.org.id),
  ]);
  const kinds = NOTIF_EVENTS.filter((e) => all.some((n) => n.kind === e.key));
  const f = sp.f === "unread" || kinds.some((k) => k.key === sp.f) ? sp.f! : "all";
  const unread = all.filter((n) => !n.read).length;
  const list = all.filter((n) => (f === "all" ? true : f === "unread" ? !n.read : n.kind === f));
  const filters = [
    { key: "all", label: L("הכל", "All"), n: all.length },
    { key: "unread", label: L("לא נקראו", "Unread"), n: unread },
    ...kinds.map((k) => ({ key: k.key, label: locale === "en" ? k.en : k.he, n: all.filter((n) => n.kind === k.key).length })),
  ];
  const prefs = NOTIF_EVENTS.filter((e) => e.key !== "system").map((e) => {
    const p = prefsRaw.find((x) => x.event === e.key);
    return { event: e.key, email: p ? p.email : ["approval", "exception", "bank"].includes(e.key), app: p ? p.app : true, slack: p ? p.slack : false };
  });
  const admin = canEdit(ctx, "settings");

  return (
    <div className="space-y-6">
      <PageHeader kicker={L("התראות", "Notifications")} title={L("מרכז התראות", "Notification center")}
        subtitle={`${unread} ${L("לא נקראו · ההתראות נשלחות מכל flow במערכת", "unread · notifications come from every flow in the system")}`}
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
              <Empty tone="positive" title={L("אין התראות שלא נקראו", "No unread notifications")} body={L("כל ההתראות טופלו. חדשות יגיעו אוטומטית מכל flow במערכת.", "Everything is handled. New ones will arrive automatically from every flow.")}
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
          <Card title={L("העדפות ערוץ", "Channel preferences")} subtitle={L("מייל · במערכת · Slack", "Email · in-app · Slack")} pad={false}>
            <PrefMatrix prefs={prefs} digest={ctx.user.digest} slackReady={!!slack} />
          </Card>
          <Card title="Slack" subtitle={L("ערוץ ארגוני אחד לכל ההתראות שסומנו ל־Slack", "One organization channel for notifications set to Slack")}
            actions={slack ? <Pill tone="ok" shape="solid">{L("מחובר", "Connected")}</Pill> : <Pill tone="neutral" shape="hollow">{L("לא מוגדר", "Not configured")}</Pill>}>
            {admin ? (
              <div className="space-y-3">
                <ActionForm action={saveSlackWebhook} className="space-y-2">
                  {(s) => (<>
                    <label className="block"><span className="lbl">{L("כתובת Incoming Webhook", "Incoming webhook URL")}</span>
                      <input name="url" type="url" className="inp ltr" placeholder="https://hooks.slack.com/services/…" defaultValue={slack ?? ""} aria-invalid={!!s.fieldErrors?.url} />
                      {s.fieldErrors?.url ? <div className="err">{s.fieldErrors.url}</div> : <div className="hint">{L("יוצרים ב־Slack: Apps ← Incoming Webhooks ← Add to channel. שדה ריק מסיר את החיבור.", "Create it in Slack: Apps → Incoming Webhooks → Add to channel. Leave empty to disconnect.")}</div>}
                    </label>
                    <SubmitButton size="sm">{L("שמירה", "Save")}</SubmitButton>
                  </>)}
                </ActionForm>
                {slack && <ActionButton action={testSlack} size="sm">{L("שליחת הודעת בדיקה", "Send test message")}</ActionButton>}
              </div>
            ) : (
              <div className="text-[13px] text-ink-2">{slack ? L("Slack מחובר. התראות שסימנת ל־Slack יישלחו לערוץ הארגוני.", "Slack is connected. Notifications you set to Slack go to the organization channel.") : L("Slack עדיין לא הוגדר בארגון. מנהל המערכת מגדיר כתובת Incoming Webhook במסך זה.", "Slack isn't configured yet. A system admin sets the incoming-webhook URL on this screen.")}</div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
