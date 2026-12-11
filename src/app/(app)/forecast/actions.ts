"use server";
import { requireAction, canView, sees } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { run, str, type ActionResult } from "@/lib/action";
import { revalidatePath } from "next/cache";

const KEYS = ["newClients", "retainer", "churn", "supGrowth", "mediaChange", "usd", "delay", "months"] as const;

export async function saveScenario(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    if (!canView(ctx, "forecast") || !sees(ctx, "profit")) return { ok: false, error: L("אין הרשאה לסימולטור", "No access to the simulator") };
    const name = str(fd, "name");
    if (!name) return { ok: false, fieldErrors: { name: L("נדרש שם לתרחיש", "Scenario name is required") } };
    const raw = j<Record<string, unknown>>(str(fd, "params"), {});
    const params: Record<string, number> = {};
    for (const k of KEYS) { const v = Number(raw[k]); if (!Number.isFinite(v)) return { ok: false, error: L("פרמטרים לא תקינים", "Invalid parameters") }; params[k] = v; }
    const result = j<Record<string, unknown>>(str(fd, "result"), {});
    const s = await db.savedScenario.create({ data: { organizationId: ctx.org.id, name: name.slice(0, 80), params: JSON.stringify(params), result: JSON.stringify(result), createdBy: ctx.user.id } });
    await audit(ctx, { action: "scenario.saved", entityType: "scenario", entityId: s.id, entityLabel: name, after: params });
    revalidatePath("/forecast");
    return { ok: true, message: L(`התרחיש ״${name}״ נשמר`, `Scenario "${name}" saved`) };
  });
}

export async function deleteScenario(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null);
    const { L } = await getI18n();
    const s = await db.savedScenario.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!s) return { ok: false, error: L("התרחיש לא נמצא", "Scenario not found") };
    if (s.createdBy !== ctx.user.id && ctx.role !== "admin") return { ok: false, error: L("רק מי שיצר את התרחיש יכול למחוק אותו", "Only the creator can delete this scenario") };
    await db.savedScenario.delete({ where: { id: s.id } });
    await audit(ctx, { action: "scenario.deleted", entityType: "scenario", entityId: s.id, entityLabel: s.name });
    revalidatePath("/forecast");
    return { ok: true, message: L("התרחיש נמחק", "Scenario deleted") };
  });
}
