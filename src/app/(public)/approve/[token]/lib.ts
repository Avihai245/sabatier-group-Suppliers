import "server-only";
import { db } from "@/lib/db";

export const LINK_DAYS = 30;

/** Resolve a one-time approve-from-email token to its step and request, with a state for the page. */
export async function resolveToken(t: string) {
  const step = await db.approvalStep.findUnique({ where: { emailToken: t }, include: { request: { include: { supplier: true, organization: true } } } });
  if (!step) return { state: "invalid" as const };
  const r = step.request;
  const first = await db.approvalStep.findFirst({ where: { requestId: r.id, decision: "pending" }, orderBy: { order: "asc" } });
  const start = r.submittedAt ?? r.createdAt;
  if (step.decision !== "pending" || !["manager", "finance"].includes(r.status)) return { state: "used" as const, step, r };
  if (Date.now() - start.getTime() > LINK_DAYS * 86400000) return { state: "expired" as const, step, r };
  if (first?.id !== step.id) return { state: "notyet" as const, step, r };
  if (!step.approverId) return { state: "invalid" as const };
  return { state: "ok" as const, step, r };
}
