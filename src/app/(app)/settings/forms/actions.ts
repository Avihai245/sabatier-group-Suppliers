"use server";
import { db, j } from "@/lib/db";
import { audit } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { nextCode } from "../_shared/codes";
import { DOC_TYPES, ENTITY_TYPES } from "@/lib/status";
import { actionCtx, mayEditForms } from "../_shared/guard";
import { cleanSteps, fieldKeys, CORE_FIELDS, FIXED_STEPS, type FStep } from "./shape";

export async function saveFormAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L, } = await actionCtx(mayEditForms);
    const t = await db.formTemplate.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!t) return { ok: false, error: L("תבנית לא נמצאה", "Template not found") };
    const name = str(fd, "name");
    if (!name) return { ok: false, error: L("נדרש שם לתבנית", "The template needs a name"), fieldErrors: { name: L("שדה חובה", "Required") } };
    const prevSteps = j<FStep[]>(t.steps, []);
    const prevCore = fieldKeys(prevSteps).filter((k) => CORE_FIELDS.includes(k));
    const r = cleanSteps(j(str(fd, "steps"), null), prevCore);
    if (!r.ok) return { ok: false, error: L(r.error[0], r.error[1]) };
    const docs = j<string[]>(str(fd, "requiredDocs"), []).filter((d) => d in DOC_TYPES);
    const entityType = str(fd, "entityType");
    const data = {
      name, nameEn: str(fd, "nameEn") || null, note: str(fd, "note") || null, entityType: entityType in ENTITY_TYPES ? entityType : null,
      steps: JSON.stringify(r.steps), requiredDocs: JSON.stringify([...new Set(docs)]), version: t.version + 1,
    };
    if (data.steps === t.steps && data.requiredDocs === t.requiredDocs && data.name === t.name && data.nameEn === t.nameEn && data.note === t.note && data.entityType === t.entityType) return { ok: true, message: L("אין שינויים", "No changes") };
    await db.formTemplate.update({ where: { id: t.id }, data });
    const pf = fieldKeys(prevSteps), nf = fieldKeys(r.steps);
    await audit(ctx, {
      action: "form.updated", entityType: "FormTemplate", entityId: t.id, entityLabel: `${t.code} · ${name}`,
      before: { version: t.version, fields: pf.length, requiredDocs: j(t.requiredDocs, []) },
      after: { version: t.version + 1, fields: nf.length, added: nf.filter((k) => !pf.includes(k)), removed: pf.filter((k) => !nf.includes(k)), requiredDocs: JSON.parse(data.requiredDocs) },
    });
    return { ok: true, message: L(`${t.code} נשמר כגרסה ${t.version + 1} — הזמנות שכבר נשלחו שומרות את הגרסה שלהן`, `${t.code} saved as v${t.version + 1} — invitations already sent keep their version`) };
  });
}

export async function createFormAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditForms);
    const from = str(fd, "from") ? await db.formTemplate.findFirst({ where: { id: str(fd, "from"), organizationId: ctx.org.id } }) : null;
    const name = str(fd, "name") || (from ? `${from.name} (${L("עותק", "copy")})` : L("תבנית חדשה", "New template"));
    const blank: FStep[] = FIXED_STEPS.map((k) => ({ key: k, title: { business: "פרטי העסק", contact: "איש קשר", tax: "פרטי מס", bank: "פרטי בנק", documents: "מסמכים", agreement: "הסכם", review: "סקירה ושליחה" }[k], titleEn: { business: "Business details", contact: "Contact", tax: "Tax details", bank: "Bank details", documents: "Documents", agreement: "Agreement", review: "Review & submit" }[k], fields: [] }));
    blank[0].fields = [{ key: "legalName", label: "שם העסק הרשום", labelEn: "Registered business name", type: "text", required: true }, { key: "legalId", label: "ח.פ / ע.מ", labelEn: "Company / dealer ID", type: "israeli_id", required: true }];
    blank[1].fields = [{ key: "contactName", label: "שם מלא", labelEn: "Full name", type: "text", required: true }, { key: "email", label: "אימייל", labelEn: "Email", type: "email", required: true }];
    blank[3].fields = [{ key: "bankName", label: "בנק", labelEn: "Bank", type: "text", required: true }, { key: "branch", label: "סניף", labelEn: "Branch", type: "number", required: true }, { key: "accountNumber", label: "מספר חשבון", labelEn: "Account number", type: "number", required: true }, { key: "holderName", label: "שם בעל החשבון", labelEn: "Account holder", type: "text", required: true }];
    const t = await db.formTemplate.create({
      data: {
        organizationId: ctx.org.id, code: await nextCode(ctx.org.id, "FRM"), name, nameEn: from?.nameEn ? `${from.nameEn} (copy)` : null,
        entityType: from?.entityType ?? (str(fd, "entityType") || null), note: from?.note ?? null, steps: from?.steps ?? JSON.stringify(blank), requiredDocs: from?.requiredDocs ?? "[]", version: 1, active: false,
      },
    });
    await audit(ctx, { action: "form.created", entityType: "FormTemplate", entityId: t.id, entityLabel: `${t.code} · ${t.name}`, after: { from: from?.code ?? null } });
    return { ok: true, message: L(`${t.code} נוצר (לא פעיל) — ערכו ושמרו`, `${t.code} created (inactive) — edit and save`), redirect: `/settings/forms/${t.id}` };
  });
}

export async function toggleFormAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditForms);
    const t = await db.formTemplate.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!t) return { ok: false, error: L("תבנית לא נמצאה", "Template not found") };
    const on = str(fd, "on") === "on";
    await db.formTemplate.update({ where: { id: t.id }, data: { active: on } });
    await audit(ctx, { action: on ? "form.activated" : "form.deactivated", entityType: "FormTemplate", entityId: t.id, entityLabel: `${t.code} · ${t.name}`, before: { active: t.active }, after: { active: on } });
    return { ok: true, message: on ? L(`${t.code} זמין לבחירה בהזמנת ספק`, `${t.code} is available when inviting suppliers`) : L(`${t.code} הוסתר מהזמנות חדשות`, `${t.code} hidden from new invitations`) };
  });
}
