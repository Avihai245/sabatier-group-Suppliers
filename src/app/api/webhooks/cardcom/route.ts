// Cardcom notification endpoint (paste this URL in Cardcom → IndicatorUrl / webhook). Accepts JSON, form-encoded or
// query-string notifications. Optional shared secret: env CARDCOM_WEBHOOK_SECRET, passed as ?secret=.
// ?org=<ORG code> pins the organization; without it the client is resolved across organizations.
import crypto from "crypto";
import { db } from "@/lib/db";
import { json, normalizeCardcom, ingestCardcom, logIntegration } from "@/lib/integrations";

export const dynamic = "force-dynamic";

const safeEq = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function handle(req: Request) {
  const url = new URL(req.url);
  const secret = process.env.CARDCOM_WEBHOOK_SECRET;
  // fail closed: outside local development a notification is only accepted with the shared secret (header preferred)
  if (!secret && process.env.NODE_ENV === "production") return json({ ok: false, error: "not_configured", message: "Set CARDCOM_WEBHOOK_SECRET to enable this endpoint" }, 503);
  if (secret && !safeEq(req.headers.get("x-webhook-secret") || url.searchParams.get("secret") || "", secret)) return json({ ok: false, error: "unauthorized", message: "Invalid or missing ?secret=" }, 401);

  const orgCode = url.searchParams.get("org");
  const org = orgCode ? await db.organization.findFirst({ where: { OR: [{ code: orgCode }, { id: orgCode }] } }) : null;
  if (orgCode && !org) return json({ ok: false, error: "unknown_org" }, 404);

  let raw: Record<string, unknown> = {};
  const q = Object.fromEntries([...url.searchParams.entries()].filter(([k]) => !["secret", "org"].includes(k)));
  if (req.method === "POST") {
    const ct = req.headers.get("content-type") || "";
    const text = await req.text();
    try {
      if (ct.includes("application/json") || /^\s*\{/.test(text)) raw = JSON.parse(text);
      else raw = Object.fromEntries(new URLSearchParams(text).entries());
    } catch {
      if (org) await logIntegration(org.id, "Cardcom", "invalid body", "נדחה · גוף ההודעה אינו JSON / form תקין", "bad");
      return json({ ok: false, error: "invalid_body" }, 400);
    }
  }
  raw = { ...q, ...raw };
  const n = normalizeCardcom(raw);
  if ("error" in n) {
    if (org) await logIntegration(org.id, "Cardcom", JSON.stringify(raw).slice(0, 200), `נדחה · ${n.error}`, "bad");
    return json({ ok: false, error: "invalid_notification", message: n.error }, 422);
  }
  const r = await ingestCardcom(org?.id ?? null, n);
  return json(r.body, r.status);
}

export const POST = handle;
export const GET = handle; // some Cardcom IndicatorUrl setups notify with GET + query string
