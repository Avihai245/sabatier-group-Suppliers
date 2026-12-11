// Audit log filters (shared by the page and the CSV export).
import "server-only";
import type { Prisma } from "@prisma/client";
import { sees, type Ctx } from "@/lib/auth";

export type AuditFilters = { entity?: string; user?: string; action?: string; from?: string; to?: string; q?: string };

export function auditWhere(ctx: Ctx, f: AuditFilters): Prisma.AuditEventWhereInput {
  const and: Prisma.AuditEventWhereInput[] = [{ organizationId: ctx.org.id }, { action: { notIn: ["seed"] } }];
  // without the "full audit log" sensitive grant, a user only sees their own trail
  if (!sees(ctx, "audit")) and.push({ actorId: ctx.user.id });
  if (f.entity) and.push({ entityType: f.entity });
  if (f.user) and.push(f.user === "system" ? { actorId: null } : { actorId: f.user });
  if (f.action) and.push({ action: { startsWith: f.action } });
  const from = f.from ? new Date(`${f.from}T00:00:00`) : null, to = f.to ? new Date(`${f.to}T23:59:59.999`) : null;
  if (from && !isNaN(from.getTime())) and.push({ createdAt: { gte: from } });
  if (to && !isNaN(to.getTime())) and.push({ createdAt: { lte: to } });
  if (f.q?.trim()) {
    const q = f.q.trim();
    and.push({ OR: [{ entityLabel: { contains: q } }, { actorName: { contains: q } }, { action: { contains: q } }, { before: { contains: q } }, { after: { contains: q } }, { ip: { contains: q } }, { entityId: { contains: q } }] });
  }
  return { AND: and };
}

const ENTITY_LINK: Record<string, string> = {
  Supplier: "/suppliers/", PaymentRequest: "/payments/", Contract: "/contracts/", Exception: "/exceptions/", Client: "/clients/", FormTemplate: "/settings/forms/",
};
export function entityHref(type: string, id: string | null) {
  if (type === "User") return "/settings/users";
  if (type === "AutomationRule") return "/settings/workflow?tab=rules";
  if (type === "RoleConfig") return "/settings/roles";
  if (type === "Organization") return "/settings/organization";
  if (type === "Job") return "/settings/jobs";
  if (!id || !ENTITY_LINK[type]) return null;
  return ENTITY_LINK[type] + id;
}
