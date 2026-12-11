// Outgoing webhooks. INTERFACE OWNED BY THE CLIENTS/INTEGRATIONS MODULE (implement bodies there).
import "server-only";

export type WebhookEvent = "payment_request.submitted" | "payment_request.approved" | "payment.paid" | "supplier.activated" | "contract.signed" | "client.created";

/** Queue an event for every active webhook subscribed to it (HMAC-signed, idempotency key, retried up to 24h). Never throws. */
export async function emitWebhook(_orgId: string, _event: WebhookEvent, _payload: Record<string, unknown>): Promise<void> {
  return;
}
