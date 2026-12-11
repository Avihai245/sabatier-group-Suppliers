// Server-side filtering for the payment requests table and its CSV export (same params → same rows).
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth";

export type ListParams = { view?: string; status?: string; dept?: string; cur?: string; sup?: string; month?: string; q?: string; sort?: string; n?: string; ids?: string };

export const VIEWS = ["all", "pending", "mine", "ready", "overdue", "flagged", "changes", "paid", "closed"] as const;
export type View = (typeof VIEWS)[number];

const OVERDUE_STATUSES = ["submitted", "review", "manager", "finance", "approved", "scheduled", "failed", "exception", "hold"];

/** Request ids whose CURRENT (first pending) approval step is assigned to this user (or to their role, unassigned). */
export async function waitingOnMe(ctx: Ctx) {
  const steps = await db.approvalStep.findMany({
    where: { decision: "pending", request: { organizationId: ctx.org.id, status: { in: ["manager", "finance"] } } },
    select: { requestId: true, order: true, approverId: true, approverRole: true },
    orderBy: { order: "asc" },
  });
  const first = new Map<string, (typeof steps)[number]>();
  for (const s of steps) if (!first.has(s.requestId)) first.set(s.requestId, s);
  return [...first.values()].filter((s) => s.approverId === ctx.user.id || (!s.approverId && s.approverRole === ctx.role)).map((s) => s.requestId);
}

export async function viewWhere(ctx: Ctx, view: string, mine?: string[]): Promise<Prisma.PaymentRequestWhereInput> {
  const now = new Date();
  switch (view) {
    case "pending": return { status: { in: ["submitted", "review", "manager", "finance"] } };
    case "mine": return { id: { in: mine ?? (await waitingOnMe(ctx)) } };
    case "ready": return { status: { in: ["approved", "scheduled"] } };
    case "overdue": return { status: { in: OVERDUE_STATUSES }, dueDate: { lt: now } };
    case "flagged": {
      const ex = await db.exception.findMany({ where: { organizationId: ctx.org.id, status: "open", requestId: { not: null } }, select: { requestId: true } });
      return { OR: [{ status: "exception" }, { flags: { contains: '"block"' } }, { id: { in: ex.map((e) => e.requestId!) } }] };
    }
    case "changes": return { status: "changes" };
    case "paid": return { status: "paid" };
    case "closed": return { status: { in: ["rejected", "cancelled", "credited"] } };
    default: return {};
  }
}

export async function buildWhere(ctx: Ctx, p: ListParams, mine?: string[]): Promise<Prisma.PaymentRequestWhereInput> {
  const and: Prisma.PaymentRequestWhereInput[] = [{ organizationId: ctx.org.id }, await viewWhere(ctx, p.view ?? "all", mine)];
  if (p.status) and.push({ status: p.status });
  if (p.dept) and.push({ department: p.dept });
  if (p.cur) and.push({ currency: p.cur });
  if (p.sup) and.push({ supplierId: p.sup });
  if (p.month) and.push({ billingMonth: p.month });
  if (p.ids) and.push({ id: { in: p.ids.split(",").filter(Boolean) } });
  const q = p.q?.trim();
  if (q) and.push({ OR: [{ number: { contains: q } }, { invoiceNumber: { contains: q } }, { description: { contains: q } }, { supplier: { name: { contains: q } } }, { supplier: { number: { contains: q } } }] });
  return { AND: and };
}

export function orderBy(sort?: string): Prisma.PaymentRequestOrderByWithRelationInput[] {
  switch (sort) {
    case "oldest": return [{ submittedAt: "asc" }, { createdAt: "asc" }];
    case "amount_desc": return [{ total: "desc" }];
    case "amount_asc": return [{ total: "asc" }];
    case "due": return [{ dueDate: "asc" }];
    default: return [{ submittedAt: "desc" }, { createdAt: "desc" }];
  }
}

/** Approver name of the current pending step per request. */
export async function currentApprovers(ids: string[]) {
  const steps = await db.approvalStep.findMany({ where: { requestId: { in: ids }, decision: "pending" }, orderBy: { order: "asc" } });
  const m = new Map<string, (typeof steps)[number]>();
  for (const s of steps) if (!m.has(s.requestId)) m.set(s.requestId, s);
  return m;
}
