// CSV export of a media-budget month (authorized named users only).
import { getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ym } from "@/lib/format";
import { csvCell } from "@/lib/clients";
import { hasMediaAccess } from "../access";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return new Response("unauthorized", { status: 401 });
  if (!hasMediaAccess(ctx)) return new Response("restricted area", { status: 403 });
  const m = new URL(req.url).searchParams.get("m");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : ym();
  const rows = await db.mediaBudget.findMany({ where: { organizationId: ctx.org.id, month } });
  const clients = await db.client.findMany({ where: { id: { in: rows.map((r) => r.clientId) } } });
  const head = ["client_number", "client", "month", "budget_in_file", "approved", "approved_source", "spent", "spent_source", "utilisation_pct", "remainder", "fee_pct", "fee_amount", "status"];
  const lines = [head.join(",")];
  for (const r of rows) {
    const c = clients.find((x) => x.id === r.clientId);
    const u = r.approved > 0 ? (r.spent / r.approved) * 100 : 0;
    const status = r.spentSource === "pending" ? "pending" : r.spent > r.approved ? "over" : u < 90 ? "partial" : "ok";
    lines.push([c?.number, c?.name, month, c?.mediaBudget, r.approved, r.approvedSource, r.spent, r.spentSource, u.toFixed(1), Math.max(0, r.approved - r.spent), r.feePct, ((r.spent * r.feePct) / 100).toFixed(2), status].map(csvCell).join(","));
  }
  await audit(ctx, { action: "media.exported", entityType: "media_month", entityLabel: month, after: { rows: rows.length } });
  return new Response("﻿" + lines.join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="media-budgets-${month}.csv"` } });
}
