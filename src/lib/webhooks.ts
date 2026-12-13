// Outgoing webhooks. INTERFACE OWNED BY THE CLIENTS/INTEGRATIONS MODULE.
// Each event → one WebhookDelivery per subscribed endpoint (idempotency key = delivery id sent as header and body id),
// delivered immediately with an HMAC-SHA256 signature; failures are retried on an exponential schedule for up to 24h.
import "server-only";
import crypto from "crypto";
import { db } from "./db";

export type WebhookEvent = "payment_request.submitted" | "payment_request.approved" | "payment.paid" | "supplier.activated" | "contract.signed" | "client.created";

export const WEBHOOK_EVENTS: WebhookEvent[] = ["payment_request.submitted", "payment_request.approved", "payment.paid", "supplier.activated", "contract.signed", "client.created"];
/** Event names in words, for screens (the codes stay for developers). */
export const WEBHOOK_EVENT_LABEL: Record<string, [string, string]> = {
  "*": ["כל האירועים", "All events"],
  "payment_request.submitted": ["דרישת תשלום הוגשה", "Payment request submitted"],
  "payment_request.approved": ["דרישת תשלום אושרה", "Payment request approved"],
  "payment.paid": ["תשלום בוצע", "Payment made"],
  "supplier.activated": ["ספק הופעל", "Supplier activated"],
  "contract.signed": ["חוזה נחתם", "Contract signed"],
  "client.created": ["לקוח נוצר", "Client created"],
  "charge.succeeded": ["חיוב הצליח", "Charge succeeded"],
  "charge.failed": ["חיוב נכשל", "Charge failed"],
};

/** Minutes after the previous attempt: 1m, 5m, 15m, 1h, 3h, 6h, 12h … capped so the last retry is ≤ 24h after creation. */
const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720];
const WINDOW_MS = 24 * 3600 * 1000;
const TIMEOUT_MS = 8000;

export function sign(secret: string, timestamp: string, body: string) {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Queue an event for every active webhook subscribed to it (HMAC-signed, idempotency key, retried up to 24h). Never throws. */
export async function emitWebhook(orgId: string, event: WebhookEvent, payload: Record<string, unknown>): Promise<void> {
  try {
    const hooks = await db.webhook.findMany({ where: { organizationId: orgId, active: true, event: { in: [event, "*"] } } });
    await Promise.all(hooks.map(async (h) => {
      const d = await createDelivery(h.id, event, payload);
      await deliver(d.id);
    }));
  } catch (e) {
    console.error("[webhooks] emit failed", e);
  }
}

async function createDelivery(webhookId: string, event: string, payload: Record<string, unknown>) {
  const idempotencyKey = "whd_" + crypto.randomUUID().replace(/-/g, "");
  const body = JSON.stringify({ id: idempotencyKey, event, created_at: new Date().toISOString(), data: payload });
  return db.webhookDelivery.create({ data: { webhookId, event, payload: body, idempotencyKey, status: "pending", nextAt: new Date() } });
}

/** Send a test event to one endpoint right now (real HTTP POST). Returns the delivery after the attempt. */
export async function sendTestWebhook(webhookId: string) {
  const h = await db.webhook.findUniqueOrThrow({ where: { id: webhookId } });
  const d = await createDelivery(h.id, h.event === "*" ? "webhook.test" : h.event, { test: true, message: "Payrail test delivery", webhook_id: h.id });
  return deliver(d.id);
}

/** Attempt one delivery. Updates attempts/status/nextAt and the webhook's last status. Never throws. */
export async function deliver(deliveryId: string) {
  const d = await db.webhookDelivery.findUnique({ where: { id: deliveryId } });
  if (!d || d.status !== "pending") return d;
  const h = await db.webhook.findUnique({ where: { id: d.webhookId } });
  if (!h) return db.webhookDelivery.update({ where: { id: d.id }, data: { status: "failed", lastError: "webhook deleted", nextAt: null } });
  const ts = Math.floor(Date.now() / 1000).toString();
  let ok = false, statusLabel = "", err: string | null = null;
  try {
    const res = await fetch(h.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Payrail-Webhooks/1.0",
        "X-Payrail-Event": d.event,
        "X-Payrail-Delivery": d.id,
        "X-Payrail-Timestamp": ts,
        "X-Payrail-Signature": `t=${ts},v1=${sign(h.secret, ts, d.payload)}`,
        "Idempotency-Key": d.idempotencyKey,
      },
      body: d.payload,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    ok = res.ok;
    statusLabel = String(res.status);
    if (!ok) err = `HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`.trim();
  } catch (e) {
    const c = (e as { cause?: { code?: string; message?: string } })?.cause;
    err = [e instanceof Error ? e.message : String(e), c?.code || c?.message].filter(Boolean).join(" · ").slice(0, 300);
    statusLabel = "error";
  }
  const attempts = d.attempts + 1;
  let data: { attempts: number; status: string; nextAt: Date | null; lastError: string | null };
  if (ok) data = { attempts, status: "delivered", nextAt: null, lastError: null };
  else {
    const next = new Date(Date.now() + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60000);
    const deadline = d.createdAt.getTime() + WINDOW_MS;
    data = next.getTime() > deadline ? { attempts, status: "failed", nextAt: null, lastError: err } : { attempts, status: "pending", nextAt: next, lastError: err };
  }
  const updated = await db.webhookDelivery.update({ where: { id: d.id }, data });
  await db.webhook.update({ where: { id: h.id }, data: { lastStatus: ok ? statusLabel : `${statusLabel}`, lastAt: new Date() } }).catch(() => {});
  return updated;
}

/** Retry every pending delivery whose nextAt is due (call from the jobs module / a cron). Never throws. */
export async function retryDueWebhooks(orgId?: string): Promise<{ attempted: number; delivered: number; failed: number }> {
  const out = { attempted: 0, delivered: 0, failed: 0 };
  try {
    const hookIds = orgId ? (await db.webhook.findMany({ where: { organizationId: orgId }, select: { id: true } })).map((h) => h.id) : null;
    const due = await db.webhookDelivery.findMany({
      where: { status: "pending", nextAt: { lte: new Date() }, ...(hookIds ? { webhookId: { in: hookIds } } : {}) },
      orderBy: { nextAt: "asc" }, take: 200,
    });
    for (const d of due) {
      out.attempted++;
      const r = await deliver(d.id);
      if (r?.status === "delivered") out.delivered++;
      else if (r?.status === "failed") out.failed++;
    }
  } catch (e) {
    console.error("[webhooks] retry failed", e);
  }
  return out;
}
