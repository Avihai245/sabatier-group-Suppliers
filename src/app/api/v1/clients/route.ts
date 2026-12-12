// Public client API. Auth: Authorization: Bearer <API key>. POST honours Idempotency-Key (stored response is replayed).
import { db, j } from "@/lib/db";
import { apiKeyFrom, unauthorized, json, idempotentReplay, idempotentStore, idempotentClaim, idempotentRelease, serial, upsertClientFromApi, logIntegration } from "@/lib/integrations";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const key = await apiKeyFrom(req);
  if (!key) return unauthorized();
  const O = key.organizationId;
  const idem = req.headers.get("idempotency-key")?.trim() || null;
  const replay = await idempotentReplay(O, idem);
  if (replay) return replay;
  const waited = await idempotentClaim(O, idem);
  if (waited) return waited;
  const source = `API · ${key.name}`;

  let payload: Record<string, unknown>;
  try {
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) payload = Object.fromEntries((await req.formData()).entries()) as Record<string, unknown>;
    else payload = await req.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("not an object");
  } catch {
    const body = { error: "invalid_json", message: "Body must be a JSON object" };
    await idempotentRelease(O, idem);
    await logIntegration(O, source, "client.created · invalid body", "נדחה · JSON לא תקין", "bad", idem);
    return json(body, 400);
  }

  const name = String(payload.company_name ?? payload.name ?? "—").slice(0, 80);
  try {
    const r = await serial(O, () => upsertClientFromApi(O, payload, source));
    if (r.status === 201 || r.status === 200) {
      await logIntegration(O, source, `client.created · ${name}`, `${r.status === 201 ? "נוצר" : "עודכן"} ${r.body.number}`, "ok", idem);
    } else {
      const b = r.body as { missing?: string[]; message: string };
      await logIntegration(O, source, `client.created · ${name}`, `נדחה · ${b.missing ? "שדה חובה חסר: " + b.missing.join(", ") : b.message}`, "bad", idem);
    }
    await idempotentStore(O, idem, r.status, r.body);
    return json(r.body, r.status);
  } catch (e) {
    await idempotentRelease(O, idem);
    await logIntegration(O, source, `client.created · ${name}`, `שגיאה · ${e instanceof Error ? e.message : String(e)}`, "bad", idem);
    return json({ error: "server_error", message: "Unexpected error" }, 500);
  }
}

export async function GET(req: Request) {
  const key = await apiKeyFrom(req);
  if (!key) return unauthorized();
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  const rows = await db.client.findMany({ where: { organizationId: key.organizationId, ...(status ? { status } : {}) }, orderBy: { number: "asc" }, take: limit });
  return json({
    data: rows.map((c) => ({ id: c.id, number: c.number, name: c.name, status: c.status, since: c.since, cardcom_id: c.cardcomId, retainer: c.retainer, media_budget: c.mediaBudget, currency: c.currency, fields: j(c.values, {}), created_at: c.createdAt, updated_at: c.updatedAt })),
    count: rows.length,
  });
}
