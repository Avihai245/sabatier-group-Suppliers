"use server";
import { db, j } from "@/lib/db";
import { requireAction } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { getI18n } from "@/i18n";
import { ym } from "@/lib/format";
import { syncPlatform, NotConfigured } from "@/lib/ads";
import { applyAdRules, recomputeMediaSpent, importCampaignCsv } from "@/lib/clients";
import { logIntegration } from "@/lib/integrations";

type R = Promise<ActionResult>;
const PLATFORMS = ["meta", "google"] as const;
type P = (typeof PLATFORMS)[number];
const plat = (v: string): P => { if (!PLATFORMS.includes(v as P)) throw new Error("bad platform"); return v as P; };
const pname = (p: P) => (p === "meta" ? "Meta Ads" : "Google Ads");

export async function connectPlatform(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const p = plat(str(fd, "platform"));
    const prev = await db.adConnection.findUnique({ where: { organizationId_platform: { organizationId: O, platform: p } } });
    const old = j<Record<string, unknown>>(prev?.config, {});
    const keep = (k: string) => str(fd, k) || (old[k] as string | undefined) || ""; // blank secret field = keep stored value
    const fe: Record<string, string> = {};
    let config: Record<string, unknown>;
    let extId: string;
    if (p === "meta") {
      const ids = str(fd, "adAccountIds").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
      const accessToken = keep("accessToken");
      if (!accessToken) fe.accessToken = L("נדרש Access Token", "Access token is required");
      if (!ids.length) fe.adAccountIds = L("נדרש לפחות חשבון מודעות אחד (act_…)", "At least one ad account id (act_…) is required");
      if (ids.some((x) => !/^(act_)?\d+$/.test(x))) fe.adAccountIds = L("מזהה חשבון לא תקין — ספרות בלבד, אפשר עם act_", "Invalid account id — digits, optionally prefixed act_");
      config = { accessToken, adAccountIds: ids, apiVersion: str(fd, "apiVersion") || "v19.0" };
      extId = ids.map((x) => (x.startsWith("act_") ? x : `act_${x}`)).join(", ");
    } else {
      const customerId = str(fd, "customerId");
      config = { developerToken: keep("developerToken"), customerId, loginCustomerId: str(fd, "loginCustomerId"), clientId: str(fd, "clientId"), clientSecret: keep("clientSecret"), refreshToken: keep("refreshToken"), apiVersion: str(fd, "apiVersion") || "v21" };
      for (const k of ["developerToken", "clientId", "clientSecret", "refreshToken"]) if (!config[k]) fe[k] = L("שדה חובה", "Required");
      if (!/^\d{3}-?\d{3}-?\d{4}$/.test(customerId)) fe.customerId = L("Customer ID בפורמט 123-456-7890", "Customer ID like 123-456-7890");
      extId = customerId;
    }
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש להשלים את פרטי החיבור", "Complete the connection details") };
    const name = str(fd, "name") || prev?.name || pname(p);
    await db.adConnection.upsert({
      where: { organizationId_platform: { organizationId: O, platform: p } },
      create: { organizationId: O, platform: p, connected: true, name, extId, accounts: p === "meta" ? (config.adAccountIds as string[]).length : 1, config: JSON.stringify(config) },
      update: { connected: true, name, extId, accounts: p === "meta" ? (config.adAccountIds as string[]).length : 1, config: JSON.stringify(config) },
    });
    await audit(ctx, { action: "ads.connected", entityType: "integration", entityLabel: pname(p), after: { extId, name } });
    return { ok: true, message: L(`${pname(p)} חובר · לחצו "סנכרון עכשיו" כדי למשוך את ההוצאה`, `${pname(p)} connected · click "Sync now" to pull spend`) };
  });
}

export async function disconnectPlatform(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const p = plat(str(fd, "platform"));
    await db.adConnection.updateMany({ where: { organizationId: ctx.org.id, platform: p }, data: { connected: false, config: "{}" } });
    await audit(ctx, { action: "ads.disconnected", entityType: "integration", entityLabel: pname(p) });
    await logIntegration(ctx.org.id, pname(p), "disconnect", `נותק ע״י ${ctx.user.name}`, "warn");
    return { ok: true, message: L(`${pname(p)} נותק · פרטי הגישה נמחקו, הקמפיינים נשמרו`, `${pname(p)} disconnected · credentials removed, campaigns kept`) };
  });
}

export async function syncNow(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const p = plat(str(fd, "platform"));
    try {
      const r = await syncPlatform(ctx.org.id, p);
      await audit(ctx, { action: "ads.synced", entityType: "integration", entityLabel: pname(p), after: r });
      return { ok: true, message: L(`${pname(p)}: ${r.total} קמפיינים · ${r.created} חדשים · ${r.assigned} שויכו`, `${pname(p)}: ${r.total} campaigns · ${r.created} new · ${r.assigned} assigned`) };
    } catch (e) {
      if (e instanceof NotConfigured) return { ok: false, error: L(`${pname(p)} לא מוגדר: חסרים פרטי גישה (${p === "meta" ? "Access Token ומזהי חשבון מודעות" : "Developer token, Customer ID ו־OAuth"}). לחצו "התחברות" והזינו אותם.`, `${pname(p)} is not configured: missing credentials (${p === "meta" ? "access token and ad account ids" : "developer token, customer id and OAuth"}). Click "Connect" and enter them.`) };
      return { ok: false, error: L(`הסנכרון מול ${pname(p)} נכשל: ${e instanceof Error ? e.message : String(e)}`, `${pname(p)} sync failed: ${e instanceof Error ? e.message : String(e)}`) };
    }
  });
}

export async function importCsv(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const f = fd.get("file");
    if (!(f instanceof File) || f.size === 0) return { ok: false, fieldErrors: { file: L("יש לבחור קובץ CSV", "Choose a CSV file") } };
    if (f.size > 5 * 1024 * 1024) return { ok: false, fieldErrors: { file: L("הקובץ גדול מ־5MB", "File is larger than 5MB") } };
    try {
      const r = await importCampaignCsv(ctx.org.id, await f.text(), str(fd, "month") || ym());
      await audit(ctx, { action: "ads.csv_import", entityType: "integration", entityLabel: f.name, after: r });
      await logIntegration(ctx.org.id, "CSV · פלטפורמות", f.name, `${r.created} חדשים · ${r.updated} עודכנו · ${r.assigned} שויכו${r.skipped ? ` · ${r.skipped} שורות נדחו` : ""}`, r.skipped ? "warn" : "ok");
      return { ok: true, message: L(`נקלטו ${r.created + r.updated} קמפיינים · ${r.assigned} שויכו אוטומטית${r.skipped ? ` · ${r.skipped} שורות נדחו (${r.errors.slice(0, 3).join(", ")})` : ""}`, `Imported ${r.created + r.updated} campaigns · ${r.assigned} auto-assigned${r.skipped ? ` · ${r.skipped} rows rejected (${r.errors.slice(0, 3).join(", ")})` : ""}`) };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (m === "missing_columns") return { ok: false, error: L("בקובץ חסרות העמודות campaign ו־spend (שורת כותרת: platform,account,campaign,spend,month)", "The file is missing campaign and spend columns (header: platform,account,campaign,spend,month)") };
      if (m === "empty") return { ok: false, error: L("הקובץ ריק", "The file is empty") };
      throw e;
    }
  });
}

export async function assignCampaign(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const camp = await db.campaign.findFirst({ where: { id: str(fd, "campaignId"), organizationId: O } });
    if (!camp) throw new Error("campaign not found");
    const clientId = str(fd, "clientId") || null;
    if (clientId && !(await db.client.findFirst({ where: { id: clientId, organizationId: O } }))) throw new Error("client not found");
    await db.campaign.update({ where: { id: camp.id }, data: { clientId, how: clientId ? "manual" : null } });
    await recomputeMediaSpent(O, camp.month);
    await audit(ctx, { action: "ads.assigned", entityType: "campaign", entityId: camp.id, entityLabel: camp.name, before: { clientId: camp.clientId, how: camp.how }, after: { clientId, how: clientId ? "manual" : null } });
    return { ok: true, message: clientId ? L("הקמפיין שויך · ההוצאה נספרת בתקציב המדיה של הלקוח", "Campaign assigned · spend now counts in the client's media budget") : L("השיוך הוסר", "Assignment removed") };
  });
}

export async function addRule(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const prefix = str(fd, "prefix");
    const clientId = str(fd, "clientId");
    const fe: Record<string, string> = {};
    if (!prefix) fe.prefix = L("נדרשת תחילית", "Prefix is required");
    if (!clientId || !(await db.client.findFirst({ where: { id: clientId, organizationId: O } }))) fe.clientId = L("יש לבחור לקוח", "Choose a client");
    if (prefix && (await db.adRule.findFirst({ where: { organizationId: O, prefix } }))) fe.prefix = L("כלל עם התחילית הזו כבר קיים", "A rule with this prefix already exists");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const r = await db.adRule.create({ data: { organizationId: O, prefix, clientId } });
    await audit(ctx, { action: "ads.rule_added", entityType: "ad_rule", entityId: r.id, entityLabel: prefix, after: { prefix, clientId } });
    const applied = await applyAdRules(O);
    return { ok: true, message: L(`הכלל נוסף · ${applied.assigned} קמפיינים שויכו`, `Rule added · ${applied.assigned} campaigns assigned`) };
  });
}

export async function deleteRule(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const r = await db.adRule.findFirst({ where: { id: str(fd, "ruleId"), organizationId: ctx.org.id } });
    if (!r) throw new Error("rule not found");
    await db.adRule.delete({ where: { id: r.id } });
    await audit(ctx, { action: "ads.rule_deleted", entityType: "ad_rule", entityId: r.id, entityLabel: r.prefix, before: { prefix: r.prefix, clientId: r.clientId } });
    return { ok: true, message: L("הכלל נמחק · קמפיינים ששויכו נשארים משויכים", "Rule deleted · already-assigned campaigns keep their client") };
  });
}

export async function applyRulesNow(_: ActionResult, _fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "media");
    const { L } = await getI18n();
    const r = await applyAdRules(ctx.org.id);
    await audit(ctx, { action: "ads.rules_applied", entityType: "ad_rule", after: r });
    return { ok: true, message: r.assigned ? L(`${r.assigned} קמפיינים שויכו לפי הכללים`, `${r.assigned} campaigns assigned by rules`) : L("אין קמפיינים לא משויכים שתואמים כלל", "No unassigned campaigns match a rule") };
  });
}
