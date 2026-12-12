import "server-only";
import { db } from "./db";
import { clientIp, type Ctx } from "./auth";

type AuditInput = {
  action: string; entityType: string; entityId?: string | null; entityLabel?: string | null;
  before?: unknown; after?: unknown; source?: "UI" | "API" | "system" | "portal";
  actorName?: string; actorId?: string | null; orgId?: string;
};

const str = (v: unknown) => (v === undefined || v === null ? null : typeof v === "string" ? v : JSON.stringify(v));

/** Append-only audit trail: who, what, when, previous and new value, IP, source. */
export async function audit(ctx: Ctx | null, a: AuditInput, client: Pick<typeof db, "auditEvent"> = db) {
  const orgId = a.orgId ?? ctx?.org.id;
  if (!orgId) return;
  let ip: string | null = null;
  try { ip = await clientIp(); } catch { ip = null; }
  await client.auditEvent.create({
    data: {
      organizationId: orgId,
      actorId: a.actorId ?? ctx?.user.id ?? null,
      actorName: a.actorName ?? ctx?.user.name ?? "system",
      action: a.action, entityType: a.entityType, entityId: a.entityId ?? null, entityLabel: a.entityLabel ?? null,
      before: str(a.before), after: str(a.after), ip, source: a.source ?? (ctx ? "UI" : "system"),
    },
  });
}

/** Return only the keys that changed between two objects (for compact audit rows). */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    const x = before[k], y = after[k];
    const xs = x instanceof Date ? x.toISOString() : x, ys = y instanceof Date ? (y as Date).toISOString() : y;
    if (JSON.stringify(xs) !== JSON.stringify(ys)) { b[k] = xs; a[k] = ys; }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}
