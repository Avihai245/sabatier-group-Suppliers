"use server";
import { db } from "@/lib/db";
import { requireAction } from "@/lib/auth";
import { audit, diff } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { getI18n } from "@/i18n";
import { nextPartnerCode } from "@/lib/clients";

export async function savePartner(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const name = str(fd, "name");
    const email = str(fd, "email") || null;
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שם השותף הוא חובה", "Partner name is required");
    if (email && !/^\S+@\S+\.\S+$/.test(email)) fe.email = L("אימייל לא תקין", "Invalid email");
    const id = str(fd, "id");
    if (name && (await db.partner.findFirst({ where: { organizationId: O, name, ...(id ? { id: { not: id } } : {}) } }))) fe.name = L("שותף בשם הזה כבר קיים", "A partner with this name already exists");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const data = { name, kind: str(fd, "kind") || null, contact: str(fd, "contact") || null, email };
    if (id) {
      const p = await db.partner.findFirst({ where: { id, organizationId: O } });
      if (!p) throw new Error("partner not found");
      const d = diff(p as unknown as Record<string, unknown>, data);
      await db.partner.update({ where: { id }, data });
      await audit(ctx, { action: "partner.updated", entityType: "partner", entityId: id, entityLabel: name, before: d.before, after: d.after });
      return { ok: true, message: L("פרטי השותף עודכנו", "Partner updated") };
    }
    const code = await nextPartnerCode(O);
    const p = await db.partner.create({ data: { organizationId: O, code, ...data } });
    await audit(ctx, { action: "partner.created", entityType: "partner", entityId: p.id, entityLabel: name, after: { code, ...data } });
    return { ok: true, message: L(`השותף ${code} נוסף · מתייגים לקוחות מתוך תיק הלקוח`, `Partner ${code} added · tag clients from the client file`) };
  });
}
