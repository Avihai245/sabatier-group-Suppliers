"use server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { saveUpload, fileFrom } from "@/lib/files";
import { nextCode } from "../_shared/codes";
import { actionCtx, mayEditOrg } from "../_shared/guard";

export async function saveBrandingAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    const color = str(fd, "brandColor");
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return { ok: false, error: L("צבע לא תקין", "Invalid colour"), fieldErrors: { brandColor: L("פורמט #RRGGBB", "Format #RRGGBB") } };
    const welcomeText = str(fd, "welcomeText").slice(0, 500) || null, welcomeTextEn = str(fd, "welcomeTextEn").slice(0, 500) || null;
    let logoPath = ctx.org.logoPath;
    const file = fileFrom(fd, "logo");
    if (file) {
      if (!["image/png", "image/jpeg", "image/jpg", "image/webp"].includes(file.type)) return { ok: false, error: L("לוגו: PNG, JPG או WEBP בלבד", "Logo: PNG, JPG or WEBP only"), fieldErrors: { logo: L("סוג קובץ לא נתמך", "Unsupported file type") } };
      if (file.size > 2 * 1024 * 1024) return { ok: false, error: L("לוגו עד 2MB", "Logo up to 2MB"), fieldErrors: { logo: L("קובץ גדול מדי", "File too large") } };
      const saved = await saveUpload(file, "branding");
      const doc = await db.document.create({ data: { organizationId: ctx.org.id, code: await nextCode(ctx.org.id, "DOC"), type: "other", name: saved.name || "logo", filePath: saved.path, mime: saved.mime, size: saved.size, sha256: saved.sha256, uploadedBy: ctx.user.name } });
      logoPath = doc.id;
    }
    const before = { brandColor: ctx.org.brandColor, welcomeText: ctx.org.welcomeText, welcomeTextEn: ctx.org.welcomeTextEn, logoPath: ctx.org.logoPath };
    const after = { brandColor: color, welcomeText, welcomeTextEn, logoPath };
    await db.organization.update({ where: { id: ctx.org.id }, data: after });
    await audit(ctx, { action: "org.branding", entityType: "Organization", entityId: ctx.org.id, entityLabel: ctx.org.name, before, after });
    return { ok: true, message: L("המיתוג נשמר — חל על הזמנות, פורטל הספקים ומיילים", "Branding saved — applies to invitations, the supplier portal and emails") };
  });
}

export async function removeLogoAction(): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    await db.organization.update({ where: { id: ctx.org.id }, data: { logoPath: null } });
    await audit(ctx, { action: "org.branding", entityType: "Organization", entityId: ctx.org.id, entityLabel: ctx.org.name, before: { logoPath: ctx.org.logoPath }, after: { logoPath: null } });
    return { ok: true, message: L("הלוגו הוסר", "Logo removed") };
  });
}
