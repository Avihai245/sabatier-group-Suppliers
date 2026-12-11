// Certificates & validity (spec screen 25): status upkeep by validUntil, missing required types, expiry notices.
// Owned by the documents module; `runDocumentScan(orgId)` is safe for the daily job runner to call.
//
// Org-wide rules are stored as ONE SavedView row (screen "documents-rules", name "org") per organization — the schema
// has no settings column for this; SavedView already holds JSON `params`, and the row is read org-wide regardless of
// the userId that last saved it (userId = last editor).
import "server-only";
import { db, j } from "./db";
import { token as mkToken } from "./auth";
import { sendMail, appUrl, btn } from "./mail";
import { notify } from "./notify";
import { audit } from "./audit";
import { DOC_TYPES } from "./status";
import type { Document, Supplier } from "@prisma/client";

/** Certificate types a supplier must hold (not invoices / receipts / contracts). */
export const CERT_TYPES = ["books", "withholding", "incorporation", "bank_ownership", "insurance", "w8", "other"] as const;

export type DocRules = { lead: 14 | 30 | 60; notifySupplier: boolean; notifyOwner: boolean; activeOnly: boolean };
export const DEFAULT_RULES: DocRules = { lead: 30, notifySupplier: true, notifyOwner: true, activeOnly: true };
const RULES_SCREEN = "documents-rules";

export async function getDocRules(orgId: string): Promise<DocRules> {
  const row = await db.savedView.findFirst({ where: { organizationId: orgId, screen: RULES_SCREEN }, orderBy: { createdAt: "desc" } });
  const r = { ...DEFAULT_RULES, ...j<Partial<DocRules>>(row?.params, {}) };
  if (![14, 30, 60].includes(r.lead)) r.lead = 30;
  return r;
}

export async function saveDocRules(orgId: string, userId: string, r: DocRules) {
  const row = await db.savedView.findFirst({ where: { organizationId: orgId, screen: RULES_SCREEN } });
  if (row) await db.savedView.update({ where: { id: row.id }, data: { params: JSON.stringify(r), userId } });
  else await db.savedView.create({ data: { organizationId: orgId, userId, screen: RULES_SCREEN, name: "org", params: JSON.stringify(r) } });
}

const DAY = 86400000;
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const daysLeft = (until: Date | null) => (until ? Math.round((startOfDay(until).getTime() - startOfDay().getTime()) / DAY) : null);

/** Validity status for a certificate given the lead time (pending/rejected are review states and are kept). */
export function validityStatus(d: Pick<Document, "validUntil" | "status">, lead: number) {
  if (d.status === "pending" || d.status === "rejected") return d.status;
  const left = daysLeft(d.validUntil);
  if (left === null) return "valid";
  if (left < 0) return "expired";
  if (left <= lead) return "expiring";
  return "valid";
}

/** Required certificate types per supplier entity type, from the org's onboarding form templates. */
export async function requiredTypesByEntity(orgId: string) {
  const forms = await db.formTemplate.findMany({ where: { organizationId: orgId }, select: { entityType: true, requiredDocs: true } });
  const map: Record<string, string[]> = {};
  for (const f of forms) if (f.entityType) map[f.entityType] = [...new Set([...(map[f.entityType] ?? []), ...j<string[]>(f.requiredDocs, [])])].filter((t) => (CERT_TYPES as readonly string[]).includes(t));
  if (!map.exempt && map.licensed) map.exempt = map.licensed;
  return map;
}

/** Latest version per (supplier, type) — older versions are history. */
export function latestPerType<T extends Pick<Document, "supplierId" | "type" | "version" | "createdAt">>(docs: T[]) {
  const m = new Map<string, T>();
  for (const d of docs) {
    const k = `${d.supplierId}:${d.type}`;
    const cur = m.get(k);
    if (!cur || d.version > cur.version || (d.version === cur.version && d.createdAt > cur.createdAt)) m.set(k, d);
  }
  return [...m.values()];
}

export function supplierEmail(s: Pick<Supplier, "email"> & { contacts?: { email: string | null; isPrimary: boolean }[] }) {
  return s.email || s.contacts?.find((c) => c.isPrimary && c.email)?.email || s.contacts?.find((c) => c.email)?.email || null;
}

/** Create (or reuse the open) DocumentRequest for a supplier+type and email the supplier an upload link. */
export async function requestDocument(o: { orgId: string; supplierId: string; type: string; period?: string | null; note?: string | null; createdById?: string | null; reason?: "request" | "expiry" }) {
  const sup = await db.supplier.findFirst({ where: { id: o.supplierId, organizationId: o.orgId }, include: { contacts: true, organization: true } });
  if (!sup) throw new Error("ספק לא נמצא · Supplier not found");
  const to = supplierEmail(sup);
  if (!to) throw new Error("לספק אין כתובת אימייל · Supplier has no email");
  let req = await db.documentRequest.findFirst({ where: { organizationId: o.orgId, supplierId: sup.id, type: o.type, status: "pending", period: o.period ?? null } });
  if (req) req = await db.documentRequest.update({ where: { id: req.id }, data: { reminders: { increment: 1 }, lastReminderAt: new Date(), note: o.note ?? req.note } });
  else req = await db.documentRequest.create({ data: { organizationId: o.orgId, supplierId: sup.id, type: o.type, period: o.period ?? null, note: o.note ?? null, token: mkToken(24), createdById: o.createdById ?? null, lastReminderAt: new Date() } });
  const [he, en] = DOC_TYPES[o.type] ?? [o.type, o.type];
  const link = appUrl("/upload/" + req.token);
  const orgName = sup.organization.name;
  const subject = o.reason === "expiry" ? `תוקף מסמך עומד לפוג · ${he} · ${orgName}` : `בקשה למסמך · ${he} · ${orgName}`;
  const intro = o.reason === "expiry"
    ? `<p>שלום ${sup.contactName || sup.name},</p><p>תוקף ה<b>${he}</b> שלכם אצל ${orgName} פג או עומד לפוג. כדי שלא יעוכבו תשלומים, נא להעלות אישור מעודכן.</p>`
    : `<p>שלום ${sup.contactName || sup.name},</p><p>${orgName} מבקשת מכם את המסמך: <b>${he}</b>${o.period ? ` (${o.period})` : ""}.</p>`;
  await sendMail(o.orgId, to, subject, `${intro}${o.note ? `<p>הערה: ${o.note.replace(/</g, "&lt;")}</p>` : ""}${btn(link, "העלאת המסמך · Upload")}<p style="font-size:12px;color:#8a96a3">${en}${o.period ? ` · ${o.period}` : ""} — please upload via the secure link above.</p>`, "doc-request");
  return { request: req, to, link };
}

export type ScanReport = { checked: number; updated: number; valid: number; expiring: number; expired: number; missing: number; suppliersNotified: number; ownersNotified: number; skipped: number };

/** Recompute validity statuses, then notify suppliers (email + upload link) and owners (in-app) per the org rules. */
export async function runDocumentScan(orgId: string, actor?: { id: string; name: string } | null): Promise<ScanReport> {
  const rules = await getDocRules(orgId);
  const docs = await db.document.findMany({ where: { organizationId: orgId, supplierId: { not: null }, type: { in: [...CERT_TYPES] } } });
  let updated = 0;
  for (const d of docs) {
    const st = validityStatus(d, rules.lead);
    if (st !== d.status) { await db.document.update({ where: { id: d.id }, data: { status: st } }); d.status = st; updated++; }
  }
  const latest = latestPerType(docs);
  const suppliers = await db.supplier.findMany({ where: { organizationId: orgId, status: { notIn: ["archived", "invited", "expired"] } }, include: { contacts: true } });
  const reqTypes = await requiredTypesByEntity(orgId);
  let missing = 0;
  for (const s of suppliers.filter((x) => x.status === "active")) {
    for (const t of reqTypes[s.entityType ?? ""] ?? []) if (!latest.some((d) => d.supplierId === s.id && d.type === t && d.status !== "rejected")) missing++;
  }
  const attention = latest.filter((d) => (d.status === "expiring" || d.status === "expired") && (d.required || d.status === "expiring"));
  const bySup = new Map<string, Document[]>();
  for (const d of attention) bySup.set(d.supplierId!, [...(bySup.get(d.supplierId!) ?? []), d]);
  let suppliersNotified = 0, skipped = 0;
  const ownerSummary = new Map<string, string[]>();
  for (const [supId, list] of bySup) {
    const s = suppliers.find((x) => x.id === supId);
    if (!s) continue;
    if (rules.activeOnly && s.status !== "active") { skipped++; continue; }
    if (rules.notifySupplier && supplierEmail(s)) {
      let sent = false;
      for (const d of list) {
        const open = await db.documentRequest.findFirst({ where: { organizationId: orgId, supplierId: s.id, type: d.type, status: "pending" } });
        if (open?.lastReminderAt && Date.now() - open.lastReminderAt.getTime() < DAY) continue; // already told within 24h
        await requestDocument({ orgId, supplierId: s.id, type: d.type, createdById: actor?.id, reason: "expiry" });
        sent = true;
      }
      if (sent) suppliersNotified++; else skipped++;
    }
    if (rules.notifyOwner && s.ownerId) ownerSummary.set(s.ownerId, [...(ownerSummary.get(s.ownerId) ?? []), `${s.name}: ${list.map((d) => d.name).join(", ")}`]);
  }
  for (const [ownerId, lines] of ownerSummary) {
    await notify([ownerId], { kind: "doc", title: `${lines.length} ספקים עם אישורים שפגים או פגו`, titleEn: `${lines.length} suppliers with expiring or expired certificates`, body: lines.slice(0, 6).join(" · "), link: "/documents?view=attention" });
  }
  const valid = latest.filter((d) => d.status === "valid").length;
  const report: ScanReport = { checked: docs.length, updated, valid, expiring: latest.filter((d) => d.status === "expiring").length, expired: latest.filter((d) => d.status === "expired").length, missing, suppliersNotified, ownersNotified: ownerSummary.size, skipped };
  await audit(null, { orgId, actorId: actor?.id ?? null, actorName: actor?.name ?? "system", action: "documents.scan", entityType: "Document", entityLabel: `lead ${rules.lead}d`, after: report });
  return report;
}
