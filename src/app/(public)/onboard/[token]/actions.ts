"use server";
// Public onboarding wizard actions. No user session: every call is authorised by the invitation token, and only
// while the invitation is open (not expired / submitted / cancelled).
import { headers } from "next/headers";
import { db, j } from "@/lib/db";
import { audit } from "@/lib/audit";
import { nextNumber } from "@/lib/numbering";
import { notify, usersByRole } from "@/lib/notify";
import { sendMail, appUrl, btn, esc } from "@/lib/mail";
import { saveUpload, fileFrom, DOCS_ONLY } from "@/lib/files";
import { getI18n } from "@/i18n";
import { DOC_TYPES, SUPPLIER_TRANSITIONS } from "@/lib/status";
import { stepErrors, DATED_DOCS, SPECIAL_STEPS, type Answers } from "@/app/(app)/suppliers/_lib/form";
import { findDuplicates } from "@/app/(app)/suppliers/_lib/server";
import { finishSupplierContract, bankFromAnswers, type OnbSignature } from "@/app/(app)/suppliers/_lib/contract";
import { loadInvitation, invitationState, formContext, formFor } from "./load";

type R<T = unknown> = { ok: boolean; error?: string; fieldErrors?: Record<string, string>; data?: T };

async function openInv(token: string) {
  const x = await loadInvitation(String(token ?? ""));
  if (!x || !x.inv.supplier) return { err: "הקישור אינו תקין · Invalid link" } as const;
  const st = invitationState(x.inv);
  if (st !== "open") return { err: st === "expired" ? "תוקף הקישור פג · This link has expired" : st === "submitted" ? "השאלון כבר נשלח · Already submitted" : "ההזמנה בוטלה · Invitation cancelled" } as const;
  return { ...x, supplier: x.inv.supplier } as const;
}

function clean(a: unknown): Answers {
  const out: Answers = {};
  if (!a || typeof a !== "object") return out;
  let n = 0;
  for (const [k, v] of Object.entries(a as Record<string, unknown>)) {
    if (k.startsWith("_") || !/^[\w.-]{1,60}$/.test(k) || ++n > 200) continue;
    out[k] = String(v ?? "").slice(0, 2000);
  }
  return out;
}

/** Autosave (debounced from the client): answers + current step. */
export async function saveProgress(token: string, answers: Answers, step: number): Promise<R<{ savedAt: string }>> {
  try {
    const x = await openInv(token);
    if ("err" in x) return { ok: false, error: x.err };
    const prev = j<Record<string, unknown>>(x.inv.answers, {});
    const keep = Object.fromEntries(Object.entries(prev).filter(([k]) => k.startsWith("_")));
    const u = await db.invitation.update({ where: { id: x.inv.id }, data: { answers: JSON.stringify({ ...clean(answers), ...keep }), step: Math.max(0, Math.min(20, Math.floor(Number(step) || 0))), status: x.inv.status === "sent" ? "opened" : x.inv.status } });
    return { ok: true, data: { savedAt: u.updatedAt.toISOString() } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Live duplicate check for the legal id typed in the business step. */
export async function checkLegalId(token: string, legalId: string): Promise<R> {
  const { L } = await getI18n();
  const x = await openInv(token);
  if ("err" in x) return { ok: false, error: x.err };
  const d = await findDuplicates(x.inv.organizationId, { legalId }, x.supplier.id);
  if (d.some((h) => h.field === "legalId")) return { ok: false, fieldErrors: { legalId: L(`מספר זה כבר רשום אצל ${x.org.name} כספק. אין צורך בקליטה נוספת — פנו לאיש הקשר שלכם בחברה.`, `This number is already registered with ${x.org.nameEn || x.org.name}. No need to onboard again — contact your company representative.`) } };
  return { ok: true };
}

/** Foreign supplier by answer, else by the template the invitation was sent with. */
function isForeign(fc: { entity: string | null }, a: Answers) {
  return a.entityType ? a.entityType === "foreign" : fc.entity === "foreign";
}

async function sniff(f: File) {
  const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  const s = String.fromCharCode(...head);
  if (f.type === "application/pdf") return s.startsWith("%PDF");
  if (f.type === "image/png") return head[0] === 0x89 && s.slice(1, 4) === "PNG";
  if (f.type === "image/jpeg" || f.type === "image/jpg") return head[0] === 0xff && head[1] === 0xd8;
  if (f.type === "image/webp") return s.startsWith("RIFF");
  return false;
}

/** Upload one required document (with validity) → Document row on the supplier, status pending review. */
export async function uploadOnboardingDoc(fd: FormData): Promise<R<{ id: string; type: string; name: string; validUntil: string | null; version: number }>> {
  const { L } = await getI18n();
  try {
    const x = await openInv(String(fd.get("token") ?? ""));
    if ("err" in x) return { ok: false, error: x.err };
    const type = String(fd.get("type") ?? "");
    const fc = await formContext(x.inv);
    const form = formFor(fc, clean(j(x.inv.answers, {})));
    const allowed = new Set([...form.docs, ...fc.docs, ...(fc.foreign?.docs ?? []), ...(fc.domestic?.docs ?? [])]);
    // the withholding certificate is optional for Israeli suppliers (without it 30% is withheld)
    if (!isForeign(fc, clean(j(x.inv.answers, {})))) allowed.add("withholding");
    if (!DOC_TYPES[type] || !allowed.has(type)) return { ok: false, error: L("סוג מסמך לא צפוי", "Unexpected document type") };
    const f = fileFrom(fd, "file");
    if (!f) return { ok: false, error: L("יש לבחור קובץ", "Choose a file") };
    if (f.size > 10 * 1024 * 1024) return { ok: false, error: L("הקובץ גדול מ־10MB", "File is larger than 10MB") };
    if (!(await sniff(f))) return { ok: false, error: L("הקובץ פגום או אינו PDF / תמונה תקינים. נסו לשמור אותו מחדש או לצלם שוב.", "The file is corrupt or not a valid PDF / image. Try saving it again or retaking the photo.") };
    const vRaw = String(fd.get("validUntil") ?? "").trim();
    const validUntil = vRaw ? new Date(vRaw) : null;
    if (validUntil && isNaN(validUntil.getTime())) return { ok: false, error: L("תאריך תוקף לא תקין", "Invalid validity date") };
    if (DATED_DOCS.includes(type) && !validUntil) return { ok: false, error: L("יש להזין עד מתי האישור בתוקף", "Enter the certificate's validity date") };
    if (validUntil && validUntil < new Date(new Date().toDateString())) return { ok: false, error: L("תוקף האישור כבר פג. יש להעלות אישור בתוקף.", "This certificate has already expired. Please upload a valid one.") };
    const saved = await saveUpload(f, "docs", DOCS_ONLY);
    const existing = await db.document.findFirst({ where: { supplierId: x.supplier.id, type, status: "pending", uploadedBy: { startsWith: "onboarding:" } }, orderBy: { createdAt: "desc" } });
    const label = DOC_TYPES[type][0];
    let doc;
    if (existing) {
      doc = await db.document.update({ where: { id: existing.id }, data: { filePath: saved.path, name: saved.name, mime: saved.mime, size: saved.size, sha256: saved.sha256, validUntil, version: existing.version + 1 } });
    } else {
      doc = await db.document.create({ data: { organizationId: x.inv.organizationId, code: await nextNumber(x.inv.organizationId, "DOC"), supplierId: x.supplier.id, type, name: saved.name || label, filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, validUntil, required: type !== "other", status: "pending", uploadedBy: `onboarding:${x.inv.code}` } });
    }
    await audit(null, { orgId: x.inv.organizationId, actorName: x.inv.name || x.inv.email, action: "document.uploaded", entityType: "Document", entityId: doc.id, entityLabel: `${x.supplier.number} · ${doc.code}`, after: { type, validUntil, version: doc.version }, source: "portal" });
    return { ok: true, data: { id: doc.id, type, name: doc.name, validUntil: validUntil?.toISOString().slice(0, 10) ?? null, version: doc.version } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Store the drawn signature + typed name. The contract itself is created and signed at submission. */
export async function signAgreement(token: string, image: string, name: string): Promise<R<{ at: string }>> {
  const { L } = await getI18n();
  const x = await openInv(token);
  if ("err" in x) return { ok: false, error: x.err };
  if (!x.inv.contractTemplateId) return { ok: false, error: L("אין הסכם לחתימה", "No agreement to sign") };
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length < 800 || image.length > 400_000) return { ok: false, error: L("יש לחתום בתיבת החתימה", "Please sign in the signature box") };
  const nm = String(name ?? "").trim();
  if (nm.length < 2) return { ok: false, fieldErrors: { signName: L("יש להקליד שם מלא", "Type your full name") } };
  const h = await headers();
  const sig: OnbSignature = { image, name: nm.slice(0, 120), at: new Date().toISOString(), ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "127.0.0.1", ua: (h.get("user-agent") ?? "").slice(0, 250) };
  const prev = j<Record<string, unknown>>(x.inv.answers, {});
  await db.invitation.update({ where: { id: x.inv.id }, data: { answers: JSON.stringify({ ...prev, _sig: sig }), signedAt: new Date() } });
  await audit(null, { orgId: x.inv.organizationId, actorName: nm, action: "contract.signed", entityType: "Invitation", entityId: x.inv.id, entityLabel: `${x.supplier.number} · ${x.inv.code}`, after: { name: nm, ip: sig.ip, via: "onboarding" }, source: "portal" });
  return { ok: true, data: { at: sig.at } };
}

/** Final submission: validate everything again on the server, update the supplier, bank → pending, status review/missing. */
export async function submitOnboarding(token: string, answers: Answers): Promise<R<{ status: string }>> {
  const { L } = await getI18n();
  try {
    const x = await openInv(token);
    if ("err" in x) return { ok: false, error: x.err };
    const a = clean(answers);
    const fc = await formContext(x.inv);
    const form = formFor(fc, a);
    const fe: Record<string, string> = {};
    for (const st of form.steps.filter((s) => !SPECIAL_STEPS.includes(s.key))) Object.assign(fe, stepErrors(st, a, L));
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש שדות חסרים או לא תקינים", "Some fields are missing or invalid") };
    const dups = await findDuplicates(x.inv.organizationId, { legalId: a.legalId, accountNumber: a.accountNumber, branch: a.branch, iban: a.iban }, x.supplier.id);
    if (dups.some((d) => d.field === "legalId")) return { ok: false, fieldErrors: { legalId: L(`מספר זה כבר רשום אצל ${x.org.name} כספק — פנו לאיש הקשר שלכם בחברה.`, `This number is already registered with ${x.org.nameEn || x.org.name} — contact your company representative.`) }, error: L("ספק עם אותו ח.פ כבר קיים", "A supplier with this company ID already exists") };
    const prev = j<Record<string, unknown>>(x.inv.answers, {});
    const sig = prev._sig as OnbSignature | undefined;
    if (fc.hasContract && !sig) return { ok: false, error: L("יש לחתום על ההסכם לפני השליחה", "Please sign the agreement before submitting") };
    const docs = await db.document.findMany({ where: { supplierId: x.supplier.id, status: { not: "rejected" } } });
    const missing = form.docs.filter((t) => !docs.some((d) => d.type === t));
    const s = x.supplier;
    const to = missing.length ? "missing" : "review";
    if (s.status !== to && !(SUPPLIER_TRANSITIONS[s.status] ?? []).includes(to) && !["invited", "expired"].includes(s.status))
      return { ok: false, error: L("לא ניתן לשלוח במצב הנוכחי של הספק", "Can't submit in the supplier's current state") };
    const wh = Number(a.withholdingRate);
    // no withholding question any more: an Israeli supplier without a certificate is withheld at the full 30%
    const hasWhCert = docs.some((d) => d.type === "withholding");
    const whRate = Number.isFinite(wh) && a.withholdingRate !== undefined && a.withholdingRate !== "" ? wh
      : !isForeign(fc, a) && !hasWhCert && !s.withholdingRate ? 30 : s.withholdingRate;
    await db.supplier.update({
      where: { id: s.id },
      data: {
        name: a.legalName || s.name, legalId: a.legalId || s.legalId, entityType: a.entityType || s.entityType, address: a.address || s.address,
        contactName: a.contactName || s.contactName, email: (a.email || s.email || "").toLowerCase() || null, phone: a.phone || s.phone, taxFileNo: a.taxFileNo || s.taxFileNo,
        withholdingRate: whRate,
        currency: a.entityType === "foreign" && s.currency === "ILS" ? "USD" : s.currency,
        status: to, statusNote: missing.length ? `חסרים מסמכים · Missing documents: ${missing.map((t) => DOC_TYPES[t] ? `${DOC_TYPES[t][0]} (${DOC_TYPES[t][1]})` : t).join(", ")}` : null,
      },
    });
    if (a.contactName) {
      const c = await db.supplierContact.findFirst({ where: { supplierId: s.id, isPrimary: true } });
      const data = { name: a.contactName, email: a.email || null, phone: a.phone || null, role: "billing" };
      if (c) await db.supplierContact.update({ where: { id: c.id }, data }); else await db.supplierContact.create({ data: { ...data, supplierId: s.id, isPrimary: true } });
    }
    await bankFromAnswers(x.inv.organizationId, { id: s.id, name: a.legalName || s.name, currency: s.currency, contactName: a.contactName || null }, a);
    await db.invitation.update({ where: { id: x.inv.id }, data: { answers: JSON.stringify({ ...prev, ...a }), ...(to === "missing"
      // documents still owed: the same link stays open (documents step) until they arrive
      ? { status: "opened", submittedAt: null, expiresAt: new Date(Date.now() + 30 * 86400000), step: Math.max(0, form.steps.findIndex((st) => st.key === "documents")) }
      : { status: "submitted", submittedAt: new Date(), step: form.steps.length - 1 }) } });
    await audit(null, { orgId: x.inv.organizationId, actorName: a.contactName || x.inv.email, action: "supplier.submitted", entityType: "Supplier", entityId: s.id, entityLabel: s.number, before: { status: s.status }, after: { status: to, missing }, source: "portal" });
    // the supplier-signed agreement becomes a Contract; failures are kept for retry at approval
    if (fc.hasContract) await finishSupplierContract(x.inv.id);
    const managers = await usersByRole(x.inv.organizationId, ["vendor"]);
    await notify([x.inv.ownerId, s.ownerId, ...managers.map((m) => m.id)], {
      kind: "system", title: to === "review" ? `${a.legalName || s.name} השלים את שאלון הקליטה` : `${a.legalName || s.name} שלח שאלון עם מסמכים חסרים`,
      titleEn: to === "review" ? `${a.legalName || s.name} completed the onboarding form` : `${a.legalName || s.name} submitted the form with missing documents`,
      body: to === "review" ? "ממתין לבדיקה ואישור" : `חסרים: ${missing.map((t) => DOC_TYPES[t]?.[0] ?? t).join(", ")}`,
      bodyEn: to === "review" ? "Pending review and approval" : `Missing: ${missing.map((t) => DOC_TYPES[t]?.[1] ?? t).join(", ")}`, link: `/suppliers/${s.id}`,
    });
    const em = (a.email || x.inv.email).toLowerCase();
    // the signed agreement is reachable in the portal (sign-in with a code), never through a public file link
    const docsLink = appUrl("/portal/documents");
    if (em) await sendMail(x.inv.organizationId, em, `קיבלנו את הפרטים · We received your details`,
      `<div style="direction:rtl;text-align:right"><p>שלום ${esc(a.contactName || "")},</p><p>${esc(x.org.name)} תבדוק את הפרטים. כשהחשבון יאושר תקבלו מייל עם כניסה לפורטל הספקים.${missing.length ? ` שימו לב: ${missing.length === 1 ? "חסר עדיין מסמך אחד" : `חסרים עדיין ${missing.length} מסמכים`} — אפשר להשלים מאותו קישור.` : ""}</p>${fc.hasContract ? `<p>עותק חתום של ההסכם שמור בפורטל הספקים, בעמוד "מסמכים וחוזים" (הכניסה בקוד חד־פעמי, לאחר אישור החשבון).</p>` : ""}</div><hr><div style="direction:ltr;text-align:left"><p>${esc(x.org.nameEn || x.org.name)} will review your details. You'll get an email with supplier-portal access once approved.${missing.length ? ` Note: ${missing.length === 1 ? "1 document is" : `${missing.length} documents are`} still missing; you can add them from the same link.` : ""}</p>${fc.hasContract ? `<p>A signed copy of the agreement is kept in the supplier portal under "Documents & contracts" (sign in with a one-time code once your account is approved).</p>` : ""}</div>${fc.hasContract ? btn(docsLink, "ההסכם החתום בפורטל · Signed agreement in the portal") : ""}`, "onboarding_submitted");
    return { ok: true, data: { status: to } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
