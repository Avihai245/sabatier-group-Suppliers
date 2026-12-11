import "server-only";
import { db } from "./db";
import type { Ctx } from "./auth";

/** Approval steps where it is actually this user's turn: pending, assigned to them (or their role when unassigned),
 * and the earliest pending step of its request. Later steps of the same chain wait and are not counted. */
export async function myTurnSteps(ctx: Ctx) {
  const mineWhere = { OR: [{ approverId: ctx.user.id }, ...(ctx.role === "admin" ? [] : [{ approverRole: ctx.role, approverId: null }])] };
  const steps = await db.approvalStep.findMany({
    where: { decision: "pending", request: { organizationId: ctx.org.id, status: { in: ["manager", "finance"] } }, ...mineWhere },
    include: { request: { include: { supplier: true } } },
    orderBy: { slaDueAt: "asc" },
  });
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
    myTurnSteps(ctx).then((s) => s.length),
    db.exception.count({ where: { organizationId: org, status: "open" } }),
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
