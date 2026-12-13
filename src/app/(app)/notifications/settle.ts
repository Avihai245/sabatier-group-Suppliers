// A notification that asked the user to do something is done once the task is done elsewhere: the approval was
// decided, the exception closed, the contract signed, the payment made. Those stop counting as unread.
import "server-only";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { myTurnRequestIds } from "@/lib/counts";

const PAST_APPROVAL = new Set(["approved", "scheduled", "paid", "rejected", "cancelled", "credited", "failed"]);
const STILL_TO_PAY = new Set(["approved", "scheduled"]);

const idOf = (link: string, base: string) => link.match(new RegExp(`^/${base}/([a-z0-9]+)(?:[?#].*)?$`))?.[1] ?? null;

export async function settleNotifications(ctx: Ctx) {
  const open = await db.notification.findMany({
    where: { userId: ctx.user.id, read: false, kind: { in: ["approval", "ready", "exception", "contract"] }, link: { not: null } },
    select: { id: true, kind: true, link: true, title: true, createdAt: true },
    take: 200,
  });
  if (!open.length) return;
  const O = ctx.org.id;
  const reqIds = new Set<string>(), exIds = new Set<string>(), conIds = new Set<string>(), payNos = new Set<string>();
  for (const n of open) {
    const link = n.link!;
    if (n.kind === "approval" || n.kind === "ready") {
      const r = idOf(link, "payments");
      if (r) reqIds.add(r);
      else if (link.startsWith("/finance")) { const no = n.title.match(/PAY-\d{4}-\d+/)?.[0]; if (no) payNos.add(no); }
    } else if (n.kind === "exception") { const e = idOf(link, "exceptions"); if (e) exIds.add(e); }
    else if (n.kind === "contract") { const c = idOf(link, "contracts"); if (c) conIds.add(c); }
  }
  const [mine, steps, reqs, ready, exs, sigs] = await Promise.all([
    myTurnRequestIds(ctx, [...reqIds]),
    reqIds.size ? db.approvalStep.findMany({ where: { requestId: { in: [...reqIds] }, OR: [{ approverId: ctx.user.id }, { decidedById: ctx.user.id }] }, select: { requestId: true, decidedById: true, decidedAt: true } }) : [],
    reqIds.size ? db.paymentRequest.findMany({ where: { id: { in: [...reqIds] }, organizationId: O }, select: { id: true, status: true } }) : [],
    payNos.size ? db.paymentRequest.findMany({ where: { number: { in: [...payNos] }, organizationId: O }, select: { number: true, status: true } }) : [],
    exIds.size ? db.exception.findMany({ where: { id: { in: [...exIds] }, organizationId: O }, select: { id: true, status: true } }) : [],
    conIds.size ? db.signature.findMany({ where: { contractId: { in: [...conIds] }, userId: ctx.user.id, status: { not: "pending" } }, select: { contractId: true, signedAt: true, createdAt: true } }) : [],
  ]);
  const status = new Map(reqs.map((r) => [r.id, r.status]));
  const readyStatus = new Map(ready.map((r) => [r.number, r.status]));
  const exStatus = new Map(exs.map((e) => [e.id, e.status]));

  const stale: string[] = [];
  for (const n of open) {
    const link = n.link!;
    if (n.kind === "approval" || n.kind === "ready") {
      const r = idOf(link, "payments");
      if (r) {
        // only notifications about the user's own step on the request: done once decided (by them or the chain moving on)
        // "returned to you for changes": done once the request left "changes" (resubmitted, cancelled…)
        if (/הוחזרה אליך לתיקון/.test(n.title)) { const st = status.get(r); if (st && st !== "changes") stale.push(n.id); continue; }
        const own = steps.filter((s) => s.requestId === r);
        if (mine.has(r)) continue;
        // "awaiting your approval" for a request where this user holds no step (chain rebuilt, delegated): nothing to do
        if (!own.length) { if (/ממתינה לאישורך/.test(n.title)) stale.push(n.id); continue; }
        const decidedAfter = own.some((s) => s.decidedById === ctx.user.id && s.decidedAt && s.decidedAt > n.createdAt);
        if (decidedAfter || PAST_APPROVAL.has(status.get(r) ?? "")) stale.push(n.id);
      } else if (link.startsWith("/finance")) {
        const no = n.title.match(/PAY-\d{4}-\d+/)?.[0];
        const st = no ? readyStatus.get(no) : undefined;
        if (st && !STILL_TO_PAY.has(st)) stale.push(n.id);
      }
    } else if (n.kind === "exception") {
      const e = idOf(link, "exceptions");
      if (e && exStatus.get(e) === "closed") stale.push(n.id);
    } else if (n.kind === "contract") {
      const c = idOf(link, "contracts");
      // "awaiting your signature": done once the user signed (or declined) after it was sent
      if (c && sigs.some((s) => s.contractId === c && (s.signedAt ?? s.createdAt) > n.createdAt)) stale.push(n.id);
    }
  }
  if (stale.length) await db.notification.updateMany({ where: { id: { in: stale }, userId: ctx.user.id }, data: { read: true } });
}
