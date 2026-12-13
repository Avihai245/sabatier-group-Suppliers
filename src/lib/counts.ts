import "server-only";
import { db } from "./db";
import { can, canEdit, type Ctx } from "./auth";

/** Approval steps where it is actually this user's turn: pending, assigned to them (or their role when unassigned),
 * and the earliest pending step of its request. Later steps of the same chain wait and are not counted. */
export async function myTurnSteps(ctx: Ctx) {
  return filterMyTurn(await db.approvalStep.findMany({
    where: myStepsWhere(ctx),
    include: { request: { include: { supplier: true } } },
    orderBy: { slaDueAt: "asc" },
  }));
}

/** Count only (sidebar badge): same rule without loading requests and suppliers. */
export async function myTurnCount(ctx: Ctx) {
  return (await filterMyTurn(await db.approvalStep.findMany({ where: myStepsWhere(ctx), select: { requestId: true, order: true } }))).length;
}

/** Of the given requests, those where it is this user's turn to approve now. */
export async function myTurnRequestIds(ctx: Ctx, requestIds: string[]) {
  if (!requestIds.length) return new Set<string>();
  const steps = await filterMyTurn(await db.approvalStep.findMany({ where: { ...myStepsWhere(ctx), requestId: { in: requestIds } }, select: { requestId: true, order: true } }));
  return new Set(steps.map((s) => s.requestId));
}

function myStepsWhere(ctx: Ctx) {
  const mineWhere = { OR: [{ approverId: ctx.user.id }, ...(ctx.role === "admin" ? [] : [{ approverRole: ctx.role, approverId: null }])] };
  return { decision: "pending", request: { organizationId: ctx.org.id, status: { in: ["manager", "finance"] } }, ...mineWhere };
}

async function filterMyTurn<T extends { requestId: string; order: number }>(steps: T[]): Promise<T[]> {
  if (!steps.length) return steps;
  const firsts = await db.approvalStep.groupBy({ by: ["requestId"], where: { decision: "pending", requestId: { in: steps.map((s) => s.requestId) } }, _min: { order: true } });
  const first = new Map(firsts.map((f) => [f.requestId, f._min.order]));
  return steps.filter((s) => first.get(s.requestId) === s.order);
}


/** Badge counts for the sidebar and dashboard header. */
export async function navCounts(ctx: Ctx) {
  const org = ctx.org.id;
  const soon = new Date(Date.now() + 30 * 86400000);
  const [myApprovals, exceptions, pendingSuppliers, contractsPending, docsExpiring, openRequests, finance, receiptsMissing, unassignedCampaigns, unread] = await Promise.all([
    myTurnCount(ctx),
    (() => {
      // only exceptions this user can decide (same rule as the dashboard): bank changes need verifyBank
      const exTypes = [...(canEdit(ctx, "exceptions") ? [{ type: { not: "bank_change" } }] : []), ...(can(ctx, "verifyBank") ? [{ type: "bank_change" }] : [])];
      return exTypes.length ? db.exception.count({ where: { organizationId: org, status: "open", OR: exTypes } }) : Promise.resolve(0);
    })(),
    db.supplier.count({ where: { organizationId: org, status: "review" } }),
    db.contract.count({ where: { organizationId: org, status: { in: ["pending_company", "pending_supplier"] } } }),
    db.document.count({ where: { organizationId: org, required: true, validUntil: { lte: soon } } }),
    db.paymentRequest.count({ where: { organizationId: org, status: { in: ["submitted", "review", "manager", "finance", "changes", "exception"] } } }),
    db.paymentRequest.count({ where: { organizationId: org, kind: "invoice", status: { in: ["approved", "scheduled", "failed"] } } }),
    db.payment.count({ where: { organizationId: org, status: "paid", receiptStatus: "missing" } }),
    db.campaign.count({ where: { organizationId: org, clientId: null } }),
    db.notification.count({ where: { userId: ctx.user.id, read: false } }),
  ]);
  return { myApprovals, exceptions, pendingSuppliers, contractsPending, docsExpiring, openRequests, finance, receiptsMissing, unassignedCampaigns, unread } as Record<string, number>;
}
