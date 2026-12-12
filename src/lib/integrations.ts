// Inbound integrations: API-key auth, idempotency, client field mapping, Cardcom notifications.
// Owned by the clients/integrations module.
import "server-only";
import crypto from "crypto";
import { db, j } from "./db";
import { sha256 } from "./auth";
import { audit } from "./audit";
import { notify, usersByRole } from "./notify";
import { openException } from "./engine/requests";
import { emitWebhook } from "./webhooks";
import { nextClientNumber, checkClientLoss } from "./clients";
import { ym } from "./format";
import type { Client } from "@prisma/client";

// ───────── API keys ─────────

export function newApiKey() {
  const key = "pr_live_" + crypto.randomBytes(20).toString("hex");
  return { key, prefix: key.slice(0, 12), hash: sha256(key) };
}

/** Resolve `Authorization: Bearer <key>` to an active ApiKey row (and touch lastUsedAt). */
export async function apiKeyFrom(req: Request) {
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+(\S+)$/i);
  const raw = m?.[1] || req.headers.get("x-api-key") || "";
  if (!raw) return null;
  const k = await db.apiKey.findUnique({ where: { keyHash: sha256(raw) } });
  if (!k || k.revoked) return null;
  await db.apiKey.update({ where: { id: k.id }, data: { lastUsedAt: new Date() } });
  return k;
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });

export const unauthorized = () => json({ error: "unauthorized", message: "Missing or invalid API key. Send Authorization: Bearer <key>." }, 401, { "WWW-Authenticate": "Bearer" });

// ───────── Org integration settings (stored as a SavedView row: screen "api-map", userId "__org__") ─────────

export type ApiMapRow = { ext: string; sys: string };
export type ApiOptions = { autoCreate: boolean; updateExisting: boolean; notify: boolean };
export type ApiSettings = { map: ApiMapRow[]; options: ApiOptions; cardcomField?: string };

export const SETTINGS_SCREEN = "api-map";
export const ORG_USER = "__org__";

/** Built-in client targets (columns on Client). Anything else maps into Client.values[key] (ClientField). */
export const BUILTIN_TARGETS: Record<string, [string, string]> = {
  name: ["שם הלקוח", "Client name"],
  retainer: ["ריטיינר חודשי", "Monthly retainer"],
  media: ["תקציב ממומן חודשי", "Monthly media budget"],
  cardcomId: ["מזהה קארדקום", "Cardcom id"],
  currency: ["מטבע", "Currency"],
};

export const DEFAULT_SETTINGS: ApiSettings = {
  map: [
    { ext: "company_name", sys: "name" }, { ext: "vat_id", sys: "legal" }, { ext: "contact_person", sys: "contact" },
    { ext: "email", sys: "email" }, { ext: "phone", sys: "phone" }, { ext: "monthly_fee", sys: "retainer" },
    { ext: "media_budget", sys: "media" }, { ext: "deal_share", sys: "dealPct" },
  ],
  options: { autoCreate: true, updateExisting: true, notify: false },
};

export async function getApiSettings(orgId: string): Promise<ApiSettings & { id?: string }> {
  const row = await db.savedView.findFirst({ where: { organizationId: orgId, screen: SETTINGS_SCREEN, userId: ORG_USER } });
  const s = j<Partial<ApiSettings>>(row?.params, {});
  return { id: row?.id, map: s.map?.length ? s.map : DEFAULT_SETTINGS.map, options: { ...DEFAULT_SETTINGS.options, ...(s.options ?? {}) }, cardcomField: s.cardcomField };
}

export async function saveApiSettings(orgId: string, s: ApiSettings) {
  const row = await db.savedView.findFirst({ where: { organizationId: orgId, screen: SETTINGS_SCREEN, userId: ORG_USER } });
  const params = JSON.stringify(s);
  if (row) await db.savedView.update({ where: { id: row.id }, data: { params } });
  else await db.savedView.create({ data: { organizationId: orgId, userId: ORG_USER, screen: SETTINGS_SCREEN, name: "Client API field mapping", params } });
}

export async function logIntegration(orgId: string, source: string, body: string, result: string, tone: "ok" | "warn" | "bad" = "ok", idempotencyKey?: string | null) {
  try {
    await db.integrationLog.create({ data: { organizationId: orgId, source, body: body.slice(0, 500), result: result.slice(0, 300), tone, idempotencyKey: idempotencyKey ?? null } });
  } catch (e) { console.error("[integrationLog]", e); }
}

// ───────── Idempotency ─────────

const idemKey = (orgId: string, key: string) => `${orgId}:${key}`.slice(0, 300);
export async function idempotentReplay(orgId: string, key: string | null) {
  if (!key) return null;
  const row = await db.idempotencyKey.findUnique({ where: { key: idemKey(orgId, key) } });
  if (!row || row.response === PENDING) return null;
  const r = j<{ status: number; body: unknown }>(row.response, { status: 200, body: {} });
  return json(r.body, r.status, { "Idempotent-Replayed": "true" });
}
export async function idempotentStore(orgId: string, key: string | null, status: number, body: unknown) {
  if (!key) return;
  await db.idempotencyKey.upsert({ where: { key: idemKey(orgId, key) }, create: { key: idemKey(orgId, key), response: JSON.stringify({ status, body }) }, update: { response: JSON.stringify({ status, body }) } }).catch(() => {});
}
/**
 * Reserve the key before doing the work (the primary key makes this atomic). Of several identical requests that arrive
 * together one proceeds; the others wait for its stored answer and replay it.
 */
export async function idempotentClaim(orgId: string, key: string | null): Promise<Response | null> {
  if (!key) return null;
  try {
    await db.idempotencyKey.create({ data: { key: idemKey(orgId, key), response: PENDING } });
    return null;
  } catch {
    for (let i = 0; i < 40; i++) {
      const row = await db.idempotencyKey.findUnique({ where: { key: idemKey(orgId, key) } });
      if (row && row.response !== PENDING) {
        const r = j<{ status: number; body: unknown }>(row.response, { status: 200, body: {} });
        return json(r.body, r.status, { "Idempotent-Replayed": "true" });
      }
      if (!row) return json({ error: "retry", message: "The original request failed; send it again" }, 409);
      await new Promise((ok) => setTimeout(ok, 150));
    }
    return json({ error: "in_progress", message: "A request with this Idempotency-Key is still being processed" }, 409);
  }
}
export async function idempotentRelease(orgId: string, key: string | null) {
  if (key) await db.idempotencyKey.deleteMany({ where: { key: idemKey(orgId, key), response: PENDING } }).catch(() => {});
}
const PENDING = "__pending__";
/** One inbound upsert at a time per organization: the duplicate check (company ID) and the insert cannot interleave. */
const chains = new Map<string, Promise<unknown>>();
export function serial<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(orgId) ?? Promise.resolve()).then(fn, fn);
  chains.set(orgId, run.catch(() => {}));
  return run;
}

// ───────── Inbound client upsert ─────────

const numberish = (v: unknown) => {
  if (typeof v === "number") return v;
  const n = Number(String(v ?? "").replace(/[₪$€,%\s]/g, ""));
  return isFinite(n) ? n : NaN;
};

export type UpsertResult =
  | { status: 201 | 200; body: { id: string; number: string; action: "created" | "updated"; name: string } }
  | { status: 422 | 409; body: { error: string; message: string; missing?: string[]; fields?: Record<string, string> } };

/** Map an external payload with the org's field mapping and create/update the client. */
export async function upsertClientFromApi(orgId: string, payload: Record<string, unknown>, source: string): Promise<UpsertResult> {
  const settings = await getApiSettings(orgId);
  const extFor = (sys: string) => settings.map.find((m) => m.sys === sys)?.ext ?? (sys === "name" ? "company_name" : sys === "legal" ? "vat_id" : sys);
  const nameKey = extFor("name"), legalKey = extFor("legal");
  const missing = [nameKey, legalKey].filter((k) => payload[k] === undefined || payload[k] === null || String(payload[k]).trim() === "");
  if (missing.length) return { status: 422, body: { error: "validation_failed", message: `Missing required field(s): ${missing.join(", ")}`, missing } };

  const fieldErrors: Record<string, string> = {};
  const cols: Partial<Pick<Client, "name" | "retainer" | "mediaBudget" | "cardcomId" | "currency">> = {};
  const values: Record<string, string> = {};
  const defs = await db.clientField.findMany({ where: { organizationId: orgId } });
  for (const m of settings.map) {
    const v = payload[m.ext];
    if (v === undefined || v === null || v === "") continue;
    if (m.sys === "name") cols.name = String(v).trim().slice(0, 200);
    else if (m.sys === "retainer" || m.sys === "media") {
      const n = numberish(v);
      if (!isFinite(n) || n < 0) { fieldErrors[m.ext] = "must be a non-negative number"; continue; }
      if (m.sys === "retainer") cols.retainer = n; else cols.mediaBudget = n;
    } else if (m.sys === "cardcomId") cols.cardcomId = String(v).trim();
    else if (m.sys === "currency") cols.currency = String(v).trim().toUpperCase().slice(0, 3);
    else {
      const def = defs.find((d) => d.key === m.sys);
      if (def && ["number", "currency", "percent"].includes(def.type) && !isFinite(numberish(v))) { fieldErrors[m.ext] = "must be a number"; continue; }
      if (def?.type === "email" && !/^\S+@\S+\.\S+$/.test(String(v))) { fieldErrors[m.ext] = "invalid email"; continue; }
      values[m.sys] = def && ["number", "currency", "percent"].includes(def.type) ? String(numberish(v)) : String(v).trim();
    }
  }
  if (Object.keys(fieldErrors).length) return { status: 422, body: { error: "validation_failed", message: "Some fields are invalid", fields: fieldErrors } };

  const legal = String(payload[legalKey]).trim();
  const legalDigits = legal.replace(/\D/g, "");
  const all = await db.client.findMany({ where: { organizationId: orgId } });
  const existing = all.find((c) => {
    const v = String(j<Record<string, string>>(c.values, {}).legal ?? "");
    return v === legal || (legalDigits.length >= 5 && v.replace(/\D/g, "") === legalDigits);
  });
  values.legal = legal;

  if (existing) {
    if (!settings.options.updateExisting) return { status: 409, body: { error: "conflict", message: `Client with vat_id ${legal} already exists (${existing.number}) and updating is disabled` } };
    const merged = { ...j<Record<string, string>>(existing.values, {}), ...values };
    const updated = await db.client.update({ where: { id: existing.id }, data: { ...cols, values: JSON.stringify(merged) } });
    await audit(null, { orgId, action: "client.updated", entityType: "client", entityId: updated.id, entityLabel: updated.name, before: { name: existing.name, retainer: existing.retainer, mediaBudget: existing.mediaBudget }, after: { ...cols, values }, source: "API", actorName: source });
    return { status: 200, body: { id: updated.id, number: updated.number, action: "updated", name: updated.name } };
  }
  if (!settings.options.autoCreate) return { status: 409, body: { error: "auto_create_disabled", message: "Automatic client creation is disabled for this organization" } };
  const number = await nextClientNumber(orgId);
  const created = await db.client.create({
    data: { organizationId: orgId, number, name: cols.name!, status: "active", since: new Date(), retainer: cols.retainer ?? 0, mediaBudget: cols.mediaBudget ?? 0, cardcomId: cols.cardcomId ?? null, currency: cols.currency ?? "ILS", values: JSON.stringify(values) },
  });
  await db.clientStatusLog.create({ data: { clientId: created.id, status: "active", byName: source } });
  await audit(null, { orgId, action: "client.created", entityType: "client", entityId: created.id, entityLabel: created.name, after: { number, ...cols, values }, source: "API", actorName: source });
  if (settings.options.notify) {
    const mgrs = await usersByRole(orgId, ["clientmgr", "finmgr"]);
    await notify(mgrs.map((u) => u.id), { kind: "client", title: `לקוח חדש נקלט מ־API · ${created.name}`, titleEn: `New client received via API · ${created.name}`, body: `${number} · ${source}`, link: `/clients/${created.id}` });
  }
  await emitWebhook(orgId, "client.created", { id: created.id, number, name: created.name, retainer: created.retainer, media_budget: created.mediaBudget, source });
  return { status: 201, body: { id: created.id, number, action: "created", name: created.name } };
}

// ───────── Cardcom ─────────

export type CardcomNotice = { event: "charge.succeeded" | "charge.failed"; ref: string; amount: number; clientKey: string | null; method: string; date: Date; doc: string | null; note: string | null; raw: Record<string, unknown> };

const pick = (o: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const k of keys) {
    const path = k.split(".");
    let cur: unknown = o;
    for (const p of path) {
      if (cur && typeof cur === "object") {
        const obj = cur as Record<string, unknown>;
        const hit = Object.keys(obj).find((x) => x.toLowerCase() === p.toLowerCase());
        cur = hit ? obj[hit] : undefined;
      } else cur = undefined;
    }
    if (cur !== undefined && cur !== null && cur !== "") return cur;
  }
  return undefined;
};

/**
 * Normalize a Cardcom notification. Accepts our documented JSON ({event, ref, amount, client_id, method, date, doc, note})
 * and Cardcom's own shapes: LowProfile/IndicatorUrl (ResponseCode, InternalDealNumber, ReturnValue, suminfo…),
 * API v11 webhooks (ResponseCode, TranzactionId, ReturnValue, TranzactionInfo{Amount,…}, DocumentInfo{DocumentNumber}),
 * and recurring-charge notices (RecurringId, Status=SUCCESSFUL/DECLINED, Sum).
 */
export function normalizeCardcom(raw: Record<string, unknown>): CardcomNotice | { error: string } {
  const ev = String(pick(raw, "event", "type") ?? "").toLowerCase();
  let ok: boolean | null = null;
  if (ev.includes("succeed") || ev === "charge.success" || ev === "success") ok = true;
  else if (ev.includes("fail") || ev.includes("declin")) ok = false;
  if (ok === null) {
    const status = String(pick(raw, "Status", "TranzactionInfo.Status", "status") ?? "").toLowerCase();
    if (status) ok = ["successful", "success", "ok", "approved", "0"].includes(status) ? true : ["declined", "failed", "error", "rejected"].includes(status) ? false : null;
  }
  if (ok === null) {
    const rc = pick(raw, "ResponseCode", "TranzactionInfo.ResponseCode", "DealResponse", "OperationResponse", "responsecode");
    if (rc !== undefined) ok = String(rc).trim() === "0";
  }
  if (ok === null) return { error: "cannot determine charge result (event / ResponseCode / Status missing)" };
  const ref = pick(raw, "ref", "reference", "TranzactionId", "TranzactionInfo.TranzactionId", "InternalDealNumber", "DealNumber", "TransactionId", "LowProfileId", "lowprofilecode", "RecurringId");
  if (ref === undefined) return { error: "missing transaction reference (ref / TranzactionId / InternalDealNumber)" };
  const amountRaw = pick(raw, "amount", "Sum", "SumToBill", "TranzactionInfo.Amount", "suminfo", "Amount", "TotalSum");
  const amount = Number(String(amountRaw ?? "").replace(/[₪,\s]/g, ""));
  if (!isFinite(amount) || amountRaw === undefined) return { error: "missing or invalid amount" };
  if (amount <= 0 || amount > 10_000_000) return { error: "amount must be positive" };
  const clientKey = pick(raw, "client_id", "clientId", "client", "cardcom_id", "customer_id", "ReturnValue", "returnvalue", "AccountId", "UIValues.CustomerId", "CustomerId", "TranzactionInfo.ReturnValue");
  let method = String(pick(raw, "method", "PaymentMethod") ?? "").toLowerCase();
  if (!["standing_order", "credit", "transfer", "bit"].includes(method)) {
    if (pick(raw, "RecurringId") !== undefined || method.includes("recurr") || method.includes("standing")) method = "standing_order";
    else if (method.includes("bit")) method = "bit";
    else if (method.includes("transfer") || method.includes("bank")) method = "transfer";
    else method = "credit";
  }
  const dRaw = pick(raw, "date", "TranzactionInfo.CreateDate", "CreateDate", "DealDate");
  const d = dRaw ? new Date(String(dRaw)) : new Date();
  const doc = pick(raw, "doc", "DocumentInfo.DocumentNumber", "InvoiceNumber", "DocumentNumber");
  const note = pick(raw, "note", "Description", "TranzactionInfo.Description", "DealResponseMessage", "ErrorMessage");
  return {
    event: ok ? "charge.succeeded" : "charge.failed", ref: String(ref), amount, clientKey: clientKey === undefined ? null : String(clientKey).trim(),
    method, date: isNaN(d.getTime()) ? new Date() : d, doc: doc === undefined ? null : String(doc), note: note === undefined ? null : String(note).slice(0, 300), raw,
  };
}

/** Find the client a Cardcom notice belongs to: Client.cardcomId, client number, id, or the org's configured custom field. */
export async function findCardcomClient(orgId: string | null, key: string) {
  const where = orgId ? { organizationId: orgId } : {};
  const direct = await db.client.findFirst({ where: { ...where, OR: [{ cardcomId: key }, { number: key }, { id: key }] } });
  if (direct) return direct;
  const orgs = orgId ? [orgId] : (await db.organization.findMany({ select: { id: true } })).map((o) => o.id);
  for (const o of orgs) {
    const s = await getApiSettings(o);
    const fieldKey = s.cardcomField || "cardcom";
    const all = await db.client.findMany({ where: { organizationId: o } });
    const hit = all.find((c) => String(j<Record<string, string>>(c.values, {})[fieldKey] ?? "") === key);
    if (hit) return hit;
  }
  return null;
}

/** Record a normalized Cardcom notice: idempotent by ref, opens an exception on failure, logs everything. */
export async function ingestCardcom(orgId: string | null, n: CardcomNotice, source = "Cardcom") {
  const client = n.clientKey ? await findCardcomClient(orgId, n.clientKey) : null;
  const label = `${n.event} · ${n.clientKey ?? "?"} · ₪${Math.round(n.amount).toLocaleString("en-US")}`;
  if (!client) {
    if (orgId) await logIntegration(orgId, source, label, `נדחה · לקוח לא נמצא (${n.clientKey ?? "ללא מזהה"})`, "bad", n.ref);
    return { status: 422, body: { ok: false, error: "client_not_found", message: `No client matches '${n.clientKey ?? ""}' (cardcomId / client number / custom field)` } };
  }
  const O = client.organizationId;
  const dup = await db.cardcomTransaction.findUnique({ where: { ref: n.ref } });
  if (dup) {
    await logIntegration(O, source, label, `כפילות · ${n.ref} כבר נקלט`, "ok", n.ref);
    return { status: 200, body: { ok: true, duplicate: true, id: dup.id } };
  }
  const tx = await db.cardcomTransaction.create({
    data: { organizationId: O, clientId: client.id, date: n.date, amount: n.amount, method: n.method, status: n.event === "charge.succeeded" ? "ok" : "failed", ref: n.ref, doc: n.doc, note: n.note },
  });
  await audit(null, { orgId: O, action: n.event === "charge.succeeded" ? "cardcom.charge_ok" : "cardcom.charge_failed", entityType: "client", entityId: client.id, entityLabel: client.name, after: { ref: n.ref, amount: n.amount, method: n.method }, source: "API", actorName: source });
  let result = "נקלט";
  let tone: "ok" | "warn" = "ok";
  if (n.event === "charge.failed") {
    const ex = await openException({
      orgId: O, type: "charge_failed", severity: "high", clientId: client.id, amount: n.amount, currency: "ILS",
      title: `חיוב קארדקום נדחה · ${client.name}`, titleEn: `Cardcom charge declined · ${client.name}`, detail: `${n.ref} · ₪${Math.round(n.amount).toLocaleString("en-US")}${n.note ? " · " + n.note : ""}`,
    });
    if (client.ownerId) await notify([client.ownerId], { kind: "client", title: `חיוב קארדקום נדחה · ${client.name}`, titleEn: `Cardcom charge declined · ${client.name}`, body: `₪${Math.round(n.amount).toLocaleString("en-US")} · ${n.note ?? n.ref}`, link: `/clients/${client.id}?tab=payments` });
    result = `נקלט · נפתחה חריגה ${ex.number}`;
    tone = "warn";
  } else {
    await checkClientLoss(O, client.id, ym(n.date));
  }
  await logIntegration(O, source, `${n.event} · ${client.number} · ₪${Math.round(n.amount).toLocaleString("en-US")}`, result, tone, n.ref);
  return { status: 200, body: { ok: true, id: tx.id, client: client.number, status: tx.status } };
}

/**
 * "Sync now": when CARDCOM_TERMINAL + CARDCOM_API_NAME are configured, pull the transactions report from Cardcom's API
 * (v11 Transactions/ListTransactions by default; override with CARDCOM_REPORT_URL) and ingest every row.
 * Without credentials, transactions arrive through the webhook only.
 */
export async function syncCardcom(orgId: string, days = 35) {
  const terminal = process.env.CARDCOM_TERMINAL, apiName = process.env.CARDCOM_API_NAME;
  if (!terminal || !apiName) return { configured: false as const };
  const url = process.env.CARDCOM_REPORT_URL || "https://secure.cardcom.solutions/api/v11/Transactions/ListTransactions";
  const to = new Date(), from = new Date(Date.now() - days * 86400000);
  const d = (x: Date) => `${String(x.getDate()).padStart(2, "0")}${String(x.getMonth() + 1).padStart(2, "0")}${x.getFullYear()}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ ApiName: apiName, ApiPassword: process.env.CARDCOM_API_PASSWORD ?? "", TerminalNumber: Number(terminal), FromDate: d(from), ToDate: d(to), Page: 1, PageSize: 500 }),
    signal: AbortSignal.timeout(20000), cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Cardcom HTTP ${res.status}: ${text.slice(0, 200)}`);
  const body = j<Record<string, unknown>>(text, {});
  if (body.ResponseCode !== undefined && String(body.ResponseCode) !== "0") throw new Error(`Cardcom error ${body.ResponseCode}: ${String(body.Description ?? "")}`);
  const list = (pick(body, "Tranzactions", "Transactions", "Items", "Data") ?? []) as Record<string, unknown>[];
  let added = 0, dup = 0, bad = 0;
  for (const row of Array.isArray(list) ? list : []) {
    const n = normalizeCardcom(row);
    if ("error" in n) { bad++; continue; }
    const r = await ingestCardcom(orgId, n, "Cardcom · sync");
    if (r.status !== 200) bad++;
    else if ((r.body as { duplicate?: boolean }).duplicate) dup++;
    else added++;
  }
  return { configured: true as const, added, dup, bad, total: Array.isArray(list) ? list.length : 0 };
}
