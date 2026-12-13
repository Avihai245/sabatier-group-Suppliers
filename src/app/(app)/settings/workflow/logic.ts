// Rule simulation and chain preview for the workflow builder. Mirrors the plan logic of
// buildChain() in src/lib/engine/approval.ts (same rule semantics, same step order, same approver resolution).
import "server-only";
import crypto from "crypto";
import { db, j } from "@/lib/db";
import { factsFor, evalCondition, type Condition } from "@/lib/engine/approval";
import type { User } from "@prisma/client";
import { FIELDS, type Cond, type Act } from "./fields";

export function normalizeConditions(raw: unknown): Cond[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Cond[] = [];
  for (const c of list) {
    const f = FIELDS.find((x) => x.key === c?.field);
    if (!f) continue;
    const op = String(c.op ?? "");
    let value: unknown = c.value;
    if (f.type === "number") value = Number(value);
    if (f.type === "bool") value = value === true || value === "true";
    if (f.type === "enum" && (op === "in" || op === "not_in")) value = (Array.isArray(value) ? value : String(value ?? "").split(",")).map((s: unknown) => String(s).trim()).filter(Boolean);
    if (f.type === "enum" && (op === "eq" || op === "neq")) value = String(Array.isArray(value) ? value[0] ?? "" : value ?? "");
    out.push({ field: f.key, op, value });
  }
  return out;
}

export function validateConditions(cs: Cond[]) {
  for (const c of cs) {
    const f = FIELDS.find((x) => x.key === c.field)!;
    const okOps = f.type === "number" ? ["gt", "gte", "lt", "lte", "eq", "neq"] : f.type === "enum" ? ["eq", "neq", "in", "not_in"] : ["eq"];
    if (!okOps.includes(c.op)) return `op:${c.field}`;
    if (f.type === "number" && (typeof c.value !== "number" || isNaN(c.value))) return `value:${c.field}`;
    if (f.type === "enum" && (Array.isArray(c.value) ? !c.value.length : !c.value)) return `value:${c.field}`;
  }
  return null;
}

export function normalizeActions(raw: unknown): Act[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Act[] = [];
  for (const a of list) {
    switch (a?.type) {
      case "add_approver": if (["legal", "cfo", "ceo"].includes(a.role)) out.push({ type: "add_approver", role: a.role, position: ["before_finance", "after_finance", "end"].includes(a.position) ? a.position : "end" }); break;
      case "skip_step": if (["manager", "legal", "finance", "cfo", "ceo"].includes(a.step)) out.push({ type: "skip_step", step: a.step }); break;
      case "notify": out.push({ type: "notify", channel: a.channel === "app" ? "app" : "email", ...(a.role ? { role: String(a.role) } : {}) }); break;
      case "block": out.push({ type: "block", message: String(a.message ?? "").slice(0, 200) }); break;
      case "require_doc": if (a.doc) out.push({ type: "require_doc", doc: String(a.doc) }); break;
    }
  }
  return out;
}

export const condHash = (cs: Cond[]) => crypto.createHash("sha256").update(JSON.stringify(cs)).digest("hex").slice(0, 24);

/** Evaluate conditions against every payment request submitted in the last 90 days. */
export async function simulate(orgId: string, conds: Cond[], usdRate: number) {
  const since = new Date(Date.now() - 90 * 86400000);
  const reqs = await db.paymentRequest.findMany({ where: { organizationId: orgId, submittedAt: { gte: since } }, include: { supplier: true }, orderBy: { submittedAt: "desc" } });
  const hits = reqs.filter((r) => conds.every((c) => evalCondition(c as Condition, factsFor(r, r.supplier, usdRate))));
  const ils = (r: { total: number; currency: string }) => (r.currency === "USD" ? r.total * usdRate : r.total);
  const totalAll = reqs.reduce((s, r) => s + ils(r), 0);
  const totalHit = hits.reduce((s, r) => s + ils(r), 0);
  return {
    hash: condHash(conds), considered: reqs.length, matched: hits.length, totalAll, totalHit,
    examples: hits.slice(0, 8).map((r) => ({ id: r.id, number: r.number, supplier: r.supplier.name, total: r.total, currency: r.currency, status: r.status, submittedAt: r.submittedAt?.toISOString() ?? null })),
  };
}

const KIND_ROLE: Record<string, string> = { manager: "dept", finance: "finmgr", cfo: "cfo", ceo: "ceo", legal: "legal" };
const ORDER = ["manager", "legal", "finance", "cfo", "ceo"];

async function resolveApprover(orgId: string, kind: string, department: string | null) {
  const role = KIND_ROLE[kind] ?? kind;
  const users = await db.user.findMany({ where: { organizationId: orgId, role, status: "active" }, orderBy: { createdAt: "asc" } });
  let u: User | undefined = users.find((x) => department && j<string[]>(x.departments, []).includes(department)) ?? users[0];
  if (!u) u = (await db.user.findFirst({ where: { organizationId: orgId, role: "admin", status: "active" } })) ?? undefined;
  if (u?.awayUntil && u.awayUntil > new Date() && u.delegateId) {
    const d = await db.user.findUnique({ where: { id: u.delegateId } });
    if (d && d.status === "active") return { user: d, awayName: u.name };
  }
  return { user: u ?? null, awayName: null as string | null };
}

export type ChainStep = { kind: string; role: string; approver: string | null; reason: string; delegateFor: string | null };

/** Compute the chain a hypothetical request would get (no writes). */
export async function previewChain(orgId: string, facts: Record<string, unknown>, department: string | null) {
  const rules = await db.automationRule.findMany({ where: { organizationId: orgId, active: true, trigger: "payment_request.submitted" }, orderBy: { priority: "asc" } });
  const matched = rules.filter((r) => j<Condition[]>(r.conditions, []).every((c) => evalCondition(c, facts)));
  let plan: { kind: string; reason: string }[] = [{ kind: "manager", reason: "base" }, { kind: "finance", reason: "base" }];
  const blocks: string[] = [], notices: { rule: string; ruleEn: string | null; role: string | null; channel: string }[] = [], docs: string[] = [];
  for (const rule of matched) {
    for (const a of j<Act[]>(rule.actions, [])) {
      if (a.type === "skip_step") plan = plan.filter((p) => p.kind !== a.step);
      if (a.type === "add_approver" && a.role && !plan.some((p) => p.kind === a.role)) {
        const step = { kind: a.role, reason: rule.name };
        const fi = plan.findIndex((p) => p.kind === "finance");
        if (a.position === "before_finance" && fi >= 0) plan.splice(fi, 0, step);
        else if (a.position === "after_finance" && fi >= 0) plan.splice(fi + 1, 0, step);
        else plan.push(step);
      }
      if (a.type === "block") blocks.push(a.message || rule.name);
      if (a.type === "notify") notices.push({ rule: rule.name, ruleEn: rule.nameEn, role: a.role ?? null, channel: a.channel ?? "email" });
      if (a.type === "require_doc" && a.doc) docs.push(a.doc);
    }
  }
  plan.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const steps: ChainStep[] = [];
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i];
    const { user, awayName } = await resolveApprover(orgId, p.kind, department);
    if (p.kind === "manager" && user?.approvalLimit != null && Number(facts.total_amount) > user.approvalLimit && !plan.some((x) => x.kind === "cfo")) plan.push({ kind: "cfo", reason: "approval_limit" });
    steps.push({ kind: p.kind, role: KIND_ROLE[p.kind] ?? p.kind, approver: user?.name ?? null, reason: p.reason, delegateFor: awayName });
  }
  return { steps, matched: matched.map((r) => ({ code: r.code, name: r.name, nameEn: r.nameEn })), blocks, notices, docs };
}
