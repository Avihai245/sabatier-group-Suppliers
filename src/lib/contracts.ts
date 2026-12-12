// Contract & e-signature service. INTERFACE OWNED BY THE CONTRACTS MODULE (implement bodies there).
// Other modules (supplier onboarding, portal) call these functions.
//
// Flow: template → contract PDF (copied base PDF or rendered body text) → Signature rows in template signer order →
// sequential signing via /sign/[token] (email OTP) or internally from /contracts/[id] → when all signed, the final PDF is
// stamped (signature images / names / dates into the template field rectangles) + an audit-trail page, hashed (SHA-256),
// stored, and the contract becomes active.
import "server-only";
import { rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { db, j } from "./db";
import { sha256, token as mkToken } from "./auth";
import { audit } from "./audit";
import { notify } from "./notify";
import { sendMail, appUrl, btn, esc } from "./mail";
import { nextNumber } from "./numbering";
import { saveBuffer, readStored } from "./files";
import { newPdf, loadPdf, drawLine, wrap, visual } from "./pdf";
import { emitWebhook } from "./webhooks";
import { ROLE_DEFAULTS, restrictActions, type Role } from "./perms";
import type { Contract, ContractTemplate, Organization, Signature, Supplier, User } from "@prisma/client";

export type SignInput = {
  imageData: string; typedName: string; ip: string; userAgent: string; otpVerified: boolean;
  /** What the signer typed / ticked in their own fields ({fieldId: value}). */
  values?: Record<string, string>;
  /** Legacy in-form signature (supplier onboarding wizard) has no document overlay to fill fields on. */
  skipFieldCheck?: boolean;
};

// ───────────────────────── types & labels ─────────────────────────
// A field is a rectangle on a page + what it holds (type) + who fills it (signer):
//   supplier / company / third — that party fills it while signing (their turn in the signing order);
//   sender — filled in by whoever sends the contract, before it goes out (stamped into the document that gets signed).
export type FieldType = "signature" | "name" | "date" | "legalId" | "text" | "input" | "checkbox";
export type SignerRole = "supplier" | "company" | "third";
export type FieldParty = SignerRole | "sender";
export type TemplateField = { id: string; type: FieldType; signer: FieldParty; page: number; x: number; y: number; w: number; h: number; required?: boolean; label?: string; text?: string };
export type TemplateSigner = { role: SignerRole; label?: string; order: number };

export const FIELD_TYPES: Record<FieldType, [string, string]> = {
  signature: ["חתימה", "Signature"],
  name: ["שם מלא", "Full name"],
  date: ["תאריך", "Date"],
  legalId: ["ח.פ / ע.מ", "Company ID"],
  text: ["טקסט קבוע", "Fixed text"],
  input: ["טקסט למילוי", "Text to fill in"],
  checkbox: ["תיבת סימון", "Checkbox"],
};
/** Types the sender can pre-fill (a sender never signs through a field). */
export const SENDER_TYPES: FieldType[] = ["input", "checkbox", "date", "text"];
/** Types whose value is typed / ticked by a person (everything else is derived automatically). */
export const FILLABLE: FieldType[] = ["input", "checkbox"];
export const MAX_FIELD_VALUE = 300;
export const SIGNER_ROLES: Record<SignerRole, [string, string]> = {
  supplier: ["ספק", "Supplier"],
  company: ["החברה", "Company"],
  third: ["יועץ משפטי", "Legal counsel"],
};

export const templateFields = (t: Pick<ContractTemplate, "fields">) => j<TemplateField[]>(t.fields, []);
/** Fields of a contract: the snapshot taken when it was created (legacy contracts fall back to the live template). */
export function contractFields(c: Pick<Contract, "fields">, tpl: Pick<ContractTemplate, "fields"> | null) {
  const snap = j<TemplateField[]>(c.fields, []);
  return snap.length ? snap : tpl ? templateFields(tpl) : [];
}
/** Fields the sender has to fill in before sending (for the "new contract" form). */
export const prefillFields = (t: Pick<ContractTemplate, "fields">) => templateFields(t).filter((f) => f.signer === "sender" && FILLABLE.includes(f.type));
const isChecked = (v: string | undefined) => v === "1" || v === "true" || v === "on";

/** Validate + normalise the values a party entered for its own fillable fields. Throws on a missing required field. */
export function cleanFieldValues(fields: TemplateField[], party: FieldParty, raw: Record<string, unknown> | undefined, opts: { enforce?: boolean } = {}) {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.signer !== party || !FILLABLE.includes(f.type)) continue;
    const v = raw?.[f.id];
    if (f.type === "checkbox") {
      const on = isChecked(typeof v === "string" ? v : v === true ? "1" : "");
      if (on) out[f.id] = "1";
      else if (opts.enforce !== false && f.required !== false) throw new Error(`יש לסמן את השדה: ${f.label || "תיבת סימון"} · Required checkbox: ${f.label || f.id}`);
    } else {
      const t = String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, MAX_FIELD_VALUE);
      if (t) out[f.id] = t;
      else if (opts.enforce !== false && f.required !== false) throw new Error(`יש למלא את השדה: ${f.label || "טקסט"} · Required field: ${f.label || f.id}`);
    }
  }
  return out;
}
export const templateSigners = (t: Pick<ContractTemplate, "signers">) =>
  j<TemplateSigner[]>(t.signers, []).filter((s) => ["supplier", "company", "third"].includes(s.role)).sort((a, b) => a.order - b.order);

const A4: [number, number] = [595.28, 841.89];
const GRAY: [number, number, number] = [0.42, 0.47, 0.53];
const INK: [number, number, number] = [0.1, 0.12, 0.15];

const dmy = (d: Date | null | undefined) => (d ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}` : "—");
const dmyhm = (d: Date | null | undefined) => (d ? `${dmy(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "—");
const addMonthsDate = (d: Date, n: number) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };

// ───────────────────────── signer resolution ─────────────────────────
/** Whether a user holds the "sign" action (role config + personal overrides). */
export async function userCanSign(u: User) {
  if (u.status !== "active") return false;
  const rc = await db.roleConfig.findUnique({ where: { organizationId_role: { organizationId: u.organizationId, role: u.role } } });
  const base = restrictActions({ ...(ROLE_DEFAULTS[u.role as Role]?.actions ?? {}), ...j<Record<string, boolean>>(rc?.actions, {}), ...j<Record<string, boolean>>(u.permOverrides, {}) }, j<Record<string, string>>(u.screenOverrides, {}), u.role);
  return !!base.sign;
}

async function pickUser(orgId: string, roles: string[], prefer: (string | null | undefined)[]) {
  for (const id of prefer) {
    if (!id) continue;
    const u = await db.user.findFirst({ where: { id, organizationId: orgId, status: "active", role: { in: roles } } });
    if (u && (await userCanSign(u))) return u;
  }
  for (const role of roles) {
    const us = await db.user.findMany({ where: { organizationId: orgId, role, status: "active" }, orderBy: { createdAt: "asc" } });
    for (const u of us) if (await userCanSign(u)) return u;
  }
  return null;
}

async function resolveSigner(role: SignerRole, sup: Supplier, orgId: string, createdById?: string | null) {
  if (role === "supplier") {
    const contacts = await db.supplierContact.findMany({ where: { supplierId: sup.id } });
    const primary = contacts.find((c) => c.isPrimary && c.email) ?? contacts.find((c) => c.email);
    const email = sup.email || primary?.email || null;
    const name = sup.contactName || primary?.name || sup.name;
    return { name, email, userId: null as string | null };
  }
  const u = role === "company"
    ? await pickUser(orgId, ["vendor", "admin"], [createdById, sup.ownerId])
    : await pickUser(orgId, ["legal", "admin"], []);
  if (!u) throw new Error(role === "company" ? "אין משתמש עם הרשאת חתימה (מנהל ספקים / מנהל מערכת) · No user with sign permission" : "אין יועץ משפטי פעיל במערכת · No active legal user");
  return { name: u.name, email: u.email, userId: u.id };
}

// ───────────────────────── PDF rendering ─────────────────────────
type RenderData = { org: string; supplier: string; legalId: string; terms: string; from: string; to: string; value: string; number: string };

function fill(body: string, d: RenderData) {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (k in d ? (d as Record<string, string>)[k] || "—" : m));
}

function renderData(c: Pick<Contract, "number" | "validFrom" | "validTo" | "value">, sup: Pick<Supplier, "name" | "legalId" | "paymentTerms">, org: Pick<Organization, "name">): RenderData {
  return { org: org.name, supplier: sup.name, legalId: sup.legalId || "—", terms: String(sup.paymentTerms ?? 30), from: dmy(c.validFrom), to: dmy(c.validTo), value: c.value || "—", number: c.number };
}

function fieldLabel(f: TemplateField) {
  return f.label || `${FIELD_TYPES[f.type]?.[0] ?? f.type} · ${f.signer === "sender" ? "השולח" : SIGNER_ROLES[f.signer]?.[0] ?? f.signer}`;
}

/** Render the template body into an A4 PDF. Body text flows around the signature-field area of each page. */
export async function renderBodyPdf(tpl: Pick<ContractTemplate, "body" | "fields" | "name">, d: RenderData, opts: { placeholders?: boolean } = {}) {
  const { doc, regular, bold } = await newPdf();
  const [PW, PH] = A4;
  const M = 56, W = PW - M * 2;
  const fields = templateFields(tpl);
  const reservedTop = (p: number) => {
    const fs = fields.filter((f) => f.page === p);
    return fs.length ? Math.max(...fs.map((f) => f.y + f.h)) + 46 : M + 24;
  };
  const text = fill(tpl.body || tpl.name, d).replace(/\r/g, "");
  const [titleLine, ...rest] = text.split("\n");
  const rtlDoc = /[֐-׿]/.test(text);

  const pages: PDFPage[] = [];
  const addPage = () => {
    const p = doc.addPage(A4);
    pages.push(p);
    // header band
    drawLine(p, d.org, { x: M, y: PH - 34, width: W, font: bold, size: 9, rtl: rtlDoc, color: GRAY });
    drawLine(p, d.number, { x: M, y: PH - 34, width: W, font: regular, size: 9, rtl: !rtlDoc, color: GRAY });
    p.drawLine({ start: { x: M, y: PH - 42 }, end: { x: PW - M, y: PH - 42 }, thickness: 0.5, color: rgb(0.82, 0.85, 0.88) });
    return p;
  };
  let page = addPage();
  let y = PH - 84;
  drawLine(page, titleLine || tpl.name, { x: M, y, width: W, font: bold, size: 18, rtl: rtlDoc });
  y -= 30;
  const write = (ln: string, font: PDFFont, size: number, lh: number) => {
    while (y - lh < reservedTop(pages.length - 1)) { page = addPage(); y = PH - 70; }
    drawLine(page, ln, { x: M, y, width: W, font, size, rtl: rtlDoc });
    y -= lh;
  };
  for (const para of rest) {
    if (!para.trim()) { y -= 7; continue; }
    for (const ln of wrap(para, regular, 11, W)) write(ln, regular, 11, 17.5);
  }
  // make sure every page referenced by a field exists
  const maxPage = fields.reduce((m, f) => Math.max(m, f.page), 0);
  while (pages.length <= maxPage) addPage();

  // signature area: heading + labelled dashed boxes
  pages.forEach((p, i) => {
    const fs = fields.filter((f) => f.page === i);
    if (!fs.length) return;
    const top = Math.max(...fs.map((f) => f.y + f.h));
    drawLine(p, "חתימות הצדדים · Signatures", { x: M, y: top + 22, width: W, font: bold, size: 10.5, rtl: rtlDoc });
    if (opts.placeholders !== false) for (const f of fs) placeholderBox(p, f, regular);
  });
  pages.forEach((p, i) => {
    drawLine(p, `${i + 1} / ${pages.length}`, { x: M, y: 28, width: W, font: regular, size: 8, rtl: false, color: GRAY });
  });
  return Buffer.from(await doc.save());
}

function placeholderBox(p: PDFPage, f: TemplateField, font: PDFFont) {
  p.drawRectangle({ x: f.x, y: f.y, width: f.w, height: f.h, borderColor: rgb(0.62, 0.68, 0.75), borderWidth: 0.6, borderDashArray: [2.5, 2], color: rgb(0.965, 0.973, 0.98) });
  const lbl = visual(fieldLabel(f));
  const size = Math.min(6.5, Math.max(4.5, f.h * 0.3));
  const w = font.widthOfTextAtSize(lbl, size);
  p.drawText(lbl, { x: f.x + Math.max(2, f.w - w - 3), y: f.y + f.h - size - 2, size, font, color: rgb(...GRAY) });
}

async function storePdf(orgId: string, buf: Buffer, name: string, contract: Pick<Contract, "id" | "supplierId">, by: string) {
  const saved = await saveBuffer(buf, name, "application/pdf", "contracts");
  const code = await nextNumber(orgId, "DOC");
  const docRow = await db.document.create({ data: { organizationId: orgId, code, supplierId: contract.supplierId, contractId: contract.id, type: "contract", name, filePath: saved.path, mime: "application/pdf", size: saved.size, sha256: saved.sha256, status: "valid", uploadedBy: by } });
  return { saved, doc: docRow };
}

/** Generate (or copy) the source PDF for a contract and store it. */
async function generateSourcePdf(contractId: string) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { supplier: { include: { organization: true } } } });
  const tpl = c.templateId ? await db.contractTemplate.findFirst({ where: { id: c.templateId, organizationId: c.organizationId } }) : null;
  const fields = contractFields(c, tpl);
  let buf: Buffer;
  if (tpl?.basePdfPath) buf = await readStored(tpl.basePdfPath);
  else buf = await renderBodyPdf(tpl ? { ...tpl, fields: JSON.stringify(fields) } : { body: c.title, fields: "[]", name: c.title }, renderData(c, c.supplier, c.supplier.organization));
  // fields the sender filled in become part of the document every party reviews and signs (and of its hash)
  const senderFields = fields.filter((f) => f.signer === "sender");
  if (senderFields.length) {
    const { doc, regular, bold } = await loadPdf(buf);
    const pages = doc.getPages();
    const values = j<Record<string, string>>(c.fieldValues, {});
    for (const f of senderFields) {
      const page = pages[Math.min(Math.max(0, f.page), pages.length - 1)];
      if (!page) continue;
      const value = f.type === "date" ? dmy(c.createdAt) : f.type === "text" ? (f.text || f.label || "") : values[f.id] ?? "";
      drawFieldValue(page, f, value, { regular, bold }, !tpl?.basePdfPath);
    }
    buf = Buffer.from(await doc.save());
  }
  const { saved } = await storePdf(c.organizationId, buf, `${c.number}.pdf`, c, "system");
  await db.contract.update({ where: { id: c.id }, data: { sourcePdfPath: saved.path } });
  return saved.path;
}

/** Absolute storage path (relative to UPLOAD_DIR) of the contract's current PDF, generating it if missing. */
export async function ensureContractPdf(contractId: string): Promise<string> {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
  if (c.finalPdfPath) return c.finalPdfPath;
  if (c.sourcePdfPath) return c.sourcePdfPath;
  return generateSourcePdf(contractId);
}

/** Document rows (source / final) of a contract, for /api/files links. */
export async function contractDocs(contractId: string) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
  const docs = await db.document.findMany({ where: { contractId, organizationId: c.organizationId, type: "contract" }, orderBy: { createdAt: "desc" } });
  return { source: docs.find((d) => d.filePath === c.sourcePdfPath) ?? null, final: docs.find((d) => d.filePath === c.finalPdfPath) ?? null };
}

// ───────────────────────── sending ─────────────────────────
const statusFor = (role: string) => (role === "supplier" ? "pending_supplier" : "pending_company");

/** First signature (by order) that is still pending — the only one allowed to sign now. */
export function currentSigner(sigs: Signature[]) {
  return [...sigs].sort((a, b) => a.order - b.order).find((s) => s.status !== "signed") ?? null;
}

/** Email (and for internal users also notify in-app) the given signer with their personal /sign link. */
export async function emailSigner(sigId: string, opts: { reminder?: boolean } = {}) {
  const s = await db.signature.findUniqueOrThrow({ where: { id: sigId }, include: { contract: { include: { supplier: { include: { organization: true } } } } } });
  const c = s.contract, org = c.supplier.organization;
  const link = appUrl("/sign/" + s.token);
  const subj = `${opts.reminder ? "תזכורת: " : ""}חוזה לחתימה · ${c.title} · ${c.number}`;
  let emailStatus = "none", emailError: string | null = null;
  if (s.email) {
    const row = await sendMail(org.id, s.email, subj,
      `<p>שלום ${esc(s.name)},</p><p>${esc(org.name)} שלחה אליך את המסמך <b>${esc(c.title)}</b> (${c.number}) לחתימה דיגיטלית.</p><p>לפני החתימה נאמת את זהותך בקוד חד־פעמי שיישלח לכתובת זו.</p>${btn(link, "צפייה וחתימה · Review & sign")}<p style="font-size:12px;color:#8a96a3">Hello ${esc(s.name)}, ${esc(org.nameEn || org.name)} sent you “${esc(c.title)}” (${c.number}) to sign. You will verify your identity with a one-time code.</p>`,
      "contract");
    const sent = await db.emailOutbox.findUnique({ where: { id: row.id }, select: { status: true, error: true } });
    emailStatus = sent?.status === "queued" ? "sent" : sent?.status ?? "sent";
    emailError = sent?.error ?? null;
  }
  const now = new Date();
  await db.signature.update({ where: { id: s.id }, data: opts.reminder
    ? { remindedAt: now, reminders: { increment: 1 }, emailStatus, emailError }
    : { sentAt: now, emailStatus, emailError } });
  if (s.userId) {
    await notify([s.userId], { kind: "contract", title: `${opts.reminder ? "תזכורת · " : ""}ממתין לחתימתך · ${c.number}`, titleEn: `${opts.reminder ? "Reminder · " : ""}Awaiting your signature · ${c.number}`, body: `${c.title} · ${c.supplier.name}`, link: `/contracts/${c.id}` });
  }
}

/** Mark the contract as sent and email the current signer. */
export async function sendContract(contractId: string) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { signatures: true } });
  const cur = currentSigner(c.signatures);
  if (!cur) throw new Error("אין חותם ממתין · No pending signer");
  await ensureContractPdf(contractId);
  await db.contract.update({ where: { id: contractId }, data: { sentAt: new Date(), status: statusFor(cur.signerRole) } });
  await emailSigner(cur.id);
  return cur;
}

/** Create a Contract (status pending_supplier) from a template for a supplier, generate its PDF, create Signature rows
 *  per template signer order, and (optionally) email the first signer a /sign/[token] link. Returns the contract id. */
export async function createContractFromTemplate(o: { orgId: string; supplierId: string; templateId: string; createdById?: string | null; title?: string; value?: string; send?: boolean; prefill?: Record<string, unknown> }): Promise<{ contractId: string; firstSignatureToken: string | null }> {
  const sup = await db.supplier.findFirst({ where: { id: o.supplierId, organizationId: o.orgId } });
  if (!sup) throw new Error("ספק לא נמצא · Supplier not found");
  const tpl = await db.contractTemplate.findFirst({ where: { id: o.templateId, organizationId: o.orgId } });
  if (!tpl) throw new Error("תבנית לא נמצאה · Template not found");
  let signers = templateSigners(tpl);
  if (!signers.length) signers = [{ role: "supplier", order: 1 }, { role: "company", order: 2 }];
  const resolved = [];
  for (const s of signers) resolved.push({ ...s, ...(await resolveSigner(s.role, sup, o.orgId, o.createdById)) });
  if (resolved[0].role === "supplier" && !resolved[0].email) throw new Error("לספק אין כתובת אימייל — לא ניתן לשלוח לחתימה · Supplier has no email");
  const fields = templateFields(tpl);
  // required pre-fill fields are enforced when the caller collected them (contracts screen); automatic flows (onboarding) leave them blank
  const senderValues = cleanFieldValues(fields, "sender", o.prefill, { enforce: o.prefill !== undefined });

  // numbers are per-org sequential; skip any number already taken (e.g. imported / seeded contracts)
  let number = await nextNumber(o.orgId, "CON");
  for (let i = 0; i < 500 && (await db.contract.count({ where: { organizationId: o.orgId, number } })); i++) number = await nextNumber(o.orgId, "CON");
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const contract = await db.contract.create({
    data: {
      organizationId: o.orgId, number, supplierId: sup.id, templateId: tpl.id, title: o.title?.trim() || tpl.name,
      status: statusFor(resolved[0].role), validFrom: from, validTo: addMonthsDate(from, tpl.validityMonths || 12), value: o.value?.trim() || null, createdById: o.createdById ?? null,
      fields: JSON.stringify(fields), fieldValues: JSON.stringify(senderValues),
    },
  });
  const sigs = [];
  for (let i = 0; i < resolved.length; i++) {
    const r = resolved[i];
    sigs.push(await db.signature.create({ data: { contractId: contract.id, signerRole: r.role, order: i + 1, name: r.name, email: r.email, userId: r.userId, token: mkToken(24) } }));
  }
  await generateSourcePdf(contract.id);
  const actor = o.createdById ? await db.user.findUnique({ where: { id: o.createdById } }) : null;
  await audit(null, { orgId: o.orgId, actorId: actor?.id ?? null, actorName: actor?.name ?? "system", action: "contract.created", entityType: "Contract", entityId: contract.id, entityLabel: `${number} · ${sup.name}`, after: { template: tpl.code, signers: resolved.map((r) => `${r.role}:${r.name}`) } });
  if (o.send !== false) {
    await sendContract(contract.id);
    await audit(null, { orgId: o.orgId, actorId: actor?.id ?? null, actorName: actor?.name ?? "system", action: "contract.sent", entityType: "Contract", entityId: contract.id, entityLabel: `${number} · ${sup.name}`, after: { to: sigs[0].email } });
  }
  return { contractId: contract.id, firstSignatureToken: sigs[0]?.token ?? null };
}

// ───────────────────────── signing ─────────────────────────
export async function signatureByToken(tok: string) {
  if (!tok || tok.length < 10) return null;
  return db.signature.findUnique({ where: { token: tok }, include: { contract: { include: { signatures: true, supplier: { include: { organization: true } } } } } });
}

/** Record the first time a signer opened the document (after identity verification). */
export async function markViewed(sig: Pick<Signature, "id" | "viewedAt" | "name" | "signerRole" | "userId"> & { contract: Pick<Contract, "id" | "organizationId" | "number"> }, ip?: string) {
  if (sig.viewedAt) return;
  const upd = await db.signature.updateMany({ where: { id: sig.id, viewedAt: null }, data: { viewedAt: new Date() } });
  if (upd.count) await audit(null, { orgId: sig.contract.organizationId, actorId: sig.userId, actorName: sig.name, source: sig.userId ? "UI" : "portal", action: "contract.viewed", entityType: "Contract", entityId: sig.contract.id, entityLabel: sig.contract.number, after: { signer: sig.name, role: sig.signerRole, ip } });
}

/** The fields a signer fills on screen (their own), with the values that are derived automatically. */
export function signerFields(c: Contract & { supplier: Supplier & { organization: Organization } }, tpl: Pick<ContractTemplate, "fields"> | null, role: string) {
  return contractFields(c, tpl).filter((f) => f.signer === role).map((f) => ({
    id: f.id, type: f.type, page: f.page, x: f.x, y: f.y, w: f.w, h: f.h, required: f.required !== false, label: f.label || FIELD_TYPES[f.type]?.[0] || f.type,
    auto: f.type === "legalId" ? (role === "supplier" ? c.supplier.legalId || "—" : c.supplier.organization.legalId || "—") : f.type === "text" ? (f.text || f.label || "") : "",
  }));
}
export type SignerField = ReturnType<typeof signerFields>[number];

/** Why a signature cannot be signed right now (null = it can). */
export function signBlocker(s: Signature & { contract: Contract & { signatures: Signature[] } }) {
  const c = s.contract;
  if (s.status === "signed") return "signed" as const;
  if (s.status === "declined" || c.status === "declined") return "declined" as const;
  if (!["pending_supplier", "pending_company"].includes(c.status)) return "closed" as const;
  const cur = currentSigner(c.signatures);
  if (!cur || cur.id !== s.id) return "not_your_turn" as const;
  return null;
}

const PNG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/** Apply a signature (by signature token). Advances contract status, emails the next signer, and when all signed
 *  stamps the final PDF (signatures + audit page + sha256) and activates the contract. */
export async function applySignature(tok: string, s: SignInput): Promise<{ contractId: string; completed: boolean }> {
  const sig = await signatureByToken(tok);
  if (!sig) throw new Error("קישור חתימה לא תקין · Invalid signing link");
  const block = signBlocker(sig);
  if (block === "signed") throw new Error("החתימה כבר בוצעה · Already signed");
  if (block === "declined") throw new Error("החוזה נדחה · The contract was declined");
  if (block === "closed") throw new Error("החוזה אינו פתוח לחתימה · Contract is not open for signing");
  if (block === "not_your_turn") throw new Error("עדיין לא תורך לחתום — ממתין לחותם קודם · Not your turn yet");
  const typedName = (s.typedName || "").trim().slice(0, 120);
  if (!typedName) throw new Error("נדרש שם מלא · Full name is required");
  const imageData = (s.imageData || "").trim();
  if (!PNG_RE.test(imageData) || imageData.length < 200) throw new Error("נדרשת חתימה · A drawn signature is required");
  if (imageData.length > 1_500_000) throw new Error("קובץ החתימה גדול מדי · Signature image too large");

  const c = sig.contract;
  const tpl = c.templateId ? await db.contractTemplate.findFirst({ where: { id: c.templateId, organizationId: c.organizationId } }) : null;
  const values = cleanFieldValues(contractFields(c, tpl), sig.signerRole as SignerRole, s.values, { enforce: !s.skipFieldCheck });
  const srcPath = c.sourcePdfPath ?? (await generateSourcePdf(c.id));
  const docHash = sha256(await readStored(srcPath));
  const now = new Date();
  // Optimistic guard against double submission: only a pending row is updated.
  const upd = await db.signature.updateMany({
    where: { id: sig.id, status: "pending" },
    data: { status: "signed", signedAt: now, imageData, typedName, ip: (s.ip || "").slice(0, 64), userAgent: (s.userAgent || "").slice(0, 300), otpVerified: !!s.otpVerified, docHash, fieldValues: JSON.stringify(values), viewedAt: sig.viewedAt ?? now },
  });
  if (upd.count !== 1) throw new Error("החתימה כבר בוצעה · Already signed");
  await audit(null, {
    orgId: c.organizationId, actorId: sig.userId, actorName: typedName, source: sig.userId && !s.otpVerified ? "UI" : "portal",
    action: "contract.signed", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`,
    after: { signer: sig.name, role: sig.signerRole, ip: s.ip, otp: !!s.otpVerified, docHash, fields: Object.keys(values).length },
  });

  const sigs = await db.signature.findMany({ where: { contractId: c.id } });
  const next = currentSigner(sigs);
  if (next) {
    await db.contract.update({ where: { id: c.id }, data: { status: statusFor(next.signerRole) } });
    await emailSigner(next.id);
    const internal = [c.createdById, c.supplier.ownerId];
    await notify(internal.filter((x) => x !== next.userId), { kind: "contract", title: `${sig.name} חתם/ה · ${c.number}`, titleEn: `${sig.name} signed · ${c.number}`, body: `${c.title} · ${c.supplier.name}`, link: `/contracts/${c.id}` });
    return { contractId: c.id, completed: false };
  }
  await finalizeContract(c.id);
  return { contractId: c.id, completed: true };
}

/** Decline a signature request (signer refuses). */
export async function declineSignature(tok: string, reason: string, meta: { ip?: string; userAgent?: string; byName?: string; byUserId?: string | null } = {}) {
  const sig = await signatureByToken(tok);
  if (!sig) throw new Error("קישור חתימה לא תקין · Invalid signing link");
  const block = signBlocker(sig);
  if (block && block !== "not_your_turn") throw new Error("לא ניתן לדחות במצב הנוכחי · Cannot decline in the current state");
  const r = reason.trim().slice(0, 1000);
  if (r.length < 3) throw new Error("נדרש נימוק · A reason is required");
  const c = sig.contract;
  await db.signature.update({ where: { id: sig.id }, data: { status: "declined", declineReason: r, ip: meta.ip?.slice(0, 64), userAgent: meta.userAgent?.slice(0, 300) } });
  await db.contract.update({ where: { id: c.id }, data: { status: "declined" } });
  await audit(null, { orgId: c.organizationId, actorId: meta.byUserId ?? sig.userId, actorName: meta.byName ?? sig.name, source: meta.byUserId ? "UI" : "portal", action: "contract.declined", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`, after: { signer: sig.name, reason: r } });
  const internal = [c.createdById, c.supplier.ownerId, ...c.signatures.map((x) => x.userId)];
  await notify(internal, { kind: "contract", title: `החוזה נדחה לחתימה · ${c.number}`, titleEn: `Contract signature declined · ${c.number}`, body: `${sig.name}: ${r}`, link: `/contracts/${c.id}` });
  return { contractId: c.id };
}

// ───────────────────────── final PDF ─────────────────────────
function fitText(text: string, font: PDFFont, maxW: number, maxSize: number) {
  let size = maxSize;
  while (size > 5 && font.widthOfTextAtSize(text, size) > maxW) size -= 0.5;
  return size;
}

type Fonts = { regular: PDFFont; bold: PDFFont };

/** Draw one field's content into its rectangle (text fitted to the box, RTL aware; a tick for checkboxes). */
function drawFieldValue(page: PDFPage, f: TemplateField, value: string, { regular }: Fonts, generated: boolean) {
  if (generated) {
    // replace our dashed placeholder by a clean line
    page.drawRectangle({ x: f.x - 1.2, y: f.y - 1.2, width: f.w + 2.4, height: f.h + 2.4, color: rgb(1, 1, 1) });
    if (f.type !== "checkbox") page.drawLine({ start: { x: f.x, y: f.y }, end: { x: f.x + f.w, y: f.y }, thickness: 0.6, color: rgb(0.55, 0.6, 0.66) });
  }
  if (f.type === "checkbox") {
    const sz = Math.max(6, Math.min(f.w, f.h) - 2), bx = f.x + (f.w - sz) / 2, by = f.y + (f.h - sz) / 2;
    if (generated) page.drawRectangle({ x: bx, y: by, width: sz, height: sz, borderColor: rgb(0.45, 0.5, 0.56), borderWidth: 0.7 });
    if (isChecked(value)) {
      const t = Math.max(1, sz * 0.13);
      page.drawLine({ start: { x: bx + sz * 0.2, y: by + sz * 0.52 }, end: { x: bx + sz * 0.42, y: by + sz * 0.26 }, thickness: t, color: rgb(...INK) });
      page.drawLine({ start: { x: bx + sz * 0.42, y: by + sz * 0.26 }, end: { x: bx + sz * 0.82, y: by + sz * 0.78 }, thickness: t, color: rgb(...INK) });
    }
    return;
  }
  if (!value) return;
  const t = visual(value);
  const size = fitText(t, regular, f.w - 6, Math.min(12, f.h * 0.62));
  const rtl = /[\u0590-\u05FF]/.test(value);
  const w = regular.widthOfTextAtSize(t, size);
  page.drawText(t, { x: rtl ? f.x + f.w - w - 3 : f.x + 3, y: f.y + (f.h - size) / 2 + 1, size, font: regular, color: rgb(...INK) });
}

type FullContract = Contract & { signatures: Signature[]; supplier: Supplier & { organization: Organization } };

/** Stamp the fields of every signer who already signed (signature image, name, date, typed values) onto the pages. */
async function stampSigned(doc: Awaited<ReturnType<typeof loadPdf>>["doc"], fonts: Fonts, c: FullContract, tpl: ContractTemplate | null) {
  const { regular, bold } = fonts;
  const pages = doc.getPages();
  const fields = contractFields(c, tpl);
  const generated = !tpl?.basePdfPath;
  const sigs = [...c.signatures].sort((a, b) => a.order - b.order);
  const byRole = (r: string) => sigs.find((s) => s.signerRole === r && s.status === "signed");
  const org = c.supplier.organization;
  const images = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>();
  for (const s of sigs) if (s.status === "signed" && s.imageData && PNG_RE.test(s.imageData)) {
    try { images.set(s.id, await doc.embedPng(Buffer.from(s.imageData.split(",")[1], "base64"))); } catch { /* skip broken image */ }
  }

  const captions: { page: (typeof pages)[number]; text: string; x: number; y: number }[] = [];
  for (const f of fields) {
    if (f.signer === "sender") continue; // already part of the source document
    const s = byRole(f.signer);
    const page = pages[Math.min(Math.max(0, f.page), pages.length - 1)];
    if (!page || !s) continue;
    if (f.type === "signature") {
      if (generated) {
        page.drawRectangle({ x: f.x - 1.2, y: f.y - 1.2, width: f.w + 2.4, height: f.h + 2.4, color: rgb(1, 1, 1) });
        page.drawLine({ start: { x: f.x, y: f.y }, end: { x: f.x + f.w, y: f.y }, thickness: 0.6, color: rgb(0.55, 0.6, 0.66) });
      }
      const img = images.get(s.id);
      if (img) {
        const sc = Math.min((f.w - 4) / img.width, (f.h - 4) / img.height);
        const w = img.width * sc, h = img.height * sc;
        page.drawImage(img, { x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2, width: w, height: h });
      } else {
        const t = visual(s.typedName || s.name);
        const size = fitText(t, bold, f.w - 6, Math.min(16, f.h * 0.6));
        page.drawText(t, { x: f.x + 3, y: f.y + (f.h - size) / 2, size, font: bold, color: rgb(...INK) });
      }
      // drawn after all fields so a neighbouring field's cover cannot hide it
      captions.push({ page, text: `${dmyhm(s.signedAt)} · ${s.id.slice(-8)}`, x: f.x + 1, y: f.y - 7 });
      continue;
    }
    const vals = j<Record<string, string>>(s.fieldValues, {});
    const value = f.type === "name" ? (s.typedName || s.name)
      : f.type === "date" ? dmy(s.signedAt)
      : f.type === "legalId" ? (f.signer === "supplier" ? c.supplier.legalId || "—" : org.legalId || "—")
      : f.type === "input" || f.type === "checkbox" ? vals[f.id] ?? ""
      : (f.text || f.label || "");
    drawFieldValue(page, f, value, fonts, generated);
  }
  for (const k of captions) k.page.drawText(k.text, { x: k.x, y: k.y, size: 5.5, font: regular, color: rgb(...GRAY) });
  return { images, sigs, pages, org };
}

/** The document as it stands right now: source + the fields of everyone who signed so far (no audit page).
 *  This is what the next signer reviews; the hash every signer commits to is always the source document's. */
export async function progressPdf(contractId: string): Promise<Buffer> {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { signatures: true, supplier: { include: { organization: true } } } });
  if (c.finalPdfPath) return readStored(c.finalPdfPath);
  const src = await readStored(c.sourcePdfPath ?? (await generateSourcePdf(c.id)));
  if (!c.signatures.some((s) => s.status === "signed")) return src;
  const tpl = c.templateId ? await db.contractTemplate.findUnique({ where: { id: c.templateId } }) : null;
  const { doc, regular, bold } = await loadPdf(src);
  await stampSigned(doc, { regular, bold }, c, tpl);
  return Buffer.from(await doc.save());
}

async function stampFinal(c: FullContract, tpl: ContractTemplate | null) {
  const src = await readStored(c.sourcePdfPath!);
  const srcHash = sha256(src);
  const { doc, regular, bold } = await loadPdf(src);
  const { images, sigs, pages, org } = await stampSigned(doc, { regular, bold }, c, tpl);

  // ── audit trail page(s) ──
  const [PW, PH] = A4, M = 50, W = PW - M * 2;
  let page = doc.addPage(A4);
  let y = PH - 64;
  const line = (text: string, o: { font?: PDFFont; size?: number; color?: [number, number, number]; gap?: number; rtl?: boolean } = {}) => {
    const size = o.size ?? 9.5;
    for (const ln of wrap(text, o.font ?? regular, size, W)) {
      if (y < M + 20) { page = doc.addPage(A4); y = PH - 60; }
      drawLine(page, ln, { x: M, y, width: W, font: o.font ?? regular, size, color: o.color, rtl: o.rtl });
      y -= size + 5;
    }
    y -= o.gap ?? 0;
  };
  const kv = (k: string, v: string) => {
    if (y < M + 20) { page = doc.addPage(A4); y = PH - 60; }
    drawLine(page, k, { x: M, y, width: 150, font: bold, size: 8.5, color: GRAY, rtl: false });
    const vs = wrap(v, regular, 8.5, W - 160);
    vs.forEach((ln, i) => {
      if (i && y < M + 20) { page = doc.addPage(A4); y = PH - 60; }
      drawLine(page, ln, { x: M + 160, y, width: W - 160, font: regular, size: 8.5, rtl: false });
      y -= 12.5;
    });
  };
  line("Audit trail / תיעוד חתימות", { font: bold, size: 17, rtl: false, gap: 4 });
  line(`${c.number} · ${c.title}`, { font: bold, size: 11, rtl: false });
  line(`${org.name} ↔ ${c.supplier.name}`, { size: 10, rtl: false, gap: 6 });
  kv("Document / מסמך", `${c.number}.pdf · ${pages.length} pages`);
  kv("Source SHA-256", srcHash);
  kv("Validity / תוקף", `${dmy(c.validFrom)} — ${dmy(c.validTo)}`);
  kv("Sent / נשלח", dmyhm(c.sentAt ?? c.createdAt));
  kv("Completed / הושלם", dmyhm(new Date()));
  y -= 8;
  for (const s of sigs) {
    if (y < M + 170) { page = doc.addPage(A4); y = PH - 60; }
    page.drawLine({ start: { x: M, y: y + 6 }, end: { x: PW - M, y: y + 6 }, thickness: 0.5, color: rgb(0.82, 0.85, 0.88) });
    y -= 10;
    line(`${s.order}. ${s.typedName || s.name} — ${SIGNER_ROLES[s.signerRole as SignerRole]?.[1] ?? s.signerRole} / ${SIGNER_ROLES[s.signerRole as SignerRole]?.[0] ?? s.signerRole}`, { font: bold, size: 10.5, rtl: false, gap: 2 });
    const yTop = y;
    kv("Name / שם", s.typedName && s.typedName.trim() !== s.name.trim() ? `${s.typedName} (designated signer / החותם שהוגדר: ${s.name})` : s.name);
    kv("Email / אימייל", s.email || "—");
    kv("Signed at / נחתם", s.signedAt ? `${s.signedAt.toISOString()} (${dmyhm(s.signedAt)})` : "—");
    kv("IP", s.ip || "—");
    kv("User agent", s.userAgent || "—");
    kv("Verification / אימות", s.otpVerified ? `Email one-time code to ${s.email} / קוד חד־פעמי באימייל` : s.userId ? "Authenticated internal user session / משתמש מחובר למערכת" : "Personal onboarding link sent to the signer's email (no one-time code) / קישור הצטרפות אישי שנשלח באימייל");
    kv("Document hash / hash", s.docHash || "—");
    kv("Opened / נפתח", s.viewedAt ? dmyhm(s.viewedAt) : "—");
    const filled = Object.keys(j<Record<string, string>>(s.fieldValues, {})).length;
    if (filled) kv("Fields filled / שדות שמולאו", String(filled));
    const img = images.get(s.id);
    if (img) {
      const sc = Math.min(120 / img.width, 40 / img.height);
      page.drawImage(img, { x: PW - M - img.width * sc, y: yTop + 2, width: img.width * sc, height: img.height * sc });
    }
    y -= 8;
  }
  y -= 6;
  line("This page was generated by Payrail when the last party signed. The SHA-256 of this final PDF is stored with the contract record and in the audit log.", { size: 7.5, color: GRAY, rtl: false });
  line("עמוד זה הופק אוטומטית עם החתימה האחרונה. ה־hash של הקובץ הסופי נשמר ברשומת החוזה וביומן הביקורת.", { size: 7.5, color: GRAY });
  doc.setTitle(`${c.number} · ${c.title}`);
  doc.setProducer("Payrail e-signature");
  return Buffer.from(await doc.save());
}

async function finalizeContract(contractId: string) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { signatures: true, supplier: { include: { organization: true } } } });
  if (!c.sourcePdfPath) await generateSourcePdf(c.id);
  const fresh = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { signatures: true, supplier: { include: { organization: true } } } });
  const tpl = c.templateId ? await db.contractTemplate.findUnique({ where: { id: c.templateId } }) : null;
  const buf = await stampFinal(fresh, tpl);
  const { saved } = await storePdf(c.organizationId, buf, `${c.number}-signed.pdf`, c, "system");
  await db.contract.update({ where: { id: c.id }, data: { finalPdfPath: saved.path, sha256: saved.sha256, status: "active", validFrom: c.validFrom ?? new Date() } });
  await audit(null, { orgId: c.organizationId, actorName: "system", action: "contract.completed", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`, after: { sha256: saved.sha256 } });

  if (c.supplier.status === "signature") {
    await db.supplier.update({ where: { id: c.supplierId }, data: { status: "active", statusNote: null, since: c.supplier.since ?? new Date() } });
    await audit(null, { orgId: c.organizationId, actorName: "system", action: "supplier.status", entityType: "Supplier", entityId: c.supplierId, entityLabel: c.supplier.name, before: { status: "signature" }, after: { status: "active", reason: `contract ${c.number} signed` } });
    await emitWebhook(c.organizationId, "supplier.activated", { supplierId: c.supplierId, number: c.supplier.number, name: c.supplier.name });
  }
  const internal = [c.createdById, c.supplier.ownerId, ...c.signatures.map((s) => s.userId)];
  await notify(internal, { kind: "contract", title: `החוזה נחתם על ידי כל הצדדים · ${c.number}`, titleEn: `Contract signed by all parties · ${c.number}`, body: `${c.title} · ${c.supplier.name}`, link: `/contracts/${c.id}` });
  for (const s of c.signatures.filter((x) => !x.userId && x.email)) {
    await sendMail(c.organizationId, s.email!, `החוזה נחתם · ${c.title} · ${c.number}`,
      `<p>שלום ${esc(s.name)},</p><p>כל הצדדים חתמו על <b>${esc(c.title)}</b>. העותק החתום כולל דף תיעוד חתימות.</p>${btn(appUrl("/sign/" + s.token), "הורדת העותק החתום · Download signed copy")}<p style="font-size:12px;color:#8a96a3">SHA-256: ${saved.sha256}</p>`, "contract");
  }
  await emitWebhook(c.organizationId, "contract.signed", { contractId: c.id, number: c.number, supplierId: c.supplierId, title: c.title, sha256: saved.sha256, validFrom: c.validFrom, validTo: c.validTo });
}

// ───────────────────────── lifecycle helpers (used by the contracts screens) ─────────────────────────
/** Issue fresh signing tokens for all unsigned signers (old links stop working) and email the current signer. */
export async function resendContract(contractId: string) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { signatures: true } });
  if (c.status === "active" || c.status === "renew" || c.status === "expired") throw new Error("החוזה כבר נחתם · Contract already signed");
  for (const s of c.signatures.filter((x) => x.status !== "signed")) {
    await db.signature.update({ where: { id: s.id }, data: { token: mkToken(24), status: "pending", declineReason: null, viewedAt: null, reminders: 0, remindedAt: null } });
  }
  await sendContract(contractId);
}

/** Re-render the source PDF (e.g. after the validity dates were changed) — only before anyone signed. */
export async function regenerateSourcePdf(contractId: string) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: contractId }, include: { signatures: true } });
  if (c.signatures.some((s) => s.status === "signed")) throw new Error("לא ניתן לשנות מסמך שכבר נחתם · Cannot change a signed document");
  if (c.sourcePdfPath) await db.document.deleteMany({ where: { contractId: c.id, filePath: c.sourcePdfPath } });
  await db.contract.update({ where: { id: c.id }, data: { sourcePdfPath: null } });
  return generateSourcePdf(c.id);
}

/** Time-based status upkeep: active → renew (≤30 days left), active/renew → expired (past validTo). Idempotent. */
export async function refreshContractStatuses(orgId: string) {
  const now = new Date();
  const soon = new Date(Date.now() + 30 * 86400000);
  const expired = await db.contract.updateMany({ where: { organizationId: orgId, status: { in: ["active", "renew"] }, validTo: { lt: now } }, data: { status: "expired" } });
  const renew = await db.contract.updateMany({ where: { organizationId: orgId, status: "active", validTo: { gte: now, lte: soon } }, data: { status: "renew" } });
  return { expired: expired.count, renew: renew.count };
}

/** Template preview PDF (sample data) for the field editor. */
export async function templatePreviewPdf(tpl: ContractTemplate, org: Pick<Organization, "name">) {
  if (tpl.basePdfPath) return readStored(tpl.basePdfPath);
  const to = addMonthsDate(new Date(), tpl.validityMonths || 12);
  return renderBodyPdf({ ...tpl }, { org: org.name, supplier: "שם הספק בע״מ", legalId: "512345678", terms: "30", from: dmy(new Date()), to: dmy(to), value: "₪0", number: tpl.code }, { placeholders: false });
}
