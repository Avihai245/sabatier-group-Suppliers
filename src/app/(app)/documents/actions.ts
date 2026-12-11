"use server";
import { requireAction } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { run, str, bool, numv, dateOrNull, type ActionResult } from "@/lib/action";
import { saveUpload, fileFrom } from "@/lib/files";
import { nextNumber } from "@/lib/numbering";
import { DOC_TYPES } from "@/lib/status";
import { getDocRules, saveDocRules, runDocumentScan, requestDocument, validityStatus, CERT_TYPES, type DocRules } from "@/lib/docscan";

async function supplierOf(orgId: string, id: string) {
  const s = await db.supplier.findFirst({ where: { id, organizationId: orgId } });
  if (!s) throw new Error("ספק לא נמצא · Supplier not found");
  return s;
}

export async function saveRules(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "documents");
    const { L } = await getI18n();
    const before = await getDocRules(ctx.org.id);
    const lead = numv(fd, "lead");
    const r: DocRules = { lead: ([14, 30, 60].includes(lead) ? lead : 30) as DocRules["lead"], notifySupplier: bool(fd, "notifySupplier"), notifyOwner: bool(fd, "notifyOwner"), activeOnly: bool(fd, "activeOnly") };
    await saveDocRules(ctx.org.id, ctx.user.id, r);
    await audit(ctx, { action: "documents.rules", entityType: "Organization", entityId: ctx.org.id, entityLabel: ctx.org.name, before, after: r });
    return { ok: true, message: L(`הכללים נשמרו · התראה ${r.lead} יום מראש`, `Rules saved · ${r.lead}-day lead`) };
  });
}

export async function runScan(_: ActionResult, _fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "documents");
    const { L } = await getI18n();
    const r = await runDocumentScan(ctx.org.id, { id: ctx.user.id, name: ctx.user.name });
    return { ok: true, message: L(
      `בדיקת תוקף הורצה · ${r.expiring} פגים בקרוב · ${r.expired} פגו · ${r.missing} חסרים · ${r.suppliersNotified} ספקים קיבלו התראה${r.skipped ? ` · ${r.skipped} לא נשלחו (לא פעילים / קיבלו התראה ב־24 השעות האחרונות)` : ""}`,
      `Validity check done · ${r.expiring} expiring · ${r.expired} expired · ${r.missing} missing · ${r.suppliersNotified} suppliers notified${r.skipped ? ` · ${r.skipped} skipped (inactive / notified in the last 24h)` : ""}`), data: r };
  });
}

export async function notifySupplier(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "documents");
    const { L, locale } = await getI18n();
    const s = await supplierOf(ctx.org.id, str(fd, "supplierId"));
    const type = str(fd, "type");
    if (!(type in DOC_TYPES)) return { ok: false, error: "bad type" };
    const missing = str(fd, "missing") === "1";
    const r = await requestDocument({ orgId: ctx.org.id, supplierId: s.id, type, createdById: ctx.user.id, reason: missing ? "request" : "expiry" });
    await audit(ctx, { action: "document.notice", entityType: "Supplier", entityId: s.id, entityLabel: s.name, after: { type, to: r.to, request: r.request.id } });
    return { ok: true, message: L(`התראה נשלחה ל־${r.to}`, `Notice sent to ${r.to}`) + ` · ${locale === "en" ? DOC_TYPES[type][1] : DOC_TYPES[type][0]}` };
  });
}

export async function requestDoc(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "documents");
    const { L } = await getI18n();
    const s = await supplierOf(ctx.org.id, str(fd, "supplierId"));
    const type = str(fd, "type");
    if (!(type in DOC_TYPES)) return { ok: false, error: L("יש לבחור סוג מסמך", "Choose a document type"), fieldErrors: { type: L("חובה", "Required") } };
    const m = str(fd, "month"), y = str(fd, "year");
    const period = m && y ? `${y}-${m.padStart(2, "0")}` : null;
    const r = await requestDocument({ orgId: ctx.org.id, supplierId: s.id, type, period, note: str(fd, "note") || null, createdById: ctx.user.id, reason: "request" });
    await audit(ctx, { action: "document.requested", entityType: "Supplier", entityId: s.id, entityLabel: s.name, after: { type, period, to: r.to } });
    return { ok: true, message: L(`הבקשה נשלחה ל־${r.to} עם קישור להעלאה`, `Request sent to ${r.to} with an upload link`) };
  });
}

export async function uploadReplacement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "documents");
    const { L } = await getI18n();
    const s = await supplierOf(ctx.org.id, str(fd, "supplierId"));
    const type = str(fd, "type");
    const fieldErrors: Record<string, string> = {};
    if (!(CERT_TYPES as readonly string[]).includes(type)) fieldErrors.type = L("סוג לא נתמך", "Unsupported type");
    const file = fileFrom(fd, "file");
    if (!file) fieldErrors.file = L("יש לבחור קובץ", "Choose a file");
    const validUntil = dateOrNull(fd, "validUntil");
    if (Object.keys(fieldErrors).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors };
    let saved;
    try { saved = await saveUpload(file!, "docs"); } catch (e) { return { ok: false, error: String((e as Error).message), fieldErrors: { file: String((e as Error).message) } }; }
    const prev = await db.document.findFirst({ where: { organizationId: ctx.org.id, supplierId: s.id, type }, orderBy: [{ version: "desc" }, { createdAt: "desc" }] });
    const rules = await getDocRules(ctx.org.id);
    const name = str(fd, "name") || prev?.name || DOC_TYPES[type][0];
    const required = str(fd, "requiredSet") ? bool(fd, "required") : prev?.required ?? true;
    const status = validityStatus({ validUntil, status: "valid" }, rules.lead);
    const d = await db.document.create({ data: { organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "DOC"), supplierId: s.id, type, name, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, validUntil, required, status, uploadedBy: ctx.user.name, version: (prev?.version ?? 0) + 1 } });
    await db.documentRequest.updateMany({ where: { organizationId: ctx.org.id, supplierId: s.id, type, status: "pending" }, data: { status: "fulfilled", documentId: d.id } });
    await audit(ctx, { action: "document.replaced", entityType: "Document", entityId: d.id, entityLabel: `${d.code} · ${s.name} · ${name}`, before: prev ? { version: prev.version, validUntil: prev.validUntil, status: prev.status } : null, after: { version: d.version, validUntil, status, sha256: saved.sha256 } });
    return { ok: true, message: L(`${d.code} נשמר · גרסה ${d.version}`, `${d.code} saved · version ${d.version}`) };
  });
}
