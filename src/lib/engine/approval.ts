// Approval engine (spec §8): the workflow is data. Each request computes its chain at submission from
// AutomationRules and stores it, so later rule changes never alter open requests.
import "server-only";
import { db, j } from "../db";
import { notify } from "../notify";
import { sendMail, appUrl, btn, esc } from "../mail";
import { mailRequestUpdate, requestUpdateText, requestLink } from "../supplierMail";
import { token } from "../auth";
import type { Ctx } from "../auth";
import { ROLE_DEFAULTS, restrictActions, type Role } from "../perms";
import { audit } from "../audit";
import { parseFlags, hasBlock, validateRequest, type Flag } from "./validation";
import { closeSettledExceptions } from "./exceptions";
import type { PaymentRequest, Supplier, User } from "@prisma/client";

export type Condition = { field: string; op: "gt" | "gte" | "lt" | "lte" | "eq" | "neq" | "in" | "not_in" | "contains"; value: unknown };
export type RuleAction =
  | { type: "add_approver"; role: string; position?: "after_finance" | "before_finance" | "end" }
  | { type: "skip_step"; step: string }
  | { type: "notify"; channel?: string; role?: string }
  | { type: "block"; message?: string }
  | { type: "require_doc"; doc: string };

type Facts = Record<string, unknown>;

export function factsFor(r: Pick<PaymentRequest, "total" | "currency" | "department" | "amountBeforeVat">, s: Supplier, usdRate: number): Facts {
  const ils = r.currency === "USD" ? r.total * usdRate : r.total;
  const ageDays = s.since ? (Date.now() - s.since.getTime()) / 86400000 : 0;
  return {
    total_amount: ils, amount_before_vat: r.amountBeforeVat, currency: r.currency, department: r.department,
    "supplier.category": s.category, "supplier.entityType": s.entityType, "supplier.status": s.status,
    "supplier.age_days": ageDays, "supplier.foreign": s.entityType === "foreign",
  };
}

export function evalCondition(c: Condition, f: Facts) {
  const v = f[c.field];
  switch (c.op) {
    case "gt": return Number(v) > Number(c.value);
    case "gte": return Number(v) >= Number(c.value);
    case "lt": return Number(v) < Number(c.value);
    case "lte": return Number(v) <= Number(c.value);
    case "eq": return String(v) === String(c.value);
    case "neq": return String(v) !== String(c.value);
    case "in": return Array.isArray(c.value) && c.value.map(String).includes(String(v));
    case "not_in": return Array.isArray(c.value) && !c.value.map(String).includes(String(v));
    case "contains": return String(v ?? "").includes(String(c.value));
  }
}

export async function matchingRules(orgId: string, trigger: string, facts: Facts) {
  const rules = await db.automationRule.findMany({ where: { organizationId: orgId, active: true, trigger }, orderBy: { priority: "asc" } });
  return rules.filter((r) => j<Condition[]>(r.conditions, []).every((c) => evalCondition(c, facts)));
}

const STEP_STATUS: Record<string, string> = { manager: "manager", legal: "manager", finance: "finance", cfo: "finance", ceo: "finance" };
const KIND_ROLE: Record<string, string> = { manager: "dept", finance: "finmgr", cfo: "cfo", ceo: "ceo", legal: "legal" };

/** Find the approver for a step: department manager by department, else by role; vacation → delegate. */
async function resolveApprover(orgId: string, kind: string, department: string | null, excludeId?: string | null) {
  const role = KIND_ROLE[kind] ?? kind;
  // The person who entered the request never approves it (segregation of duties): pick a colleague in the same role,
  // else the role above (dept → finance manager → CFO), else an admin.
  const ok = (x: User) => x.id !== excludeId;
  const users = (await db.user.findMany({ where: { organizationId: orgId, role, status: "active" }, orderBy: { createdAt: "asc" } })).filter(ok);
  let u: User | undefined = users.find((x) => department && j<string[]>(x.departments, []).includes(department)) ?? users[0];
  const above: Record<string, string> = { dept: "finmgr", finmgr: "cfo", cfo: "ceo" };
  if (!u && above[role]) u = (await db.user.findMany({ where: { organizationId: orgId, role: above[role], status: "active" }, orderBy: { createdAt: "asc" } })).find(ok);
  if (!u) u = (await db.user.findMany({ where: { organizationId: orgId, role: "admin", status: "active" }, orderBy: { createdAt: "asc" } })).find(ok);
  if (u?.awayUntil && u.awayUntil > new Date() && u.delegateId) {
    const d = await db.user.findUnique({ where: { id: u.delegateId } });
    if (d && d.status === "active" && d.id !== excludeId) return { user: d, note: `delegate:${u.name}` };
  }
  return { user: u ?? null, note: null as string | null };
}

/** Build and persist the approval chain for a request (replaces any previous steps). */
export async function buildChain(requestId: string) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, include: { supplier: true, organization: true } });
  const facts = factsFor(r, r.supplier, r.organization.usdRate);
  const rules = await matchingRules(r.organizationId, "payment_request.submitted", facts);

  type Plan = { kind: string; reason: string };
  let plan: Plan[] = [{ kind: "manager", reason: "base" }, { kind: "finance", reason: "base" }];
  for (const rule of rules) {
    for (const a of j<RuleAction[]>(rule.actions, [])) {
      if (a.type === "skip_step") plan = plan.filter((p) => p.kind !== a.step);
      if (a.type === "add_approver" && !plan.some((p) => p.kind === a.role)) {
        const step = { kind: a.role, reason: rule.name };
        const fi = plan.findIndex((p) => p.kind === "finance");
        if (a.position === "before_finance" && fi >= 0) plan.splice(fi, 0, step);
        else if (a.position === "after_finance" && fi >= 0) plan.splice(fi + 1, 0, step);
        else plan.push(step);
      }
    }
  }
  // order: legal right after manager, ceo after cfo
  const order = ["manager", "legal", "finance", "cfo", "ceo"];
  plan.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));

  const sla = r.organization.slaDays;
  await db.approvalStep.deleteMany({ where: { requestId } });
  let i = 0;
  for (const p of plan) {
    const { user, note } = await resolveApprover(r.organizationId, p.kind, r.department, r.createdById);
    // approval limit: if the approver cannot approve this amount, escalate by adding CFO
    if (p.kind === "manager" && user?.approvalLimit != null && Number(facts.total_amount) > user.approvalLimit && !plan.some((x) => x.kind === "cfo")) {
      plan.push({ kind: "cfo", reason: "approval_limit" });
    }
    await db.approvalStep.create({
      data: {
        requestId, order: i++, kind: p.kind, approverRole: KIND_ROLE[p.kind] ?? p.kind,
        approverId: user?.id ?? null, approverName: user?.name ?? null,
        reason: note ? `${p.reason} · ${note}` : p.reason, emailToken: token(18),
      },
    });
  }
  const steps = await db.approvalStep.findMany({ where: { requestId }, orderBy: { order: "asc" } });
  if (steps[0]) await db.approvalStep.update({ where: { id: steps[0].id }, data: { slaDueAt: new Date(Date.now() + sla * 86400000) } });
  const first = steps[0];
  await db.paymentRequest.update({ where: { id: requestId }, data: { status: first ? STEP_STATUS[first.kind] : "approved" } });
  if (first) await notifyStep(r.id);
  return steps;
}

export async function currentStep(requestId: string) {
  return db.approvalStep.findFirst({ where: { requestId, decision: "pending" }, orderBy: { order: "asc" } });
}

async function notifyStep(requestId: string) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, include: { supplier: true } });
  const s = await currentStep(requestId);
  if (!s?.approverId) return;
  const approver = await db.user.findUnique({ where: { id: s.approverId } });
  await notify([s.approverId], { kind: "approval", title: `דרישת תשלום ממתינה לאישורך · ${r.number}`, titleEn: `Payment request awaits your approval · ${r.number}`, body: `${r.supplier.name} · ${r.currency === "USD" ? "$" : "₪"}${r.total.toLocaleString("en-US")}`, link: `/payments/${r.id}` });
  if (approver && s.emailToken) {
    // approve-from-email (spec §9: one-time link)
    await sendMail(r.organizationId, approver.email, `אישור מהיר · ${r.number}`,
      `<p>${esc(r.supplier.name)} · ${esc(r.invoiceNumber)} · ${r.currency === "USD" ? "$" : "₪"}${r.total.toLocaleString("en-US")}</p>${btn(appUrl(`/approve/${s.emailToken}`), "צפייה ואישור · Review & approve")}`, "approval-link");
  }
}

/** Who may act on a step besides admin: its assignee, or a holder of the same role — a department manager only for their own departments. */
export function mayDecideStep(step: { approverId: string | null; approverRole: string }, actor: Pick<User, "id" | "departments">, role: string, department: string | null) {
  if (step.approverId === actor.id) return true;
  if (role !== step.approverRole) return false;
  return role !== "dept" || (!!department && j<string[]>(actor.departments, []).includes(department));
}

export type Decision = "approved" | "rejected" | "changes";

/** Record a decision on the current step. Enforces eligibility, approval limit and blocking flags on the server. */
export async function decide(ctx: Ctx | null, requestId: string, decision: Decision, comment: string, opts: { viaEmailUserId?: string; override?: boolean } = {}) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, include: { supplier: true, organization: true } });
  const step = await currentStep(requestId);
  if (!step) throw new Error("אין שלב אישור פתוח · No open approval step");
  const actor = ctx ? ctx.user : await db.user.findUniqueOrThrow({ where: { id: opts.viaEmailUserId! } });
  if (actor.status !== "active" || actor.organizationId !== r.organizationId) throw new Error("המשתמש אינו פעיל · This user is not active");
  const role = ctx ? ctx.role : actor.role;
  // an email link carries the same permissions the user has when signed in: role configuration + personal overrides
  const rc = ctx ? null : await db.roleConfig.findUnique({ where: { organizationId_role: { organizationId: r.organizationId, role } } });
  const rd = ROLE_DEFAULTS[role as Role] ?? ROLE_DEFAULTS.viewer;
  const mailActions = restrictActions({ ...rd.actions, ...j<Record<string, boolean>>(rc?.actions, {}), ...j<Record<string, boolean>>(actor.permOverrides, {}) }, j<Record<string, string>>(actor.screenOverrides, {}), role);
  if (!ctx && !mailActions.approve && role !== "admin") throw new Error("אין הרשאת אישור · Missing approve permission");
  const isAdmin = role === "admin";
  const eligible = isAdmin || mayDecideStep(step, actor, role, r.department);
  if (!eligible) throw new Error("השלב הנוכחי אינו בסמכותך · This step is not assigned to you");
  if (ctx && !ctx.actions.approve && !isAdmin) throw new Error("אין הרשאת אישור · Missing approve permission");
  // Segregation of duties: whoever entered a request on the supplier's behalf may not approve it (admin override aside).
  if (decision === "approved" && r.createdById && r.createdById === actor.id && !(isAdmin && opts.override))
    throw new Error("לא ניתן לאשר דרישה שהזנת בעצמך · You can't approve a request you entered");
  // Segregation of duties: one person decides one step of a request (a delegation can't merge two steps into one hand)
  if (decision === "approved" && !(isAdmin && opts.override && comment.trim())
    && (await db.approvalStep.findFirst({ where: { requestId: r.id, id: { not: step.id }, decidedById: actor.id, decision: "approved" } })))
    throw new Error("כבר אישרת שלב אחר בדרישה זו — נדרש מאשר נוסף · You already approved another step of this request — another approver is needed");
  if ((decision === "rejected" || decision === "changes") && !comment.trim()) throw new Error("נימוק נדרש · A reason is required");

  const ils = r.currency === "USD" ? r.total * r.organization.usdRate : r.total;
  const limit = ctx ? ctx.approvalLimit : actor.approvalLimit ?? (rc ? rc.approvalLimit : rd.approvalLimit);
  // A manager above their own limit still gives the departmental sign-off when a CFO / CEO step follows: that step is the
  // approval that covers the amount. Without one, the limit stands.
  const covered = !!(await db.approvalStep.findFirst({ where: { requestId: r.id, decision: "pending", order: { gt: step.order }, kind: { in: ["cfo", "ceo"] } } }));
  if (decision === "approved" && limit != null && ils > limit && !isAdmin && !covered) throw new Error(`הסכום מעל תקרת האישור שלך (${limit.toLocaleString("en-US")}) · Above your approval limit`);

  const flags = parseFlags(r.flags);
  // re-run the blocking checks: a supplier put on hold, an expired document or a lapsed contract after submission also block approval
  const liveBlock = decision === "approved" && (await validateRequest({ orgId: r.organizationId, supplierId: r.supplierId, invoiceNumber: r.invoiceNumber, billingMonth: r.billingMonth, amountBeforeVat: r.amountBeforeVat, vatAmount: r.vatAmount, total: r.total, currency: r.currency, fileHash: r.fileHash, budgetId: null, excludeRequestId: r.id }))
    .some((f) => f.severity === "block" && !f.code.startsWith("budget"));
  if (decision === "approved" && (hasBlock(flags) || liveBlock)) {
    if (!(isAdmin && opts.override && comment.trim())) throw new Error("בדיקה חוסמת מונעת אישור · A blocking check prevents approval");
  }

  await db.approvalStep.update({ where: { id: step.id }, data: { decision, comment: comment || null, decidedAt: new Date(), decidedById: actor.id, decidedByName: actor.name } });
  await audit(ctx, { orgId: r.organizationId, actorId: actor.id, actorName: actor.name, action: `request.${decision}`, entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { step: step.kind, status: r.status }, after: { decision, comment, override: !!opts.override }, source: ctx ? "UI" : "API" });

  if (decision === "rejected") {
    await db.approvalStep.updateMany({ where: { requestId, decision: "pending" }, data: { decision: "cancelled" } });
    await db.paymentRequest.update({ where: { id: requestId }, data: { status: "rejected" } });
    await closeSettledExceptions(r.organizationId, [r.id]);
    await tellSupplier(r.id, `דרישה ${r.number} נדחתה`, `נימוק: ${comment}`);
    await releaseBudget(r.id);
    return "rejected";
  }
  if (decision === "changes") {
    // going back cancels approvals given and notifies the approvers (spec §6)
    const given = await db.approvalStep.findMany({ where: { requestId, decision: "approved" } });
    await db.approvalStep.updateMany({ where: { requestId, decision: { in: ["pending", "approved"] } }, data: { decision: "cancelled" } });
    await db.paymentRequest.update({ where: { id: requestId }, data: { status: "changes" } });
    await notify(given.map((g) => g.decidedById), { kind: "approval", title: `${r.number} הוחזרה לתיקון — האישור שלך בוטל`, titleEn: `${r.number} was returned for correction: your approval was cancelled`, body: comment, link: `/payments/${r.id}` });
    await tellReturned(r.id, comment);
    await releaseBudget(r.id);
    return "changes";
  }
  // approved → next step
  const next = await currentStep(requestId);
  if (next) {
    await db.approvalStep.update({ where: { id: next.id }, data: { slaDueAt: new Date(Date.now() + r.organization.slaDays * 86400000) } });
    await db.paymentRequest.update({ where: { id: requestId }, data: { status: STEP_STATUS[next.kind] ?? "finance" } });
    await notifyStep(requestId);
    return "next";
  }
  // a request whose credits already cover it has nothing left to transfer: it is settled at approval
  const nothingDue = r.kind !== "credit" && r.creditApplied > 0 && r.netAmount - r.paidAmount <= 0.005;
  await db.paymentRequest.update({ where: { id: requestId }, data: { status: nothingDue ? "paid" : "approved", approvedAt: new Date(), ...(nothingDue ? { paidAt: new Date() } : {}), rateAtApproval: r.currency === "USD" ? r.organization.usdRate : null } });
  if (nothingDue) {
    await closeSettledExceptions(r.organizationId, [r.id]);
    await audit(null, { orgId: r.organizationId, action: "request.settled_by_credit", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, after: { creditApplied: r.creditApplied }, source: "system", actorName: "system" });
    return "approved";
  }
  await tellSupplier(r.id, `דרישה ${r.number} אושרה לתשלום`, `מועד תשלום צפוי: ${r.dueDate ? r.dueDate.toLocaleDateString("en-GB") : "—"}`);
  const fin = await db.user.findMany({ where: { organizationId: r.organizationId, role: { in: ["finteam"] }, status: "active" } });
  await notify(fin.map((u) => u.id), { kind: "ready", title: `${r.number} מוכנה לתשלום`, titleEn: `${r.number} is ready for payment`, body: r.supplier.name, link: `/finance` });
  return "approved";
}

/** Who fixes a request returned for changes: the staff member who entered it internally, else the supplier. */
export async function returnTarget(r: { source: string; createdById: string | null }) {
  if (r.source !== "internal" || !r.createdById) return null;
  const u = await db.user.findUnique({ where: { id: r.createdById } });
  return u && u.status === "active" ? u : null;
}

/**
 * Returned for changes: a request entered internally goes back to the person who entered it (in-app + e-mail, per
 * their notification settings) — the supplier never sent it and has nothing to fix; a portal request goes to the supplier.
 */
export async function tellReturned(requestId: string, comment: string): Promise<{ to: "creator" | "supplier"; name: string }> {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, include: { supplier: true } });
  const creator = await returnTarget(r);
  if (creator) {
    await notify([creator.id], { kind: "approval", title: `${r.number} הוחזרה אליך לתיקון · ${r.supplier.name}`, titleEn: `${r.number} was returned to you for changes · ${r.supplier.name}`, body: `${comment}\nיש לערוך ולהגיש מחדש במסך הדרישה.`, bodyEn: `${comment}\nEdit and resubmit it on the request screen.`, link: `/payments/${r.id}` });
    await db.message.create({ data: { organizationId: r.organizationId, entityType: "request", entityId: r.id, channel: "internal", authorName: "מערכת · System", text: `הוחזרה לתיקון אל ${creator.name}: ${comment}` } });
    return { to: "creator", name: creator.name };
  }
  if (r.source !== "portal") {
    // staff-entered request whose creator is gone: the supplier's internal owner takes it over (the supplier never sent it)
    const owner = r.supplier.ownerId ? await db.user.findUnique({ where: { id: r.supplier.ownerId } }) : null;
    if (owner) await notify([owner.id], { kind: "approval", title: `${r.number} הוחזרה לתיקון · ${r.supplier.name}`, titleEn: `${r.number} was returned for changes · ${r.supplier.name}`, body: comment, link: `/payments/${r.id}` });
    return { to: "creator", name: owner?.name ?? "—" };
  }
  await tellSupplier(r.id, `נדרש תיקון בדרישה ${r.number}`, `הערת החברה: ${comment}`);
  return { to: "supplier", name: r.supplier.name };
}

/** Message to the supplier: email + portal thread, in the supplier's words (Hebrew + English), linking to the request. */
export async function tellSupplier(requestId: string, subject: string, body: string) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId }, include: { supplier: true } });
  const kind = /אושרה|approved/i.test(subject) ? "approved" : /תיקון|change|fix/i.test(subject) ? "changes" : /נדחתה|reject/i.test(subject) ? "rejected" : null;
  // a staff-entered request returned for changes goes back to the staff member who entered it, not to the supplier
  if (kind === "changes" && r.source !== "portal") return;
  if (kind) {
    const comment = kind === "approved" ? "" : body.replace(/^\s*(נימוק|הערת החברה|reason|comment)\s*:\s*/i, "");
    const t = requestUpdateText(kind, r, comment);
    await db.message.create({ data: { organizationId: r.organizationId, entityType: "request", entityId: r.id, channel: "supplier", authorName: "מערכת · System", text: `${t.body.he}\n${t.body.en}` } });
    await mailRequestUpdate(r.id, kind, comment);
    return;
  }
  await db.message.create({ data: { organizationId: r.organizationId, entityType: "request", entityId: r.id, channel: "supplier", authorName: "מערכת · System", text: `${subject}. ${body}` } });
  if (r.supplier.email) await sendMail(r.organizationId, r.supplier.email, subject, `<p>${esc(body)}</p>${btn(requestLink(r.id), "לצפייה בפורטל · View in the portal")}`, "supplier");
}

/** Budget usage is consumed on submission and released if the request is rejected / returned / cancelled (credit notes never consume). */
export async function consumeBudget(requestId: string) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId } });
  if (r.budgetId && r.kind !== "credit") await db.supplierBudget.update({ where: { id: r.budgetId }, data: { used: { increment: r.amountBeforeVat } } });
}
export async function releaseBudget(requestId: string) {
  const r = await db.paymentRequest.findUniqueOrThrow({ where: { id: requestId } });
  if (r.budgetId && r.kind !== "credit") {
    const b = await db.supplierBudget.findUnique({ where: { id: r.budgetId } });
    if (b) await db.supplierBudget.update({ where: { id: b.id }, data: { used: Math.max(0, b.used - r.amountBeforeVat) } });
  }
}

/** Segregation of duties: whoever approved a request may not mark it paid (enforced on the server). */
export async function assertSeparation(requestId: string, userId: string) {
  const s = await db.approvalStep.findFirst({ where: { requestId, decidedById: userId, decision: "approved" } });
  if (s) throw new Error("הפרדת סמכויות: מי שאישר את הדרישה אינו יכול לסמן אותה כשולמה · Segregation of duties: the approver cannot mark this as paid");
}

/** Due date = end of the invoice month + payment terms (שוטף+N). */
export function dueDateFor(invoiceDate: Date, terms: number) {
  const eom = new Date(invoiceDate.getFullYear(), invoiceDate.getMonth() + 1, 0);
  return new Date(eom.getTime() + terms * 86400000);
}

/** Withholding: supplier rate while the certificate is valid; an expired certificate jumps to the full rate (30%). */
export function withholdingFor(s: Supplier, amountBeforeVat: number) {
  if (s.entityType === "foreign") return amountBeforeVat * (s.withholdingRate || 0) / 100;
  const expired = s.withholdingUntil && s.withholdingUntil < new Date();
  const rate = expired ? 30 : s.withholdingRate || 0;
  return Math.round(amountBeforeVat * rate) / 100;
}

export type { Flag };
