// Exceptions that only mean something while a request is still open: an overdue payment and a missed approval
// deadline. Once the request is paid, cancelled, rejected or credited there is nothing left to decide, so they close
// on their own, with a note and an audit row.
import "server-only";
import { db } from "../db";
import { audit } from "../audit";

/** Exception types about a request still in progress (approval deadline, overdue payment). */
export const TIMING_TYPES = ["overdue", "sla"];
/** Request statuses that end it: a timing exception on such a request has nothing left to decide. */
export const SETTLED = ["paid", "cancelled", "rejected", "credited"];

const NOTE: Record<string, [string, string]> = {
  paid: ["נסגר אוטומטית — שולם", "Closed automatically — paid"],
  cancelled: ["נסגר אוטומטית — בוטל", "Closed automatically — cancelled"],
  rejected: ["נסגר אוטומטית — נדחה", "Closed automatically — rejected"],
  credited: ["נסגר אוטומטית — קוזז", "Closed automatically — credited"],
};

/** The stored note is "Hebrew · English"; show the part for the reader's language. */
export function autoCloseNote(note: string | null | undefined, locale: "he" | "en") {
  if (!note) return "";
  const [he, en] = note.split(" · ");
  return locale === "en" ? en ?? he : he;
}

/**
 * Close open overdue / approval-deadline exceptions whose request has ended. With requestIds, only those requests
 * (called right after a status change); without, every request of the organization (the daily sweep). Returns how many closed.
 */
export async function closeSettledExceptions(orgId: string, requestIds?: string[]) {
  if (requestIds && !requestIds.length) return 0;
  const open = await db.exception.findMany({
    where: { organizationId: orgId, status: "open", type: { in: TIMING_TYPES }, requestId: requestIds ? { in: requestIds } : { not: null } },
    select: { id: true, number: true, type: true, requestId: true },
  });
  if (!open.length) return 0;
  const reqs = await db.paymentRequest.findMany({ where: { id: { in: [...new Set(open.map((e) => e.requestId!))] }, organizationId: orgId, status: { in: SETTLED } }, select: { id: true, number: true, status: true } });
  const byId = new Map(reqs.map((r) => [r.id, r]));
  let n = 0;
  for (const e of open) {
    const r = byId.get(e.requestId!);
    if (!r) continue;
    const [he, en] = NOTE[r.status] ?? NOTE.paid;
    const note = `${he} · ${en}`;
    // guarded on "open": a person deciding it at the same moment wins, and the row is not closed twice
    const u = await db.exception.updateMany({ where: { id: e.id, status: "open" }, data: { status: "closed", decision: "auto_closed", decisionNote: note, closedAt: new Date(), closedById: null } });
    if (u.count !== 1) continue;
    await audit(null, { orgId, action: "exception.closed", entityType: "Exception", entityId: e.id, entityLabel: e.number, before: { status: "open" }, after: { status: "closed", decision: "auto_closed", note, request: r.number, requestStatus: r.status }, source: "system", actorName: "system" });
    n++;
  }
  return n;
}
