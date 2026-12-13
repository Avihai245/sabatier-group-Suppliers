// Supplier-portal context: every page and server action re-reads the supplier from the portal session and
// scopes every query by supplierId. Ids coming from forms are always re-checked against this supplier.
import "server-only";
import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/auth";
import { getPortalSupplier, safePortalNext } from "@/lib/portal";
import { getI18n } from "@/i18n";
import type { Supplier, Organization } from "@prisma/client";

export const CONTACT_COOKIE = "pr_portal_contact";
export const BANK_GRANT_COOKIE = "pr_portal_bank";
export { BLOCKED_STATUSES } from "@/lib/portal";
import { BLOCKED_STATUSES } from "@/lib/portal";

export type PortalSupplier = Supplier & { organization: Organization };

/** Who is acting (the contact that signed in, else the supplier's main contact). */
async function currentContact(sup: Supplier) {
  const c = await cookies();
  const id = c.get(CONTACT_COOKIE)?.value;
  if (!id) return null;
  return db.supplierContact.findFirst({ where: { id, supplierId: sup.id } });
}

export async function portalCtx() {
  const sup = (await getPortalSupplier()) as PortalSupplier | null;
  if (!sup) {
    // come back to the page that was asked for after signing in (same-origin portal paths only)
    const next = safePortalNext((await headers()).get("x-pathname"));
    redirect(next === "/portal" ? "/portal/login" : `/portal/login?next=${encodeURIComponent(next)}`);
  }
  if (!sup.portalEnabled || BLOCKED_STATUSES.includes(sup.status)) redirect("/portal/login?closed=1");
  const { L, locale } = await getI18n();
  const contact = await currentContact(sup);
  const actor = contact?.name || sup.contactName || sup.name;
  return { sup, org: sup.organization, L, locale, contact, actor, actorEmail: contact?.email || sup.email || "" };
}

export const budgetControlOn = (sup: Supplier, org: Organization) => sup.budgetMode === "on" || (sup.budgetMode === "system" && org.budgetControl);

export const orgName = (org: Organization, locale: "he" | "en") => (locale === "en" ? org.nameEn || org.name : org.name);

export const mask = (acc: string | null | undefined) => (acc ? `••••${acc.replace(/\s/g, "").slice(-4)}` : "—");

/** The supplier's owner (vendor manager) — the company contact shown in the portal. */
export async function ownerOf(sup: Supplier) {
  if (!sup.ownerId) return null;
  return db.user.findFirst({ where: { id: sup.ownerId, organizationId: sup.organizationId } });
}

/** Suppliers that may use the portal with this email (supplier email or a contact email). */
export async function portalSuppliersByEmail(email: string) {
  const e = email.toLowerCase().trim();
  if (!e || !e.includes("@")) return [];
  const all = await db.supplier.findMany({
    where: { portalEnabled: true, status: { notIn: BLOCKED_STATUSES }, OR: [{ email: { equals: e } }, { contacts: { some: { email: { equals: e } } } }] },
    include: { contacts: true },
    orderBy: { createdAt: "asc" },
  });
  // SQLite equality is case-sensitive: also match mixed-case stored addresses
  if (all.length) return all;
  const loose = await db.supplier.findMany({ where: { portalEnabled: true, status: { notIn: BLOCKED_STATUSES } }, include: { contacts: true } });
  return loose.filter((s) => s.email?.toLowerCase() === e || s.contacts.some((c) => c.email?.toLowerCase() === e));
}

/**
 * Verify a portal OTP with an exact refId (null for sign-in). Same semantics as checkOtp (10 minutes, 5 attempts),
 * but a bank re-verification code can never be used to sign in and vice versa.
 */
export async function checkPortalOtp(email: string, purpose: string, code: string, refId: string | null) {
  const otp = await db.portalOtp.findFirst({ where: { email: email.toLowerCase(), purpose, used: false, refId, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!otp || otp.attempts >= 5) return null;
  if (otp.codeHash !== sha256(code.replace(/\s/g, ""))) {
    await db.portalOtp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return null;
  }
  await db.portalOtp.update({ where: { id: otp.id }, data: { used: true } });
  return otp;
}

/** How many still-unused codes were sent to this address recently (throttles code requests; a used code no longer counts). */
export async function recentOtps(email: string, refId: string | null, minutes = 15) {
  return db.portalOtp.count({ where: { email: email.toLowerCase(), purpose: "login", refId, used: false, createdAt: { gt: new Date(Date.now() - minutes * 60000) } } });
}

/** After a fresh OTP for the bank change: a 15-minute, single-use grant bound to this supplier (server-side row + cookie). */
export async function issueBankGrant(supplierId: string, email: string) {
  const t = crypto.randomBytes(24).toString("base64url");
  await db.portalOtp.create({ data: { email: email.toLowerCase(), purpose: "login", supplierId, refId: `bank-grant:${supplierId}`, codeHash: sha256(t), expiresAt: new Date(Date.now() + 15 * 60000), used: false } });
  const c = await cookies();
  c.set(BANK_GRANT_COOKIE, t, { httpOnly: true, sameSite: "strict", path: "/portal", maxAge: 15 * 60 });
}

export async function hasBankGrant(supplierId: string) {
  const c = await cookies();
  const t = c.get(BANK_GRANT_COOKIE)?.value;
  if (!t) return null;
  return db.portalOtp.findFirst({ where: { supplierId, refId: `bank-grant:${supplierId}`, codeHash: sha256(t), used: false, expiresAt: { gt: new Date() } } });
}

export async function consumeBankGrant(id: string) {
  await db.portalOtp.update({ where: { id }, data: { used: true } });
  const c = await cookies();
  c.delete({ name: BANK_GRANT_COOKIE, path: "/portal" });
}

export const RECEIPT_TYPES = ["receipt", "tax_invoice_receipt", "tax_invoice"];
export const CERT_EXCLUDE = ["invoice", "receipt", "tax_invoice_receipt", "tax_invoice", "contract", "proof"];

/** Certificate state computed from validity (expired / expiring within 30 days / stored status). */
export function docState(d: { status: string; validUntil: Date | null }) {
  if (d.status === "rejected" || d.status === "pending") return d.status;
  if (d.validUntil) {
    const days = (d.validUntil.getTime() - Date.now()) / 86400000;
    if (days < 0) return "expired";
    if (days <= 30) return "expiring";
  }
  return d.status === "expired" ? "expired" : "valid";
}

/**
 * Requests of this supplier under an open duplicate suspicion → the invoice number they resemble (another request of
 * the same supplier), so the portal can ask "if it's separate, write to us". The flag's ref names the other request;
 * a flag without one falls back to the request the exception matched on (same supplier, billing month and total).
 */
export async function duplicateHints(supplierId: string, requests: { id: string; flags: string }[]) {
  const out = new Map<string, string>();
  if (!requests.length) return out;
  const open = await db.exception.findMany({ where: { supplierId, status: "open", type: "duplicate_invoice", requestId: { in: requests.map((r) => r.id) } }, select: { requestId: true } });
  if (!open.length) return out;
  const refOf = new Map<string, string>();
  const noRef: string[] = [];
  for (const e of open) {
    const r = requests.find((x) => x.id === e.requestId);
    if (!r) continue;
    let flags: { code?: string; ref?: string }[] = [];
    try { flags = JSON.parse(r.flags || "[]"); } catch { /* ignore */ }
    const ref = flags.find((f) => (f.code === "twin" || f.code === "duplicate_invoice") && f.ref)?.ref;
    if (ref) refOf.set(r.id, ref); else noRef.push(r.id);
  }
  const twins = refOf.size ? await db.paymentRequest.findMany({ where: { supplierId, id: { in: [...refOf.values()] } }, select: { id: true, invoiceNumber: true } }) : [];
  for (const [rid, ref] of refOf) { const t = twins.find((x) => x.id === ref); if (t) out.set(rid, t.invoiceNumber); else noRef.push(rid); }
  if (noRef.length) {
    const mine = await db.paymentRequest.findMany({ where: { supplierId, id: { in: noRef } }, select: { id: true, billingMonth: true, total: true, currency: true, invoiceNumber: true, createdAt: true } });
    for (const r of mine) {
      // the earliest other live request of this supplier with the same billing month, currency and total (the twin rule)
      const t = await db.paymentRequest.findFirst({
        where: { supplierId, id: { not: r.id }, billingMonth: r.billingMonth, currency: r.currency, total: { gte: r.total - 0.005, lte: r.total + 0.005 }, invoiceNumber: { not: r.invoiceNumber }, status: { notIn: ["cancelled", "draft", "credited"] } },
        orderBy: { createdAt: "asc" }, select: { invoiceNumber: true },
      });
      if (t) out.set(r.id, t.invoiceNumber);
    }
  }
  return out;
}
