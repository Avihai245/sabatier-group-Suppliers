"use server";
import { PDFDocument } from "pdf-lib";
import { requireAction } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { run, str, numv, bool, type ActionResult } from "@/lib/action";
import { saveUpload, fileFrom } from "@/lib/files";
import { nextNumber } from "@/lib/numbering";
import { FIELD_TYPES, SIGNER_ROLES, SENDER_TYPES, templatePreviewPdf, type TemplateField, type TemplateSigner, type FieldType, type SignerRole, type FieldParty } from "@/lib/contracts";
import { ONE_OFF_NOTE, isOneOff, bodyToCodes } from "../shared";

function parseSigners(raw: string): TemplateSigner[] {
  let arr: unknown;
  try { arr = JSON.parse(raw); } catch { arr = []; }
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: TemplateSigner[] = [];
  for (const x of arr as { role?: string; label?: string }[]) {
    if (!x?.role || !(x.role in SIGNER_ROLES) || seen.has(x.role)) continue;
    seen.add(x.role);
    out.push({ role: x.role as SignerRole, label: String(x.label ?? "").slice(0, 40) || SIGNER_ROLES[x.role as SignerRole][0], order: out.length + 1 });
  }
  return out;
}

async function pdfInfo(buf: Buffer) {
  const d = await PDFDocument.load(buf, { ignoreEncryption: true });
  return { pages: d.getPageCount(), sizes: d.getPages().map((p) => p.getSize()) };
}

/** Sensible starting positions: a block (name / signature / date) per signer at the bottom of the last page. */
function defaultFields(signers: TemplateSigner[], page: number, pageW: number): TemplateField[] {
  const fs: TemplateField[] = [];
  const colW = 190;
  signers.forEach((s, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = col === 0 ? pageW - 56 - colW : 56;
    const base = 60 + row * 125;
    const lbl = SIGNER_ROLES[s.role][0];
    fs.push({ id: `f${fs.length + 1}`, type: "name", signer: s.role, page, x, y: base + 82, w: colW, h: 22, required: true, label: `שם מלא · ${lbl}` });
    fs.push({ id: `f${fs.length + 1}`, type: "signature", signer: s.role, page, x, y: base + 28, w: colW, h: 48, required: true, label: `חתימת ${lbl}` });
    fs.push({ id: `f${fs.length + 1}`, type: "date", signer: s.role, page, x, y: base, w: 120, h: 20, required: true, label: `תאריך · ${lbl}` });
  });
  return fs;
}

async function readForm(fd: FormData, L: (h: string, e: string) => string) {
  const name = str(fd, "name");
  const months = numv(fd, "validityMonths");
  const signers = parseSigners(str(fd, "signers"));
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2) fieldErrors.name = L("נדרש שם לתבנית", "Template name is required");
  if (!Number.isFinite(months) || months < 1 || months > 120) fieldErrors.validityMonths = L("תוקף בין 1 ל־120 חודשים", "Validity between 1 and 120 months");
  if (!signers.length) fieldErrors.signers = L("נדרש לפחות חותם אחד", "At least one signer is required");
  const note = str(fd, "note");
  return { name, nameEn: str(fd, "nameEn") || null, note: note && note !== ONE_OFF_NOTE ? note : null, months: Math.round(months), signers, autoRenew: bool(fd, "autoRenew"), body: bodyToCodes(str(fd, "body")).replace(/\r\n?/g, "\n"), fieldErrors };
}

export async function createTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const f = await readForm(fd, L);
    const mode = str(fd, "mode") === "pdf" ? "pdf" : "body";
    const file = fileFrom(fd, "file");
    if (mode === "pdf" && !file) f.fieldErrors.file = L("יש לבחור קובץ PDF", "Choose a PDF file");
    if (mode === "pdf" && file && file.type !== "application/pdf") f.fieldErrors.file = L("רק קובץ PDF", "PDF only");
    if (mode === "body" && f.body.length < 20) f.fieldErrors.body = L("נוסח ההסכם קצר מדי", "Agreement text is too short");
    if (Object.keys(f.fieldErrors).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: f.fieldErrors };

    let basePdfPath: string | null = null, pageCount = 1, pageW = 595.28, docId: string | null = null;
    if (mode === "pdf" && file) {
      const buf = Buffer.from(await file.arrayBuffer());
      let info;
      try { info = await pdfInfo(buf); } catch { return { ok: false, error: L("הקובץ אינו PDF תקין", "The file is not a valid PDF"), fieldErrors: { file: L("PDF פגום", "Corrupt PDF") } }; }
      const saved = await saveUpload(file, "templates");
      basePdfPath = saved.path; pageCount = info.pages; pageW = info.sizes[info.pages - 1].width;
      const d = await db.document.create({ data: { organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "DOC"), type: "contract", name: `template · ${file.name}`, filePath: saved.path, mime: "application/pdf", size: saved.size, sha256: saved.sha256, uploadedBy: ctx.user.name } });
      docId = d.id;
    }
    const code = await nextNumber(ctx.org.id, "CTT");
    const fields = defaultFields(f.signers, pageCount - 1, pageW);
    const t = await db.contractTemplate.create({
      data: { organizationId: ctx.org.id, code, name: f.name, nameEn: f.nameEn, note: f.note, body: mode === "body" ? f.body : null, basePdfPath, pageCount, fields: JSON.stringify(fields), signers: JSON.stringify(f.signers), validityMonths: f.months, autoRenew: f.autoRenew },
    });
    if (mode === "body") {
      const { PDFDocument: P } = await import("pdf-lib");
      const pv = await P.load(await templatePreviewPdf(t, ctx.org));
      if (pv.getPageCount() !== pageCount) await db.contractTemplate.update({ where: { id: t.id }, data: { pageCount: pv.getPageCount() } });
    }
    await audit(ctx, { action: "template.created", entityType: "ContractTemplate", entityId: t.id, entityLabel: `${code} · ${f.name}`, after: { mode, signers: f.signers.map((s) => s.role), pages: pageCount, documentId: docId } });
    return { ok: true, message: L(`${code} נוצרה · מקמו את שדות החתימה`, `${code} created · position the signature fields`), redirect: `/contracts/templates/${t.id}?placed=1` };
  });
}

export async function updateTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const t = await db.contractTemplate.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!t) return { ok: false, error: L("תבנית לא נמצאה", "Template not found") };
    const f = await readForm(fd, L);
    if (!t.basePdfPath && f.body.length < 20) f.fieldErrors.body = L("נוסח ההסכם קצר מדי", "Agreement text is too short");
    if (Object.keys(f.fieldErrors).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: f.fieldErrors };
    const data: Record<string, unknown> = { name: f.name, nameEn: f.nameEn, note: isOneOff(t) ? t.note : f.note, validityMonths: f.months, autoRenew: f.autoRenew, signers: JSON.stringify(f.signers) };
    if (!t.basePdfPath) data.body = f.body;
    const file = fileFrom(fd, "file");
    if (t.basePdfPath && file) {
      if (file.type !== "application/pdf") return { ok: false, error: L("רק קובץ PDF", "PDF only") };
      const buf = Buffer.from(await file.arrayBuffer());
      let info;
      try { info = await pdfInfo(buf); } catch { return { ok: false, error: L("הקובץ אינו PDF תקין", "The file is not a valid PDF") }; }
      const saved = await saveUpload(file, "templates");
      await db.document.create({ data: { organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "DOC"), type: "contract", name: `template · ${file.name}`, filePath: saved.path, mime: "application/pdf", size: saved.size, sha256: saved.sha256, uploadedBy: ctx.user.name } });
      data.basePdfPath = saved.path; data.pageCount = info.pages;
    }
    // fields of signers that were removed are dropped
    const roles = new Set(f.signers.map((s) => s.role));
    const fields = (JSON.parse(t.fields || "[]") as TemplateField[]).filter((x) => (x.signer === "sender" || roles.has(x.signer as SignerRole)) && x.page < ((data.pageCount as number) ?? t.pageCount));
    data.fields = JSON.stringify(fields);
    const before = { name: t.name, note: t.note, validityMonths: t.validityMonths, signers: t.signers };
    const nt = await db.contractTemplate.update({ where: { id: t.id }, data });
    if (!nt.basePdfPath) {
      const pv = await PDFDocument.load(await templatePreviewPdf(nt, ctx.org));
      if (pv.getPageCount() !== nt.pageCount) await db.contractTemplate.update({ where: { id: t.id }, data: { pageCount: pv.getPageCount() } });
    }
    await audit(ctx, { action: "template.updated", entityType: "ContractTemplate", entityId: t.id, entityLabel: `${t.code} · ${f.name}`, before, after: { name: f.name, note: f.note, validityMonths: f.months, signers: data.signers, newPdf: !!data.basePdfPath } });
    return { ok: true, message: L("התבנית עודכנה", "Template updated") };
  });
}

export async function saveFields(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const t = await db.contractTemplate.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!t) return { ok: false, error: L("תבנית לא נמצאה", "Template not found") };
    let raw: unknown;
    try { raw = JSON.parse(str(fd, "fields")); } catch { return { ok: false, error: "bad fields" }; }
    if (!Array.isArray(raw) || raw.length > 80) return { ok: false, error: "bad fields" };
    const pageSizes = JSON.parse(str(fd, "pageSizes") || "[]") as { w: number; h: number }[];
    const roles = new Set((JSON.parse(t.signers || "[]") as TemplateSigner[]).map((s) => s.role));
    const parties = new Set<FieldParty>([...roles, "sender"]);
    const out: TemplateField[] = [];
    const missing: string[] = [];
    for (const [i, x] of (raw as Record<string, unknown>[]).entries()) {
      const type = String(x.type) as FieldType, signer = String(x.signer) as FieldParty;
      if (!(type in FIELD_TYPES) || !parties.has(signer)) continue;
      if (signer === "sender" && !SENDER_TYPES.includes(type)) continue;
      const page = Math.max(0, Math.min(t.pageCount - 1, Math.round(Number(x.page) || 0)));
      const ps = pageSizes[page] ?? { w: 595.28, h: 841.89 };
      const w = Math.max(10, Math.min(ps.w, Number(x.w) || 0)), h = Math.max(10, Math.min(ps.h, Number(x.h) || 0));
      const xx = Math.max(0, Math.min(ps.w - w, Number(x.x) || 0)), yy = Math.max(0, Math.min(ps.h - h, Number(x.y) || 0));
      out.push({ id: String(x.id || `f${i + 1}`).slice(0, 20), type, signer, page, x: +xx.toFixed(2), y: +yy.toFixed(2), w: +w.toFixed(2), h: +h.toFixed(2), required: x.required !== false, label: String(x.label ?? "").slice(0, 60) || undefined, text: type === "text" ? String(x.text ?? "").slice(0, 120) : undefined });
    }
    for (const r of roles) if (!out.some((f) => f.signer === r && f.type === "signature")) missing.push(L(SIGNER_ROLES[r][0], SIGNER_ROLES[r][1]));
    // "upload a PDF and send": after the fields are placed, continue straight to sending — every signer needs a signature field
    const sendTo = str(fd, "sendTo");
    if (sendTo && missing.length) return { ok: false, error: L(`לפני השליחה יש להוסיף שדה חתימה ל: ${missing.join(", ")}`, `Before sending, add a signature field for: ${missing.join(", ")}`) };
    const sendSupplier = sendTo ? await db.supplier.findFirst({ where: { id: sendTo, organizationId: ctx.org.id }, select: { id: true } }) : null;
    await db.contractTemplate.update({ where: { id: t.id }, data: { fields: JSON.stringify(out) } });
    await audit(ctx, { action: "template.fields", entityType: "ContractTemplate", entityId: t.id, entityLabel: `${t.code} · ${t.name}`, before: { count: JSON.parse(t.fields || "[]").length }, after: { count: out.length } });
    if (sendTo) return { ok: true, message: L(`${out.length} שדות נשמרו · נותר לאשר ולשלוח`, `${out.length} fields saved · review and send`), redirect: `/contracts?${new URLSearchParams({ tpl: t.id, ...(sendSupplier ? { new: sendSupplier.id } : {}), step: "3" })}` };
    return { ok: true, message: L(`התבנית נשמרה · ${out.length} שדות חתימה`, `Template saved · ${out.length} signature fields`) + (missing.length ? L(` · אין שדה חתימה ל: ${missing.join(", ")}`, ` · no signature field for: ${missing.join(", ")}`) : ""), data: { count: out.length }, ...(str(fd, "placed") ? { redirect: `/contracts/templates/${t.id}` } : {}) };
  });
}

/** "Upload a PDF and send" (New contract → Upload PDF): store the PDF as a template — a one-off hidden one unless
 *  "save as a template too" is ticked — with default signature blocks, then continue to place the fields. */
export async function startUploadContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const supplierId = str(fd, "supplierId"), title = str(fd, "title").slice(0, 140);
    const keep = bool(fd, "saveTemplate");
    const signers = parseSigners(str(fd, "signers"));
    const file = fileFrom(fd, "file");
    const fieldErrors: Record<string, string> = {};
    if (!supplierId) fieldErrors.supplierId = L("יש לבחור ספק", "Choose a supplier");
    if (!file) fieldErrors.file = L("יש לבחור קובץ PDF", "Choose a PDF file");
    else if (file.type !== "application/pdf") fieldErrors.file = L("רק קובץ PDF", "PDF only");
    if (title.length < 2) fieldErrors.title = L("נדרשת כותרת לחוזה", "A contract title is required");
    if (!signers.length) fieldErrors.signers = L("נדרש לפחות חותם אחד", "At least one signer is required");
    if (Object.keys(fieldErrors).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors };
    const sup = await db.supplier.findFirst({ where: { id: supplierId, organizationId: ctx.org.id }, include: { contacts: true } });
    if (!sup) return { ok: false, error: L("ספק לא נמצא", "Supplier not found"), fieldErrors: { supplierId: L("ספק לא נמצא", "Supplier not found") } };
    if (["archived", "blocked", "inactive"].includes(sup.status)) return { ok: false, error: L("לא ניתן לשלוח חוזה לספק לא פעיל או חסום", "Cannot send a contract to an inactive or blocked supplier") };
    if (signers.some((s) => s.role === "supplier") && !(sup.email || sup.contacts.some((c) => c.email))) return { ok: false, error: L("לספק אין כתובת אימייל — עדכנו את פרטי הספק לפני השליחה", "The supplier has no email address — update the supplier before sending"), fieldErrors: { supplierId: L("אין אימייל", "No email") } };
    const buf = Buffer.from(await file!.arrayBuffer());
    let info;
    try { info = await pdfInfo(buf); } catch { return { ok: false, error: L("הקובץ אינו PDF תקין", "The file is not a valid PDF"), fieldErrors: { file: L("PDF פגום", "Corrupt PDF") } }; }
    const saved = await saveUpload(file!, "templates");
    const d = await db.document.create({ data: { organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "DOC"), type: "contract", name: `template · ${file!.name}`, filePath: saved.path, mime: "application/pdf", size: saved.size, sha256: saved.sha256, uploadedBy: ctx.user.name } });
    const code = await nextNumber(ctx.org.id, "CTT");
    const name = title.slice(0, 80);
    const t = await db.contractTemplate.create({
      data: { organizationId: ctx.org.id, code, name, note: keep ? null : ONE_OFF_NOTE, body: null, basePdfPath: saved.path, pageCount: info.pages, fields: JSON.stringify(defaultFields(signers, info.pages - 1, info.sizes[info.pages - 1].width)), signers: JSON.stringify(signers), validityMonths: 12 },
    });
    await audit(ctx, { action: "template.created", entityType: "ContractTemplate", entityId: t.id, entityLabel: `${code} · ${name}`, after: { mode: "pdf", oneOff: !keep, signers: signers.map((s) => s.role), pages: info.pages, documentId: d.id, forSupplier: sup.number } });
    return { ok: true, message: L("הקובץ הועלה · מקמו את השדות על המסמך", "PDF uploaded · place the fields on the document"), redirect: `/contracts/templates/${t.id}?${new URLSearchParams({ send: sup.id, placed: "1" })}` };
  });
}

/** Turn a one-off template (from "upload a PDF and send") into a regular, listed template. */
export async function keepAsTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const t = await db.contractTemplate.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!t) return { ok: false, error: L("תבנית לא נמצאה", "Template not found") };
    if (!isOneOff(t)) return { ok: true, message: L("התבנית כבר שמורה ברשימה", "Already a saved template") };
    await db.contractTemplate.update({ where: { id: t.id }, data: { note: null } });
    await audit(ctx, { action: "template.updated", entityType: "ContractTemplate", entityId: t.id, entityLabel: `${t.code} · ${t.name}`, before: { oneOff: true }, after: { oneOff: false } });
    return { ok: true, message: L(`${t.code} נשמרה כתבנית לשימוש חוזר`, `${t.code} saved as a reusable template`) };
  });
}
