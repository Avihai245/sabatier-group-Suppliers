// Meta & Google Ads spend sync (real API calls with the credentials stored on AdConnection.config).
import "server-only";
import { db, j } from "./db";
import { ym } from "./format";
import { applyAdRules, recomputeMediaSpent } from "./clients";
import { logIntegration } from "./integrations";

export type MetaConfig = { accessToken?: string; adAccountIds?: string[]; apiVersion?: string };
export type GoogleConfig = { developerToken?: string; customerId?: string; loginCustomerId?: string; clientId?: string; clientSecret?: string; refreshToken?: string; apiVersion?: string };

export class NotConfigured extends Error { constructor(m: string) { super(m); this.name = "NotConfigured"; } }

type Row = { account: string; name: string; spend: number };

const errText = (e: unknown) => {
  const c = (e as { cause?: { code?: string; message?: string } })?.cause;
  return [e instanceof Error ? e.message : String(e), c?.code || c?.message].filter(Boolean).join(" · ");
};

async function getJson(url: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000), cache: "no-store" });
  } catch (e) {
    throw new Error(`network error calling ${new URL(url).host}: ${errText(e)}`);
  }
  const text = await res.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) {
    const b = body as { error?: { message?: string; status?: string; details?: unknown } | string; error_description?: string } | string;
    const msg = typeof b === "string" ? b.slice(0, 200) : typeof b?.error === "object" ? b.error?.message : b?.error_description || b?.error || "";
    throw new Error(`${new URL(url).host} HTTP ${res.status}${msg ? ": " + msg : ""}`);
  }
  return body;
}

/** Meta Graph API: GET /{v}/act_{id}/insights?level=campaign&fields=campaign_name,spend&date_preset=this_month (paged). */
async function fetchMeta(cfg: MetaConfig): Promise<{ rows: Row[]; name?: string; accounts: number }> {
  if (!cfg.accessToken || !cfg.adAccountIds?.length) throw new NotConfigured("meta");
  const v = cfg.apiVersion || "v19.0";
  const rows: Row[] = [];
  let firstName: string | undefined;
  for (const rawId of cfg.adAccountIds) {
    const id = rawId.replace(/^act_/, "").trim();
    if (!id) continue;
    const acct = (await getJson(`https://graph.facebook.com/${v}/act_${id}?fields=name&access_token=${encodeURIComponent(cfg.accessToken)}`)) as { name?: string };
    firstName ??= acct.name;
    let url: string | null = `https://graph.facebook.com/${v}/act_${id}/insights?level=campaign&fields=campaign_name,spend&date_preset=this_month&limit=500&access_token=${encodeURIComponent(cfg.accessToken)}`;
    while (url) {
      const page = (await getJson(url)) as { data?: { campaign_name: string; spend: string }[]; paging?: { next?: string } };
      for (const r of page.data ?? []) rows.push({ account: acct.name || `act_${id}`, name: r.campaign_name, spend: Number(r.spend) || 0 });
      url = page.paging?.next ?? null;
    }
  }
  return { rows, name: firstName, accounts: cfg.adAccountIds.length };
}

/** Google Ads REST: OAuth refresh → POST customers/{cid}/googleAds:searchStream with GAQL (campaign.name, metrics.cost_micros, THIS_MONTH). */
async function fetchGoogle(cfg: GoogleConfig): Promise<{ rows: Row[]; name?: string; accounts: number }> {
  if (!cfg.developerToken || !cfg.customerId || !cfg.refreshToken || !cfg.clientId || !cfg.clientSecret) throw new NotConfigured("google");
  const tok = (await getJson("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: cfg.refreshToken, grant_type: "refresh_token" }).toString(),
  })) as { access_token?: string };
  if (!tok.access_token) throw new Error("Google OAuth: no access_token in response");
  const v = cfg.apiVersion || "v21";
  const cid = cfg.customerId.replace(/\D/g, "");
  const headers: Record<string, string> = { Authorization: `Bearer ${tok.access_token}`, "developer-token": cfg.developerToken, "Content-Type": "application/json" };
  if (cfg.loginCustomerId) headers["login-customer-id"] = cfg.loginCustomerId.replace(/\D/g, "");
  const query = "SELECT customer.descriptive_name, campaign.name, metrics.cost_micros FROM campaign WHERE segments.date DURING THIS_MONTH";
  const batches = (await getJson(`https://googleads.googleapis.com/${v}/customers/${cid}/googleAds:searchStream`, { method: "POST", headers, body: JSON.stringify({ query }) })) as
    { results?: { customer?: { descriptiveName?: string }; campaign?: { name?: string }; metrics?: { costMicros?: string } }[] }[];
  const rows: Row[] = [];
  let name: string | undefined;
  for (const b of Array.isArray(batches) ? batches : []) for (const r of b.results ?? []) {
    name ??= r.customer?.descriptiveName;
    rows.push({ account: r.customer?.descriptiveName || cfg.customerId, name: r.campaign?.name || "?", spend: Number(r.metrics?.costMicros ?? 0) / 1e6 });
  }
  return { rows, name, accounts: 1 };
}

/** Sync one platform for the current month. Throws NotConfigured or the real API/network error (also logged). */
export async function syncPlatform(orgId: string, platform: "meta" | "google") {
  const conn = await db.adConnection.findUnique({ where: { organizationId_platform: { organizationId: orgId, platform } } });
  const cfg = j<Record<string, unknown>>(conn?.config, {});
  const src = platform === "meta" ? "Meta Ads" : "Google Ads";
  let res: Awaited<ReturnType<typeof fetchMeta>>;
  try {
    res = platform === "meta" ? await fetchMeta(cfg as MetaConfig) : await fetchGoogle(cfg as GoogleConfig);
  } catch (e) {
    if (!(e instanceof NotConfigured)) await logIntegration(orgId, src, "sync · this_month", `נכשל · ${errText(e)}`, "bad");
    throw e;
  }
  const month = ym();
  let created = 0, updated = 0;
  for (const r of res.rows) {
    const ex = await db.campaign.findFirst({ where: { organizationId: orgId, platform, account: r.account, name: r.name, month } });
    if (ex) { await db.campaign.update({ where: { id: ex.id }, data: { spend: r.spend, live: true } }); updated++; }
    else { await db.campaign.create({ data: { organizationId: orgId, platform, account: r.account, name: r.name, month, spend: r.spend, live: true } }); created++; }
  }
  const { assigned } = await applyAdRules(orgId, month);
  await recomputeMediaSpent(orgId, month);
  await db.adConnection.update({ where: { organizationId_platform: { organizationId: orgId, platform } }, data: { syncedAt: new Date(), connected: true, accounts: res.accounts, ...(res.name ? { name: res.name } : {}) } });
  await logIntegration(orgId, src, `sync · ${res.rows.length} campaigns`, `נקלט · ${created} חדשים · ${updated} עודכנו · ${assigned} שויכו`, "ok");
  return { created, updated, assigned, total: res.rows.length };
}
