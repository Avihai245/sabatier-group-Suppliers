import "server-only";
import { db } from "./db";
import { sendMail, appUrl, btn, esc } from "./mail";
import { postSlack } from "./slack";

export type NotifyKind = "approval" | "ready" | "exception" | "bank" | "paid" | "doc" | "client" | "contract" | "budget" | "system";

/** Notify users in-app and (per their preferences) by email. Digest users get in-app only; the digest job emails a summary. */
/**
 * title/body are Hebrew; titleEn/bodyEn are the English versions. Each recipient gets the text in their own
 * language (User.locale), stored that way in-app and used for the email subject.
 */
export async function notify(userIds: (string | null | undefined)[], input: { kind: NotifyKind; title: string; titleEn?: string; body?: string; bodyEn?: string; link?: string }) {
  // "ready for payment" (sent to the finance desk) is its own category, with its own preferences
  const n = input.kind === "approval" && input.link === "/finance" ? { ...input, kind: "ready" as const } : input;
  const ids = [...new Set(userIds.filter(Boolean) as string[])];
  if (!ids.length) return;
  const users = await db.user.findMany({ where: { id: { in: ids }, status: "active" }, include: { notifPrefs: true } });
  // Slack: one post per event to the org channel when any recipient opted in (no-op without a webhook URL)
  if (users[0] && users.some((u) => u.notifPrefs.find((p) => p.event === n.kind)?.slack)) void postSlack(users[0].organizationId, n).catch(() => {});
  for (const u of users) {
    const en = u.locale === "en";
    const title = en && n.titleEn ? n.titleEn : n.title;
    const body = en && n.bodyEn ? n.bodyEn : n.body;
    const pref = u.notifPrefs.find((p) => p.event === n.kind);
    if (!pref || pref.app) await db.notification.create({ data: { userId: u.id, kind: n.kind, title, body, link: n.link } });
    const wantsMail = pref ? pref.email : ["approval", "ready", "exception", "bank"].includes(n.kind);
    if (wantsMail && !u.digest) {
      await sendMail(u.organizationId, u.email, title, `<p>${esc(body ?? "")}</p>${n.link ? btn(appUrl(n.link), en ? "Open in Payrail" : "פתיחה במערכת") : ""}`, "notify:" + n.kind);
    }
  }
}

/** Users with a given role in an org (active only). */
export async function usersByRole(orgId: string, roles: string[]) {
  return db.user.findMany({ where: { organizationId: orgId, role: { in: roles }, status: "active" } });
}
