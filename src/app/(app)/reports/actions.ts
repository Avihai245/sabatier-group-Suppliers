"use server";
import { requireAction, canView } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { run, str, type ActionResult } from "@/lib/action";
import { allowedTypes, REPORT_LABEL, type ReportParams } from "@/lib/reports";

const KEYS = ["type", "range", "from", "to", "dept", "cat", "cur"] as const;

export async function saveReport(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!canView(ctx, "reports")) return { ok: false, error: L("אין הרשאה לדוחות", "No access to reports") };
    const name = str(fd, "name");
    if (!name) return { ok: false, error: L("נדרש שם לדוח", "A report name is required"), fieldErrors: { name: L("נדרש שם", "Name is required") } };
    if (name.length > 80) return { ok: false, fieldErrors: { name: L("עד 80 תווים", "Up to 80 characters") } };
    const raw = j<Record<string, string>>(str(fd, "params"), {});
    const params: Partial<ReportParams> = {};
    for (const k of KEYS) if (raw[k]) (params as Record<string, string>)[k] = String(raw[k]).slice(0, 40);
    if (!params.type || !allowedTypes(ctx).includes(params.type)) return { ok: false, error: L("סוג דוח לא מורשה", "Report type not allowed") };
    const note = str(fd, "note").slice(0, 160);
    const r = await db.savedReport.create({ data: { organizationId: ctx.org.id, name, type: params.type, params: JSON.stringify({ ...params, note }), createdBy: ctx.user.id } });
    await audit(ctx, { action: "report.saved", entityType: "report", entityId: r.id, entityLabel: `${name} · ${REPORT_LABEL[params.type][0]}`, after: params });
    return { ok: true, message: L(`הדוח ״${name}״ נשמר`, `Report "${name}" saved`) };
  });
}

export async function deleteReport(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    const r = await db.savedReport.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!r) return { ok: false, error: L("הדוח לא נמצא", "Report not found") };
    if (r.createdBy !== ctx.user.id && ctx.role !== "admin") return { ok: false, error: L("רק מי שיצר את הדוח יכול למחוק אותו", "Only the report's creator can delete it") };
    await db.savedReport.delete({ where: { id: r.id } });
    await audit(ctx, { action: "report.deleted", entityType: "report", entityId: r.id, entityLabel: r.name, before: j(r.params, {}) });
    return { ok: true, message: L("הדוח השמור נמחק", "Saved report deleted") };
  });
}
