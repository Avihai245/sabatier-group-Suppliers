import "server-only";
import { db } from "./db";
import { sendMail, appUrl, btn } from "./mail";
import { postSlack } from "./slack";

export type NotifyKind = "approval" | "exception" | "bank" | "paid" | "doc" | "client" | "contract" | "budget" | "system";

/** Notify users in-app and (per their preferences) by email. Digest users get in-app only; the digest job emails a summary. */
export async function notify(userIds: (string | null | undefined)[], n: { kind: NotifyKind; title: string; body?: string; link?: string }) {
  const ids = [...new Set(userIds.filter(Boolean) as string[])];
  if (!ids.length) return;
  const users = await db.user.findMany({ where: { id: { in: ids }, status: "active" }, include: { notifPrefs: true } });
  // Slack: one post per event to the org channel when any recipient opted in (no-op without a webhook URL)
  if (users[0] && users.some((u) => u.notifPrefs.find((p) => p.event === n.kind)?.slack)) void postSlack(users[0].organizationId, n).catch(() => {});
  for (const u of users) {
    const pref = u.notifPrefs.find((p) => p.event === n.kind);
    if (!pref || pref.app) await db.notification.create({ data: { userId: u.id, kind: n.kind, title: n.title, body: n.body, link: n.link } });
    const wantsMail = pref ? pref.email : ["approval", "exception", "bank"].includes(n.kind);
    if (wantsMail && !u.digest) {
      await sendMail(u.organizationId, u.email, n.title, `<p>${n.body ?? ""}</p>${n.link ? btn(appUrl(n.link), "פתיחה במערכת · Open") : ""}`, "notify:" + n.kind);
    }
  }
}

/** Users with a given role in an org (active only). */
export async function usersByRole(orgId: string, roles: string[]) {
  return db.user.findMany({ where: { organizationId: orgId, role: { in: roles }, status: "active" } });
}
