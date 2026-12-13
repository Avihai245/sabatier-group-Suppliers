"use server";
import { revalidatePath } from "next/cache";
import { requireAction, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { run, str, type ActionResult } from "@/lib/action";
import { isSlackWebhook, postSlack, SLACK_SCREEN } from "@/lib/slack";
import { NOTIF_EVENTS } from "./events";
import { plural } from "@/lib/plural";

export async function markRead(id: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    if (typeof id !== "string") return { ok: false, error: "bad id" };
    await db.notification.updateMany({ where: { id, userId: ctx.user.id }, data: { read: true } });
    revalidatePath("/", "layout");
    return { ok: true };
  });
}

export async function markAllRead(_: ActionResult): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    const r = await db.notification.updateMany({ where: { userId: ctx.user.id, read: false }, data: { read: true } });
    return { ok: true, message: L(...plural(r.count, "התראה אחת סומנה כנקראה", "{n} התראות סומנו כנקראו", "1 notification marked read", "{n} notifications marked read")) };
  });
}

export async function setPref(event: string, channel: "email" | "app" | "slack", value: boolean): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!NOTIF_EVENTS.some((e) => e.key === event) || !["email", "app", "slack"].includes(channel)) return { ok: false, error: L("העדפה לא תקינה", "Invalid preference") };
    const before = await db.notificationPref.findUnique({ where: { userId_event: { userId: ctx.user.id, event } } });
    await db.notificationPref.upsert({
      where: { userId_event: { userId: ctx.user.id, event } },
      create: { userId: ctx.user.id, event, email: ["approval", "exception", "bank"].includes(event), app: true, slack: false, [channel]: value },
      update: { [channel]: value },
    });
    await audit(ctx, { action: "notification.prefs", entityType: "user", entityId: ctx.user.id, entityLabel: `${event} · ${channel}`, before: before ? { [channel]: before[channel] } : null, after: { [channel]: value } });
    return { ok: true };
  });
}

export async function setDigest(value: boolean): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    await db.user.update({ where: { id: ctx.user.id }, data: { digest: value } });
    await audit(ctx, { action: "notification.digest", entityType: "user", entityId: ctx.user.id, entityLabel: ctx.user.name, before: { digest: ctx.user.digest }, after: { digest: value } });
    return { ok: true, message: value ? L("סיכום יומי ב־08:00 הופעל", "Daily 08:00 digest enabled") : L("התראה לכל פעולה הופעלה", "Per-action notifications enabled") };
  });
}

export async function saveSlackWebhook(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!canEdit(ctx, "settings")) return { ok: false, error: L("רק מנהל מערכת יכול להגדיר את Slack", "Only a system admin can configure Slack") };
    const url = str(fd, "url");
    if (url && !isSlackWebhook(url)) return { ok: false, fieldErrors: { url: L("נדרשת כתובת Incoming Webhook של Slack (https://hooks.slack.com/services/…)", "A Slack incoming-webhook URL is required (https://hooks.slack.com/services/…)") } };
    await db.savedView.deleteMany({ where: { organizationId: ctx.org.id, screen: SLACK_SCREEN } });
    if (url) await db.savedView.create({ data: { organizationId: ctx.org.id, userId: ctx.user.id, screen: SLACK_SCREEN, name: "org-webhook", params: JSON.stringify({ url }) } });
    await audit(ctx, { action: url ? "slack.configured" : "slack.removed", entityType: "organization", entityId: ctx.org.id, entityLabel: "Slack webhook", after: url ? { url: url.replace(/\/[^/]+$/, "/••••") } : null });
    return { ok: true, message: url ? L("כתובת Slack נשמרה", "Slack webhook saved") : L("חיבור Slack הוסר", "Slack webhook removed") };
  });
}

export async function testSlack(_: ActionResult): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!canEdit(ctx, "settings")) return { ok: false, error: L("רק מנהל מערכת יכול לשלוח הודעת בדיקה", "Only a system admin can send a test message") };
    const r = await postSlack(ctx.org.id, { title: L("הודעת בדיקה מ־Payrail", "Test message from Payrail"), body: L(`נשלחה על ידי ${ctx.user.name}`, `Sent by ${ctx.user.name}`), link: "/notifications" });
    return r.ok ? { ok: true, message: L("ההודעה נשלחה ל־Slack", "Message sent to Slack") } : { ok: false, error: L(`השליחה ל־Slack נכשלה: ${r.error}`, `Slack delivery failed: ${r.error}`) };
  });
}
