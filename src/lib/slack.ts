// Slack delivery through an organization incoming-webhook URL (stored as a SavedView row, screen "slack").
import "server-only";
import { db, j } from "./db";
import { appUrl } from "./mail";

export const SLACK_SCREEN = "slack";

export async function getSlackWebhook(orgId: string): Promise<string | null> {
  const row = await db.savedView.findFirst({ where: { organizationId: orgId, screen: SLACK_SCREEN }, orderBy: { createdAt: "desc" } });
  const url = j<{ url?: string }>(row?.params, {}).url;
  return url && isSlackWebhook(url) ? url : null;
}

export function isSlackWebhook(url: string) {
  try { const u = new URL(url); return u.protocol === "https:" && u.hostname === "hooks.slack.com" && u.pathname.startsWith("/services/"); } catch { return false; }
}

/** Posts one message to the org's Slack channel. Never throws; returns the outcome. */
export async function postSlack(orgId: string, msg: { title: string; body?: string; link?: string }): Promise<{ ok: boolean; error?: string }> {
  const url = await getSlackWebhook(orgId);
  if (!url) return { ok: false, error: "not configured" };
  const text = `*${msg.title}*${msg.body ? `\n${msg.body}` : ""}${msg.link ? `\n<${appUrl(msg.link)}|Payrail>` : ""}`;
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000) });
    return r.ok ? { ok: true } : { ok: false, error: `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
