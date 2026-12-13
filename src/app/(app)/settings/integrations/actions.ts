"use server";
import crypto from "crypto";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { getCtx, canEdit, PermissionError, type Ctx } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { run, str, bool, type ActionResult } from "@/lib/action";
import { getI18n } from "@/i18n";
import { newApiKey, getApiSettings, saveApiSettings, BUILTIN_TARGETS, logIntegration } from "@/lib/integrations";
import { sendTestWebhook, retryDueWebhooks, WEBHOOK_EVENTS } from "@/lib/webhooks";

type R = Promise<ActionResult>;

async function adminCtx(): Promise<Ctx> {
  const ctx = await getCtx();
  const { L } = await getI18n();
  if (!ctx) throw new PermissionError(L("לא מחובר/ת", "Not signed in"));
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) throw new PermissionError(L("נדרש אימות דו־שלבי", "MFA required"));
  if (!canEdit(ctx, "settings")) throw new PermissionError(L("אין לך הרשאה לשנות אינטגרציות", "You don't have permission to change integrations"));
  return ctx;
}

export async function createApiKey(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const name = str(fd, "name");
    if (!name) return { ok: false, fieldErrors: { name: L("תנו למפתח שם (למשל HubSpot CRM)", "Name the key (e.g. HubSpot CRM)") } };
    const k = newApiKey();
    const row = await db.apiKey.create({ data: { organizationId: ctx.org.id, name, prefix: k.prefix, keyHash: k.hash } });
    await audit(ctx, { action: "apikey.created", entityType: "api_key", entityId: row.id, entityLabel: name, after: { prefix: k.prefix } });
    return { ok: true, message: L("המפתח נוצר · העתיקו אותו עכשיו, הוא לא יוצג שוב", "Key created · copy it now, it won't be shown again"), data: { key: k.key, name } };
  });
}

export async function revokeApiKey(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const k = await db.apiKey.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!k) throw new Error("key not found");
    await db.apiKey.update({ where: { id: k.id }, data: { revoked: true } });
    await audit(ctx, { action: "apikey.revoked", entityType: "api_key", entityId: k.id, entityLabel: k.name, before: { revoked: false }, after: { revoked: true } });
    return { ok: true, message: L(`המפתח ${k.prefix}… בוטל · קריאות איתו יחזירו 401`, `Key ${k.prefix}… revoked · calls with it now return 401`) };
  });
}

export async function saveMapping(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const defs = await db.clientField.findMany({ where: { organizationId: ctx.org.id } });
    const valid = new Set([...Object.keys(BUILTIN_TARGETS), ...defs.map((d) => d.key)]);
    const ext = fd.getAll("ext").map((x) => String(x).trim());
    const sys = fd.getAll("sys").map((x) => String(x).trim());
    const map: { ext: string; sys: string }[] = [];
    const fe: Record<string, string> = {};
    ext.forEach((e, i) => {
      if (!e && !sys[i]) return;
      if (!/^[A-Za-z0-9_.-]+$/.test(e)) { fe.map = L(`שם שדה חיצוני לא תקין: "${e}"`, `Invalid external field name: "${e}"`); return; }
      if (!valid.has(sys[i])) { fe.map = L(`יעד לא מוכר: "${sys[i]}"`, `Unknown target: "${sys[i]}"`); return; }
      if (map.some((m) => m.ext === e)) { fe.map = L(`השדה "${e}" ממופה פעמיים`, `"${e}" is mapped twice`); return; }
      map.push({ ext: e, sys: sys[i] });
    });
    if (!map.some((m) => m.sys === "name")) fe.map = L("חייב להיות מיפוי לשם הלקוח", "A mapping to the client name is required");
    if (!map.some((m) => m.sys === "legal")) fe.map = L("חייב להיות מיפוי לח.פ", "A mapping to the company id (legal) is required");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: fe.map };
    const prev = await getApiSettings(ctx.org.id);
    const next = { map, options: { autoCreate: bool(fd, "autoCreate"), updateExisting: bool(fd, "updateExisting"), notify: bool(fd, "notify") }, cardcomField: str(fd, "cardcomField") || undefined };
    await saveApiSettings(ctx.org.id, next);
    await audit(ctx, { action: "integration.mapping", entityType: "integration", entityLabel: "Client API", before: { map: prev.map, options: prev.options }, after: next });
    return { ok: true, message: L("המיפוי וההגדרות נשמרו", "Mapping and options saved") };
  });
}

export async function saveWebhook(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const event = str(fd, "event");
    const url = str(fd, "url");
    const fe: Record<string, string> = {};
    if (![...WEBHOOK_EVENTS, "*"].includes(event as never)) fe.event = L("אירוע לא תקין", "Invalid event");
    try { const u = new URL(url); if (!["http:", "https:"].includes(u.protocol)) throw 0; } catch { fe.url = L("כתובת URL לא תקינה (http/https)", "Invalid URL (http/https)"); }
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const id = str(fd, "id");
    const secret = str(fd, "secret") || "whsec_" + crypto.randomBytes(24).toString("hex");
    if (id) {
      const h = await db.webhook.findFirst({ where: { id, organizationId: ctx.org.id } });
      if (!h) throw new Error("webhook not found");
      await db.webhook.update({ where: { id }, data: { event, url, active: bool(fd, "active"), ...(str(fd, "secret") ? { secret } : {}) } });
      await audit(ctx, { action: "webhook.updated", entityType: "webhook", entityId: id, entityLabel: url, before: { event: h.event, url: h.url, active: h.active }, after: { event, url, active: bool(fd, "active") } });
      return { ok: true, message: L("כתובת העדכונים עודכנה", "Webhook updated") };
    }
    const h = await db.webhook.create({ data: { organizationId: ctx.org.id, event, url, secret, active: true } });
    await audit(ctx, { action: "webhook.created", entityType: "webhook", entityId: h.id, entityLabel: url, after: { event, url } });
    return { ok: true, message: L("הכתובת נוספה · שלחו בדיקה כדי לוודא שהיא מקבלת עדכונים", "Webhook added · send a test to confirm the endpoint receives it") };
  });
}

export async function deleteWebhook(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const h = await db.webhook.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!h) throw new Error("webhook not found");
    await db.webhookDelivery.updateMany({ where: { webhookId: h.id, status: "pending" }, data: { status: "failed", lastError: "webhook deleted", nextAt: null } });
    await db.webhook.delete({ where: { id: h.id } });
    await audit(ctx, { action: "webhook.deleted", entityType: "webhook", entityId: h.id, entityLabel: h.url, before: { event: h.event, url: h.url } });
    return { ok: true, message: L("כתובת העדכונים נמחקה", "Webhook deleted") };
  });
}

export async function testWebhook(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const h = await db.webhook.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!h) throw new Error("webhook not found");
    const d = await sendTestWebhook(h.id);
    await audit(ctx, { action: "webhook.tested", entityType: "webhook", entityId: h.id, entityLabel: h.url, after: { status: d?.status, error: d?.lastError } });
    if (d?.status === "delivered") return { ok: true, message: L(`נשלח בהצלחה ל־${h.url}`, `Delivered to ${h.url}`) };
    return { ok: false, error: L(`השליחה נכשלה: ${d?.lastError ?? "?"} · ניסיון חוזר מתוזמן`, `Delivery failed: ${d?.lastError ?? "?"} · retry scheduled`) };
  });
}

export async function retryNow(_: ActionResult, _fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const r = await retryDueWebhooks(ctx.org.id);
    return { ok: true, message: L(`${r.attempted} ניסיונות · ${r.delivered} נמסרו · ${r.failed} נכשלו סופית`, `${r.attempted} attempts · ${r.delivered} delivered · ${r.failed} permanently failed`) };
  });
}

/** Calls our own POST /api/v1/clients over HTTP with a temporary key, then deletes the key. */
export async function sendTestRequest(_: ActionResult, _fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await adminCtx();
    const { L } = await getI18n();
    const h = await headers();
    const base = `${h.get("x-forwarded-proto") || "http"}://${h.get("host")}`;
    const k = newApiKey();
    const row = await db.apiKey.create({ data: { organizationId: ctx.org.id, name: "בדיקה זמנית · temporary test", prefix: k.prefix, keyHash: k.hash } });
    const settings = await getApiSettings(ctx.org.id);
    const ext = (sys: string, d: string) => settings.map.find((m) => m.sys === sys)?.ext ?? d;
    const payload: Record<string, unknown> = { [ext("name", "company_name")]: "לקוח בדיקה · API test", [ext("legal", "vat_id")]: "000000018" };
    const retainerKey = settings.map.find((m) => m.sys === "retainer")?.ext;
    if (retainerKey) payload[retainerKey] = 1000;
    let status = 0, body = "";
    try {
      const res = await fetch(`${base}/api/v1/clients`, { method: "POST", headers: { Authorization: `Bearer ${k.key}`, "Content-Type": "application/json", "Idempotency-Key": "test-" + crypto.randomUUID() }, body: JSON.stringify(payload), cache: "no-store", signal: AbortSignal.timeout(15000) });
      status = res.status; body = await res.text();
    } catch (e) {
      body = e instanceof Error ? e.message : String(e);
    } finally {
      await db.apiKey.delete({ where: { id: row.id } }).catch(() => {});
    }
    await audit(ctx, { action: "integration.test_request", entityType: "integration", entityLabel: "Client API", after: { status, body: body.slice(0, 200) } });
    if (status === 200 || status === 201) return { ok: true, message: L(`הבקשה עברה · HTTP ${status} · ${body.slice(0, 120)}`, `Request succeeded · HTTP ${status} · ${body.slice(0, 120)}`) };
    await logIntegration(ctx.org.id, "API · test", "test request", `HTTP ${status || "error"} · ${body.slice(0, 120)}`, "bad");
    return { ok: false, error: `HTTP ${status || "error"} · ${body.slice(0, 200)}` };
  });
}
