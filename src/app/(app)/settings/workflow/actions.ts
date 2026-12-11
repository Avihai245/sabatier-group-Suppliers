"use server";
import { db, j } from "@/lib/db";
import { audit } from "@/lib/audit";
import { run, str, numv, type ActionResult } from "@/lib/action";
import { nextCode } from "../_shared/codes";
import { actionCtx, mayManageRules, mayViewSettings } from "../_shared/guard";
import { normalizeConditions, normalizeActions, validateConditions, condHash, simulate, previewChain } from "./logic";

type SimData = Awaited<ReturnType<typeof simulate>>;

/** Run the 90-day simulation for a (draft) rule. Logged when it belongs to a saved rule. */
export async function simulateRuleAction(_: ActionResult, fd: FormData): Promise<ActionResult<SimData>> {
  return run(async (): Promise<ActionResult<SimData>> => {
    const { ctx, L } = await actionCtx(mayViewSettings);
    const conds = normalizeConditions(j(str(fd, "conditions"), []));
    const bad = validateConditions(conds);
    if (bad) return { ok: false, error: L("יש להשלים את ערכי התנאים", "Complete the condition values") };
    const data = await simulate(ctx.org.id, conds, ctx.org.usdRate);
    const ruleId = str(fd, "ruleId");
    if (ruleId) {
      const r = await db.automationRule.findFirst({ where: { id: ruleId, organizationId: ctx.org.id } });
      if (r) await audit(ctx, { action: "rule.simulated", entityType: "AutomationRule", entityId: r.id, entityLabel: r.code, after: { hash: data.hash, considered: data.considered, matched: data.matched, total: Math.round(data.totalHit) } });
    }
    return { ok: true, data };
  });
}

async function wasSimulated(orgId: string, ruleId: string, hash: string) {
  const ev = await db.auditEvent.findMany({ where: { organizationId: orgId, action: "rule.simulated", entityId: ruleId }, orderBy: { createdAt: "desc" }, take: 20 });
  return ev.some((e) => j<{ hash?: string }>(e.after, {}).hash === hash);
}

export async function saveRuleAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageRules);
    const id = str(fd, "id");
    const name = str(fd, "name"), nameEn = str(fd, "nameEn") || null;
    const priority = numv(fd, "priority");
    const conds = normalizeConditions(j(str(fd, "conditions"), []));
    const actions = normalizeActions(j(str(fd, "actions"), []));
    const wantActive = str(fd, "active") === "on";
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שדה חובה", "Required");
    if (isNaN(priority) || priority < 0 || priority > 999) fe.priority = L("0–999", "0–999");
    if (!conds.length) fe.conditions = L("נדרש לפחות תנאי אחד", "At least one condition is required");
    else if (validateConditions(conds)) fe.conditions = L("יש להשלים את ערכי התנאים", "Complete the condition values");
    if (!actions.length) fe.actions = L("נדרשת לפחות פעולה אחת", "At least one action is required");
    if (Object.keys(fe).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors: fe };
    const hash = condHash(conds);
    const simulatedNow = str(fd, "simulated") === hash;

    if (!id) {
      if (wantActive && !simulatedNow) return { ok: false, error: L("לפני הפעלת חוק חדש יש להריץ סימולציה על 90 הימים האחרונים", "Run the 90-day simulation before activating a new rule"), fieldErrors: { simulate: L("נדרשת סימולציה", "Simulation required") } };
      const r = await db.automationRule.create({ data: { organizationId: ctx.org.id, code: await nextCode(ctx.org.id, "RUL"), name, nameEn, priority, conditions: JSON.stringify(conds), actions: JSON.stringify(actions), active: wantActive } });
      if (simulatedNow) {
        const sim = await simulate(ctx.org.id, conds, ctx.org.usdRate);
        await audit(ctx, { action: "rule.simulated", entityType: "AutomationRule", entityId: r.id, entityLabel: r.code, after: { hash, considered: sim.considered, matched: sim.matched, total: Math.round(sim.totalHit) } });
      }
      await audit(ctx, { action: "rule.created", entityType: "AutomationRule", entityId: r.id, entityLabel: `${r.code} · ${r.name}`, after: { conditions: conds, actions, priority, active: wantActive } });
      return { ok: true, message: wantActive ? L(`${r.code} נוצר והופעל — חל על דרישות שיוגשו מעכשיו`, `${r.code} created and active — applies to requests submitted from now on`) : L(`${r.code} נשמר כטיוטה (לא פעיל)`, `${r.code} saved as a draft (inactive)`) };
    }

    const r = await db.automationRule.findFirst({ where: { id, organizationId: ctx.org.id } });
    if (!r) return { ok: false, error: L("חוק לא נמצא", "Rule not found") };
    const condsChanged = JSON.stringify(normalizeConditions(j(r.conditions, []))) !== JSON.stringify(conds);
    if (wantActive && (condsChanged || !r.active) && !simulatedNow && !(await wasSimulated(ctx.org.id, r.id, hash))) {
      return { ok: false, error: L("התנאים השתנו — יש להריץ סימולציה לפני ההפעלה", "Conditions changed — run the simulation before activating"), fieldErrors: { simulate: L("נדרשת סימולציה", "Simulation required") } };
    }
    const before = { name: r.name, nameEn: r.nameEn, priority: r.priority, conditions: j(r.conditions, []), actions: j(r.actions, []), active: r.active, version: r.version };
    const after = { name, nameEn, priority, conditions: conds, actions, active: wantActive, version: r.version + 1 };
    await db.automationRule.update({ where: { id: r.id }, data: { name, nameEn, priority, conditions: JSON.stringify(conds), actions: JSON.stringify(actions), active: wantActive, version: { increment: 1 } } });
    if (simulatedNow) await audit(ctx, { action: "rule.simulated", entityType: "AutomationRule", entityId: r.id, entityLabel: r.code, after: { hash } });
    await audit(ctx, { action: "rule.updated", entityType: "AutomationRule", entityId: r.id, entityLabel: `${r.code} · ${name}`, before, after });
    return { ok: true, message: L(`${r.code} עודכן לגרסה ${r.version + 1} — דרישות פתוחות שומרות את השרשרת שחושבה בהגשה`, `${r.code} updated to v${r.version + 1} — open requests keep the chain computed at submission`) };
  });
}

export async function toggleRuleAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageRules);
    const r = await db.automationRule.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!r) return { ok: false, error: L("חוק לא נמצא", "Rule not found") };
    const on = str(fd, "on") === "on";
    if (on && !r.active) {
      const hash = condHash(normalizeConditions(j(r.conditions, [])));
      if (!(await wasSimulated(ctx.org.id, r.id, hash))) return { ok: false, error: L(`יש להריץ סימולציה על ${r.code} לפני ההפעלה (עריכה ← סימולציה)`, `Run the simulation for ${r.code} before activating (Edit → Simulate)`) };
    }
    await db.automationRule.update({ where: { id: r.id }, data: { active: on, version: { increment: 1 } } });
    await audit(ctx, { action: on ? "rule.activated" : "rule.deactivated", entityType: "AutomationRule", entityId: r.id, entityLabel: `${r.code} · ${r.name}`, before: { active: r.active, version: r.version }, after: { active: on, version: r.version + 1 } });
    return { ok: true, message: on ? L(`${r.code} הופעל`, `${r.code} activated`) : L(`${r.code} הושבת`, `${r.code} deactivated`) };
  });
}

export async function deleteRuleAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const { ctx, L } = await actionCtx(mayManageRules);
    const r = await db.automationRule.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!r) return { ok: false, error: L("חוק לא נמצא", "Rule not found") };
    await db.automationRule.delete({ where: { id: r.id } });
    await audit(ctx, { action: "rule.deleted", entityType: "AutomationRule", entityId: r.id, entityLabel: `${r.code} · ${r.name}`, before: { conditions: j(r.conditions, []), actions: j(r.actions, []), active: r.active, version: r.version } });
    return { ok: true, message: L(`${r.code} נמחק`, `${r.code} deleted`) };
  });
}

type ChainData = Awaited<ReturnType<typeof previewChain>>;
/** "Test a hypothetical request": compute the chain without creating anything. */
export async function testChainAction(_: ActionResult, fd: FormData): Promise<ActionResult<ChainData>> {
  return run(async (): Promise<ActionResult<ChainData>> => {
    const { ctx, L } = await actionCtx(mayViewSettings);
    const amount = numv(fd, "amount");
    if (isNaN(amount) || amount <= 0) return { ok: false, error: L("נא להזין סכום", "Enter an amount"), fieldErrors: { amount: L("סכום חיובי", "Positive amount") } };
    const currency = str(fd, "currency") || "ILS";
    const department = str(fd, "department") || null;
    const entityType = str(fd, "entityType") || "company";
    const age = numv(fd, "ageDays");
    const ils = currency === "USD" ? amount * ctx.org.usdRate : amount;
    const facts = {
      total_amount: ils, amount_before_vat: amount / (1 + ctx.org.vatRate / 100), currency, department,
      "supplier.category": str(fd, "category") || null, "supplier.entityType": entityType, "supplier.status": "active",
      "supplier.age_days": isNaN(age) ? 400 : age, "supplier.foreign": entityType === "foreign",
    };
    return { ok: true, data: await previewChain(ctx.org.id, facts, department) };
  });
}
