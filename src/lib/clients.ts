// Clients module domain logic: profitability, media budget spend roll-up, ad-rule assignment, loss exceptions.
// Owned by the clients/integrations module. Pure server code — screens and route handlers call into it.
import "server-only";
import { db, j } from "./db";
import { nextNumber } from "./numbering";
import { notify } from "./notify";
import { openException } from "./engine/requests";
import { ym } from "./format";
import type { Client, SupplierBudget } from "@prisma/client";

export const WATCH_PCT = 25; // margin below this % is flagged "watch"; below 0 is a loss

export const CLIENT_STATUS = {
  active: { he: "פעיל", en: "Active", tone: "ok", shape: "solid" },
  hold: { he: "מושהה", en: "On hold", tone: "warn", shape: "half" },
  inactive: { he: "לא פעיל", en: "Inactive", tone: "neutral", shape: "hollow" },
} as const;

export const PARTNER_DIR: Record<string, [string, string]> = {
  in: ["הגיע דרך שותף", "Referred in"],
  out: ["הפנינו לשותף", "Referred out"],
  joint: ["משותף", "Joint"],
};

export const PAY_METHODS: Record<string, [string, string]> = {
  standing_order: ["הוראת קבע", "Standing order"],
  credit: ["כרטיס אשראי", "Credit card"],
  transfer: ["העברה בנקאית", "Bank transfer"],
  bit: ["ביט", "Bit"],
};

export const REMINDER_KINDS: Record<string, [string, string]> = {
  future_charge: ["חיוב עתידי", "Future charge"],
  collection: ["גבייה", "Collection"],
  renewal: ["חידוש", "Renewal"],
  pricing: ["רווחיות / תמחור", "Pricing"],
};

export const FIELD_TYPES: Record<string, [string, string]> = {
  text: ["טקסט", "Text"], number: ["מספר", "Number"], currency: ["סכום", "Amount"], percent: ["אחוז", "Percent"],
  date: ["תאריך", "Date"], email: ["אימייל", "Email"], phone: ["טלפון", "Phone"], select: ["בחירה", "Select"], bool: ["כן / לא", "Yes / no"],
};

export const FIELD_GROUPS: Record<string, [string, string]> = {
  identity: ["זיהוי", "Identity"], commercial: ["מסחרי", "Commercial"], performance: ["ביצועים", "Performance"], other: ["אחר", "Other"],
};

/** Ready-made field catalog (design: fieldCatalog). Adding one makes it available on every client. */
export const FIELD_CATALOG: { key: string; label: string; labelEn: string; type: string; group: string; options?: string[] }[] = [
  { key: "mgmtPct", label: "אחוז ניהול מדיה", labelEn: "Media management %", type: "percent", group: "commercial" },
  { key: "platformFee", label: "עמלת פלטפורמה", labelEn: "Platform fee", type: "percent", group: "commercial" },
  { key: "roas", label: "יעד ROAS", labelEn: "ROAS target", type: "number", group: "performance" },
  { key: "credit", label: "מסגרת אשראי", labelEn: "Credit limit", type: "currency", group: "commercial" },
  { key: "renewal", label: "תאריך חידוש", labelEn: "Renewal date", type: "date", group: "commercial" },
  { key: "acct", label: "כרטיס הנה״ח", labelEn: "Ledger account", type: "text", group: "identity" },
  { key: "channel", label: "ערוץ רכישה", labelEn: "Acquisition channel", type: "select", group: "performance", options: ["הפניה", "אורגני", "ממומן", "שותף"] },
  { key: "clientNo", label: "מספר לקוח", labelEn: "Client no.", type: "text", group: "identity" },
];

export type Flag = "loss" | "watch" | "ok" | "none";
export type Fin = { revenue: number; cost: number; margin: number; marginPct: number | null; flag: Flag; suppliers: number };

export function monthRange(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return { gte: new Date(y, mo - 1, 1), lt: new Date(y, mo, 1) };
}

export function flagOf(revenue: number, cost: number): { margin: number; marginPct: number | null; flag: Flag } {
  const margin = revenue - cost;
  if (revenue === 0 && cost === 0) return { margin: 0, marginPct: null, flag: "none" };
  const marginPct = revenue > 0 ? (margin / revenue) * 100 : null;
  const flag: Flag = margin < 0 ? "loss" : marginPct !== null && marginPct < WATCH_PCT ? "watch" : "ok";
  return { margin, marginPct, flag };
}

type BudgetWithPaid = SupplierBudget & { paid: number };

/**
 * Supplier cost per client for a month: each open SupplierBudget row (clientId set, that month) counts its budget as
 * committed cost; when paid/approved requests linked to the budget exceed it, the actual figure wins. Closed (unlinked)
 * budgets count only what was actually paid against them.
 */
export async function clientBudgets(orgId: string, month: string, clientIds?: string[]) {
  const budgets = await db.supplierBudget.findMany({
    where: { organizationId: orgId, month, clientId: clientIds ? { in: clientIds } : { not: null } },
    include: { supplier: { select: { id: true, name: true, number: true, category: true } } },
    orderBy: { createdAt: "asc" },
  });
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { usdRate: true } });
  const reqs = budgets.length
    ? await db.paymentRequest.findMany({ where: { organizationId: orgId, budgetId: { in: budgets.map((b) => b.id) }, status: { in: ["approved", "scheduled", "paid"] } }, select: { budgetId: true, amountBeforeVat: true, currency: true, rateAtPayment: true, rateAtApproval: true } })
    : [];
  const paidBy: Record<string, number> = {};
  for (const r of reqs) {
    const rate = r.currency === "USD" ? r.rateAtPayment ?? r.rateAtApproval ?? org?.usdRate ?? 3.67 : 1;
    paidBy[r.budgetId!] = (paidBy[r.budgetId!] ?? 0) + r.amountBeforeVat * rate;
  }
  return budgets.map((b) => ({ ...b, paid: paidBy[b.id] ?? 0 })) as (BudgetWithPaid & { supplier: { id: string; name: string; number: string; category: string | null } })[];
}

export const budgetCost = (b: { status: string; budget: number; paid: number }) => (b.status === "open" ? Math.max(b.budget, b.paid) : b.paid);

/** Revenue (ok Cardcom transactions), supplier cost and margin for every client in a month. */
export async function clientFinancials(orgId: string, month: string = ym(), clientIds?: string[]) {
  const range = monthRange(month);
  const [tx, budgets] = await Promise.all([
    db.cardcomTransaction.findMany({ where: { organizationId: orgId, status: "ok", date: range, ...(clientIds ? { clientId: { in: clientIds } } : {}) }, select: { clientId: true, amount: true } }),
    clientBudgets(orgId, month, clientIds),
  ]);
  const out: Record<string, Fin> = {};
  const get = (id: string) => (out[id] ??= { revenue: 0, cost: 0, margin: 0, marginPct: null, flag: "none", suppliers: 0 });
  for (const t of tx) get(t.clientId).revenue += t.amount;
  const sup: Record<string, Set<string>> = {};
  for (const b of budgets) {
    get(b.clientId!).cost += budgetCost(b);
    if (b.status === "open") (sup[b.clientId!] ??= new Set()).add(b.supplierId);
  }
  for (const [id, f] of Object.entries(out)) Object.assign(f, flagOf(f.revenue, f.cost), { suppliers: sup[id]?.size ?? 0 });
  return out;
}

export const emptyFin: Fin = { revenue: 0, cost: 0, margin: 0, marginPct: null, flag: "none", suppliers: 0 };

/** Partner cut for a client given its revenue: % of revenue or a fixed monthly amount. */
export function partnerCut(c: Pick<Client, "partnerId" | "feeType" | "fee">, revenue: number) {
  if (!c.partnerId || !c.fee || revenue <= 0) return 0; // the partner's share comes out of collected revenue
  return c.feeType === "fixed" ? c.fee : (revenue * c.fee) / 100;
}

/**
 * Profitability rule: margin < 25% = watch; negative margin = loss → opens a client_loss exception assigned to the
 * client's owner (deduplicated while one is open). Returns the exception when a new one was opened.
 */
export async function checkClientLoss(orgId: string, clientId: string, month: string = ym()) {
  try {
    const client = await db.client.findFirst({ where: { id: clientId, organizationId: orgId } });
    if (!client || client.status === "inactive") return null;
    const fin = (await clientFinancials(orgId, month, [clientId]))[clientId];
    if (!fin || fin.flag !== "loss") return null;
    const existing = await db.exception.findFirst({ where: { organizationId: orgId, type: "client_loss", status: "open", clientId } });
    if (existing) return null;
    const ex = await openException({
      orgId, type: "client_loss", severity: "high", clientId, amount: Math.round(-fin.margin), currency: "ILS",
      title: `לקוח בהפסד · ${client.name}`, titleEn: `Client at a loss · ${client.name}`,
      detail: `${month}: הכנסה ₪${Math.round(fin.revenue).toLocaleString("en-US")} · עלות ספקים ₪${Math.round(fin.cost).toLocaleString("en-US")} · הפסד ₪${Math.round(-fin.margin).toLocaleString("en-US")}`,
      detailEn: `${month}: revenue ₪${Math.round(fin.revenue).toLocaleString("en-US")} · supplier cost ₪${Math.round(fin.cost).toLocaleString("en-US")} · loss ₪${Math.round(-fin.margin).toLocaleString("en-US")}`,
    });
    if (client.ownerId && ex.ownerId !== client.ownerId) {
      await db.exception.update({ where: { id: ex.id }, data: { ownerId: client.ownerId } });
      await notify([client.ownerId], { kind: "exception", title: `לקוח בהפסד · ${client.name}`, titleEn: `Client at a loss · ${client.name}`, body: ex.detail ?? "", bodyEn: `${month}: revenue ₪${Math.round(fin.revenue).toLocaleString("en-US")} · supplier cost ₪${Math.round(fin.cost).toLocaleString("en-US")} · loss ₪${Math.round(-fin.margin).toLocaleString("en-US")}`, link: `/clients/${client.id}?tab=profit` });
    }
    return ex;
  } catch (e) {
    console.error("[checkClientLoss]", e);
    return null;
  }
}

/** Org-scoped sequential client number that never collides with existing numbers (CL-1043 after CL-1042). */
export async function nextClientNumber(orgId: string) {
  return bumpAndNext(orgId, "CL", (await db.client.findMany({ where: { organizationId: orgId }, select: { number: true } })).map((c) => c.number));
}
export async function nextPartnerCode(orgId: string) {
  return bumpAndNext(orgId, "PT", (await db.partner.findMany({ where: { organizationId: orgId }, select: { code: true } })).map((c) => c.code));
}
async function bumpAndNext(orgId: string, kind: "CL" | "PT", existing: string[]) {
  const max = Math.max(0, ...existing.map((n) => Number(n.replace(/\D/g, "")) || 0));
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const counters = j<Record<string, number>>(org.counters, {});
  if ((counters[kind] ?? 0) < max) {
    counters[kind] = max;
    await db.organization.update({ where: { id: orgId }, data: { counters: JSON.stringify(counters) } });
  }
  return nextNumber(orgId, kind);
}

// ───────── Media / ads ─────────

export async function isMonthClosed(orgId: string, month: string) {
  return !!(await db.mediaMonthClose.findUnique({ where: { organizationId_month: { organizationId: orgId, month } } }));
}

/** Assign unassigned campaigns whose name starts with a rule prefix (case-insensitive). Returns how many were assigned. */
export async function applyAdRules(orgId: string, month?: string) {
  const rules = await db.adRule.findMany({ where: { organizationId: orgId } });
  if (!rules.length) return { assigned: 0, months: [] as string[] };
  const camps = await db.campaign.findMany({ where: { organizationId: orgId, clientId: null, ...(month ? { month } : {}) } });
  const sorted = [...rules].sort((a, b) => b.prefix.length - a.prefix.length); // longest prefix wins
  let assigned = 0;
  const months = new Set<string>();
  for (const c of camps) {
    const r = sorted.find((x) => c.name.toLowerCase().startsWith(x.prefix.toLowerCase()));
    if (!r) continue;
    await db.campaign.update({ where: { id: c.id }, data: { clientId: r.clientId, how: "rule" } });
    assigned++;
    months.add(c.month);
  }
  for (const m of months) await recomputeMediaSpent(orgId, m);
  return { assigned, months: [...months] };
}

/**
 * Roll assigned campaign spend into MediaBudget.spent for the month. Rows whose spend was entered manually keep the
 * manual figure; pending/auto rows become "auto". Closed months are never changed.
 */
export async function recomputeMediaSpent(orgId: string, month: string) {
  if (await isMonthClosed(orgId, month)) return 0;
  const [camps, rows] = await Promise.all([
    db.campaign.findMany({ where: { organizationId: orgId, month, clientId: { not: null } }, select: { clientId: true, spend: true } }),
    db.mediaBudget.findMany({ where: { organizationId: orgId, month } }),
  ]);
  const by: Record<string, number> = {};
  for (const c of camps) by[c.clientId!] = (by[c.clientId!] ?? 0) + c.spend;
  let n = 0;
  for (const r of rows) {
    if (r.spentSource === "manual") continue;
    const s = by[r.clientId];
    if (s === undefined) {
      // nothing assigned anymore: an auto row falls back to pending
      if (r.spentSource === "auto") { await db.mediaBudget.update({ where: { id: r.id }, data: { spent: 0, spentSource: "pending" } }); n++; }
      continue;
    }
    if (r.spent !== s || r.spentSource !== "auto") { await db.mediaBudget.update({ where: { id: r.id }, data: { spent: Math.round(s * 100) / 100, spentSource: "auto" } }); n++; }
  }
  return n;
}

/** Create MediaBudget rows for every active client with a monthly media budget (approved = client file value). */
export async function openMediaMonth(orgId: string, month: string) {
  if (await isMonthClosed(orgId, month)) return 0;
  const clients = await db.client.findMany({ where: { organizationId: orgId, status: "active", mediaBudget: { gt: 0 } } });
  const existing = new Set((await db.mediaBudget.findMany({ where: { organizationId: orgId, month }, select: { clientId: true } })).map((r) => r.clientId));
  let n = 0;
  for (const c of clients) {
    if (existing.has(c.id)) continue;
    const fee = Number(j<Record<string, string>>(c.values, {}).mgmtPct) || 0;
    await db.mediaBudget.create({ data: { organizationId: orgId, clientId: c.id, month, approved: c.mediaBudget, spent: 0, spentSource: "pending", approvedSource: "file", feePct: fee } });
    n++;
  }
  await recomputeMediaSpent(orgId, month);
  return n;
}

// ───────── CSV ─────────

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF, BOM, comma or semicolon). */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, "");
  const firstLine = s.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

export const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && /^[\s]*[=+@]|^[\s]*-(?![\d.]+$)/.test(s)) s = "'" + s; // spreadsheet formula guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toNumber = (v: string | undefined) => {
  if (!v) return NaN;
  return Number(v.replace(/[₪$€,\s]/g, ""));
};

const PLATFORM_ALIASES: Record<string, string> = { meta: "meta", facebook: "meta", fb: "meta", instagram: "meta", google: "google", "google ads": "google", adwords: "google" };
export const normPlatform = (v: string) => PLATFORM_ALIASES[v.toLowerCase().trim()] ?? (v.toLowerCase().trim() || "other");

/**
 * Import a platform CSV (columns: platform, account, campaign, spend[, month]). Upserts Campaign rows by
 * (platform, account, campaign, month), applies prefix rules to unassigned ones and rolls spend into media budgets.
 */
export async function importCampaignCsv(orgId: string, text: string, defaultMonth = ym()) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("empty");
  const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z_]/g, ""));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iP = col("platform"), iA = col("account", "accountname", "account_name"), iC = col("campaign", "campaignname", "campaign_name", "name"), iS = col("spend", "cost", "amount", "amountspent"), iM = col("month");
  if (iC < 0 || iS < 0) throw new Error("missing_columns");
  let created = 0, updated = 0, skipped = 0;
  const months = new Set<string>();
  const errors: string[] = [];
  for (let r = 1; r < rows.length; r++) {
    const x = rows[r];
    const name = x[iC];
    const spend = toNumber(x[iS]);
    const month = iM >= 0 && /^\d{4}-\d{2}$/.test(x[iM] ?? "") ? x[iM] : defaultMonth;
    if (!name || !isFinite(spend)) { skipped++; errors.push(`row ${r + 1}`); continue; }
    const platform = iP >= 0 ? normPlatform(x[iP] ?? "") : "other";
    const account = iA >= 0 ? x[iA] || null : null;
    const ex = await db.campaign.findFirst({ where: { organizationId: orgId, platform, account, name, month } });
    if (ex) { await db.campaign.update({ where: { id: ex.id }, data: { spend } }); updated++; }
    else { await db.campaign.create({ data: { organizationId: orgId, platform, account, name, month, spend, live: true } }); created++; }
    months.add(month);
  }
  let assigned = 0;
  for (const m of months) { assigned += (await applyAdRules(orgId, m)).assigned; await recomputeMediaSpent(orgId, m); }
  return { created, updated, skipped, assigned, months: [...months], errors };
}
