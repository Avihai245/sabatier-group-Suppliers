// Server helpers for the suppliers module: health, duplicate prevention, view filters, document requests.
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { token as mkToken } from "@/lib/auth";
import { sendMail, appUrl, btn } from "@/lib/mail";
import { DOC_TYPES } from "@/lib/status";
import { daysBetween, date } from "@/lib/format";
import { CERT_TYPES } from "@/lib/docscan";

export type Health = { level: "ok" | "watch" | "blocked"; he: string[]; en: string[] };
type HealthInput = {
  status: string;
  documents: { type: string; name: string; required: boolean; validUntil: Date | null; status: string }[];
  bankAccounts: { status: string }[];
};

/** blocked: hold/blocked, expired required doc or no verified bank account (none / pending) · watch: doc expiring ≤30d · ok otherwise. */
export function supplierHealth(s: HealthInput): Health {
  const he: string[] = [], en: string[] = [];
  let level: Health["level"] = "ok";
  const now = new Date();
  const bump = (l: Health["level"]) => { if (l === "blocked" || (l === "watch" && level === "ok")) level = l; };
  if (s.status === "hold") { bump("blocked"); he.push("הספק מושהה"); en.push("Supplier on hold"); }
  if (s.status === "blocked") { bump("blocked"); he.push("הספק חסום"); en.push("Supplier blocked"); }
  const pending = s.bankAccounts.some((b) => b.status === "pending");
  if (pending) { bump("blocked"); he.push("שינוי בנק ממתין לאימות"); en.push("Bank change pending verification"); }
  for (const d of s.documents.filter((d) => d.required)) {
    const t = DOC_TYPES[d.type];
    const nm = (l: 0 | 1) => (t ? t[l] : d.name);
    if (d.status === "expired" || (d.validUntil && d.validUntil < now)) {
      bump("blocked"); he.push(`${nm(0)} פג`); en.push(`${nm(1)} expired`);
    } else if (d.validUntil) {
      const days = daysBetween(now, d.validUntil);
      if (days <= 30) { bump("watch"); he.push(`${nm(0)} פג בעוד ${days} ימים`); en.push(`${nm(1)} expires in ${days} days`); }
    }
  }
  // no verified account = nothing can be paid: the same "blocked" the page banner states
  const noBank = !s.bankAccounts.some((b) => b.status === "active" || b.status === "pending");
  if (noBank && !["archived", "inactive"].includes(s.status)) { bump("blocked"); he.push("חסרים פרטי בנק"); en.push("Bank details missing"); }
  return { level, he, en };
}

export const HEALTH_META: Record<Health["level"], { he: string; en: string; tone: "ok" | "warn" | "bad"; shape: "solid" | "hollow" | "cross" }> = {
  ok: { he: "תקין", en: "Healthy", tone: "ok", shape: "solid" },
  watch: { he: "למעקב", en: "Watch", tone: "warn", shape: "hollow" },
  blocked: { he: "חסום לתשלום", en: "Payment blocked", tone: "bad", shape: "cross" },
};

// ───────── views ─────────
export const VIEWS: { key: string; he: string; en: string; statuses: string[] | null }[] = [
  { key: "all", he: "הכל", en: "All", statuses: null },
  { key: "active", he: "פעילים", en: "Active", statuses: ["active"] },
  { key: "onboarding", he: "בקליטה", en: "Onboarding", statuses: ["invited", "onboarding", "missing", "expired"] },
  { key: "review", he: "ממתינים לאישור", en: "Pending review", statuses: ["review"] },
  { key: "signature", he: "ממתינים לחתימה", en: "Pending signature", statuses: ["signature"] },
  { key: "hold", he: "מושהים וחסומים", en: "On hold / blocked", statuses: ["hold", "blocked"] },
  { key: "inactive", he: "לא פעילים וארכיון", en: "Inactive / archived", statuses: ["inactive", "archived"] },
];

export type ListParams = { view: string; cat: string; q: string; owner: string; sort: string; dir: "asc" | "desc"; page: number };

export function listWhere(orgId: string, p: Pick<ListParams, "view" | "cat" | "q" | "owner">, withView = true): Prisma.SupplierWhereInput {
  const w: Prisma.SupplierWhereInput = { organizationId: orgId };
  const v = VIEWS.find((x) => x.key === p.view);
  if (withView && v?.statuses) w.status = { in: v.statuses };
  if (p.cat) w.category = p.cat;
  if (p.owner) w.ownerId = p.owner === "none" ? null : p.owner;
  const q = p.q.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    w.OR = [
      { name: { contains: q } }, { number: { contains: q.toUpperCase() } }, { legalId: { contains: q } },
      { email: { contains: q.toLowerCase() } }, { email: { contains: q } }, { contactName: { contains: q } },
      ...(digits.length >= 3 && digits !== q ? [{ legalId: { contains: digits } }, { number: { contains: digits } }] : []),
    ];
  }
  return w;
}

// ───────── duplicate prevention (spec §9) ─────────
export type DupInput = { legalId?: string | null; email?: string | null; accountNumber?: string | null; branch?: string | null; iban?: string | null };
export type DupHit = { id: string; number: string; name: string; status: string; field: "legalId" | "email" | "bank" };

const normId = (s: string | null | undefined) => String(s ?? "").replace(/[^0-9a-z]/gi, "").toUpperCase();
const normAcct = (s: string | null | undefined) => String(s ?? "").replace(/[^0-9a-z]/gi, "").toUpperCase().replace(/^0+/, "");

/** Finds existing suppliers that share legal id, email or bank account. */
export async function findDuplicates(orgId: string, i: DupInput, excludeId?: string | null): Promise<DupHit[]> {
  const out: DupHit[] = [];
  const id = normId(i.legalId), em = String(i.email ?? "").trim().toLowerCase();
  if (id.length >= 5 || em) {
    const all = await db.supplier.findMany({ where: { organizationId: orgId, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, number: true, name: true, status: true, legalId: true, email: true } });
    for (const s of all) {
      if (id.length >= 5 && normId(s.legalId) === id) out.push({ id: s.id, number: s.number, name: s.name, status: s.status, field: "legalId" });
      else if (em && String(s.email ?? "").trim().toLowerCase() === em) out.push({ id: s.id, number: s.number, name: s.name, status: s.status, field: "email" });
    }
  }
  const acct = normAcct(i.accountNumber), iban = normAcct(i.iban);
  if (acct.length >= 4 || iban.length >= 8) {
    const banks = await db.bankAccount.findMany({
      where: { status: { in: ["active", "pending"] }, supplier: { organizationId: orgId, ...(excludeId ? { id: { not: excludeId } } : {}) } },
      select: { accountNumber: true, branch: true, iban: true, supplier: { select: { id: true, number: true, name: true, status: true } } },
    });
    for (const b of banks) {
      const sameAcct = acct.length >= 4 && normAcct(b.accountNumber) === acct && (!i.branch || !b.branch || normAcct(b.branch) === normAcct(i.branch));
      const sameIban = iban.length >= 8 && (normAcct(b.iban) === iban || normAcct(b.accountNumber) === iban);
      if ((sameAcct || sameIban) && !out.some((o) => o.id === b.supplier.id)) out.push({ ...b.supplier, field: "bank" });
    }
  }
  return out;
}

export function dupMessage(h: DupHit[], locale: "he" | "en") {
  const f = (x: DupHit) => (locale === "en" ? { legalId: "company ID", email: "email", bank: "bank account" } : { legalId: "ח.פ / ע.מ", email: "אימייל", bank: "חשבון בנק" })[x.field];
  return h.map((x) => (locale === "en" ? `${x.number} · ${x.name} has the same ${f(x)}` : `${x.number} · ${x.name} עם אותו ${f(x)}`)).join(" · ");
}

// ───────── document requests ─────────
export async function createDocRequest(o: { orgId: string; supplier: { id: string; name: string; email: string | null }; type: string; period?: string | null; note?: string | null; paymentId?: string | null; createdById?: string | null }) {
  const t = mkToken(24);
  const r = await db.documentRequest.create({ data: { organizationId: o.orgId, supplierId: o.supplier.id, type: o.type, period: o.period || null, note: o.note || null, paymentId: o.paymentId ?? null, token: t, createdById: o.createdById ?? null } });
  if (o.supplier.email) {
    const dt = DOC_TYPES[o.type] ?? [o.type, o.type];
    const link = appUrl(`/upload/${t}`);
    await sendMail(o.orgId, o.supplier.email, `בקשת מסמך: ${dt[0]} · Document request: ${dt[1]}`,
      `<p>שלום ${o.supplier.name},</p><p>נבקש להעלות את המסמך: <b>${dt[0]}</b>${o.period ? ` לתקופה ${o.period}` : ""}.</p>${o.note ? `<p>${o.note}</p>` : ""}<p>Please upload: <b>${dt[1]}</b>${o.period ? ` for ${o.period}` : ""}.</p>${btn(link, "העלאת מסמך · Upload document")}<p style="font-size:12px;color:#78838f">${link}</p>`, "doc_request");
  }
  return r;
}

export function docState(d: { validUntil: Date | null; status: string }) {
  if (d.status === "rejected" || d.status === "pending") return d.status;
  if (!d.validUntil) return "valid";
  const days = daysBetween(new Date(), d.validUntil);
  return days < 0 ? "expired" : days <= 30 ? "expiring" : "valid";
}

export function validityText(d: { validUntil: Date | null }, locale: "he" | "en") {
  if (!d.validUntil) return locale === "en" ? "No expiry date" : "ללא תאריך תפוגה";
  const days = daysBetween(new Date(), d.validUntil);
  if (days < 0) return `${date(d.validUntil)} · ${locale === "en" ? `expired ${-days}d ago` : `פג לפני ${-days} ימים`}`;
  return `${date(d.validUntil)} · ${locale === "en" ? `${days} days left` : `עוד ${days} ימים`}`;
}

/** A document's name for display: in English mode a stored Hebrew name ("אישור ניהול ספרים") is shown as its type's
 *  English name; names in other scripts (file names, "W-8BEN-E") are shown as stored. */
export function docName(d: { type: string; name: string }, locale: "he" | "en") {
  if (locale === "en" && DOC_TYPES[d.type] && /[\u0590-\u05FF]/.test(d.name)) return DOC_TYPES[d.type][1];
  return d.name;
}

/** Status notes the app itself writes, stored in Hebrew and shown in the reader's language. */
export const APPROVAL_NOTES = {
  supplier: ["אושר · ממתין לחתימת הספק על ההסכם", "Approved · awaiting the supplier's signature on the agreement"],
  company: ["אושר · ממתין לחתימת החברה על ההסכם", "Approved · awaiting company signature on the agreement"],
} as const;
const KNOWN_NOTES: (readonly [string, string])[] = [...Object.values(APPROVAL_NOTES), ["נוצר ידנית", "Created manually"], ["יובא מ־CSV", "Imported from CSV"]];
/** True when the note is one of the automatic agreement notes (superseded by the live contract status on the page). */
export const isAgreementNote = (note: string) => Object.values(APPROVAL_NOTES).some((p) => (p as readonly string[]).includes(note));
export function statusNoteText(note: string, locale: "he" | "en") {
  const p = KNOWN_NOTES.find((x) => x.includes(note));
  return p ? p[locale === "en" ? 1 : 0] : note;
}

export const mask = (s: string | null | undefined) => (s ? "••••" + String(s).replace(/\s/g, "").slice(-4) : "—");

/** Document types that are supplier certificates (not invoices, receipts or signed contracts). */
export const isCertType = (t: string) => (CERT_TYPES as readonly string[]).includes(t);

/** The certificates a supplier must hold — one source for the supplier page and the documents screen: what its latest
 *  onboarding invitation asked for, or (created manually / imported, no invitation) what the onboarding form for its
 *  entity type requires. */
export function requiredDocTypes(entityType: string | null, invitationDocs: string[] | null, byEntity: Record<string, string[]>) {
  return (invitationDocs ?? byEntity[entityType ?? ""] ?? []).filter(isCertType);
}
