import "server-only";
import { db } from "./db";
import type { Ctx } from "./auth";

/** Badge counts for the sidebar and dashboard header. */
export async function navCounts(ctx: Ctx) {
  const org = ctx.org.id;
  const soon = new Date(Date.now() + 30 * 86400000);
  const [myApprovals, exceptions, pendingSuppliers, contractsPending, docsExpiring, openRequests, finance, receiptsMissing, unassignedCampaigns, unread] = await Promise.all([
    db.approvalStep.count({ where: { decision: "pending", request: { organizationId: org, status: { in: ["manager", "finance"] } }, OR: [{ approverId: ctx.user.id }, ...(ctx.role === "admin" ? [] : [{ approverRole: ctx.role, approverId: null }])] } }),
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
