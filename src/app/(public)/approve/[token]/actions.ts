"use server";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { run, str, type ActionResult } from "@/lib/action";
import { decide, type Decision } from "@/lib/engine/approval";
import { emitWebhook } from "@/lib/webhooks";
import { bi } from "@/lib/payops";
import { resolveToken } from "./lib";

/** Decide from the one-time email link. The token is cleared after use so the link cannot be replayed. */
export async function emailDecideAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { L, locale } = await getI18n();
  const res = await run(async () => {
    const t = await resolveToken(str(fd, "token"));
    if (t.state !== "ok") return { ok: false, error: L("הקישור אינו תקף עוד", "This link is no longer valid") };
    const decision = str(fd, "decision") as Decision;
    const comment = str(fd, "comment");
    if (!["approved", "rejected", "changes"].includes(decision)) throw new Error("bad decision");
    if (decision !== "approved" && !comment) return { ok: false, error: L("נימוק נדרש", "A reason is required"), fieldErrors: { comment: L("נימוק נדרש", "A reason is required") } };
    const out = await decide(null, t.r.id, decision, comment ? `${comment} (${L("מהמייל", "via email")})` : L("אושר מהמייל", "Approved via email"), { viaEmailUserId: t.step.approverId! });
    await db.approvalStep.update({ where: { id: t.step.id }, data: { emailToken: null } });
    if (out === "approved") await emitWebhook(t.r.organizationId, "payment_request.approved", { requestId: t.r.id, number: t.r.number, total: t.r.total, currency: t.r.currency, supplier: t.r.supplier.number, via: "email" });
    return { ok: true, redirect: `/approve/${encodeURIComponent(str(fd, "token"))}?done=${out}&n=${encodeURIComponent(t.r.number)}` };
  });
  if (!res.ok && res.error) res.error = bi(res.error, locale);
  return res;
}
