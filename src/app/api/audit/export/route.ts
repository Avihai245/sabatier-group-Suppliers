// Audit log CSV export for a period (spec §11: read-only, export per period; mass export needs re-auth).
import { NextResponse } from "next/server";
import { getCtx, can, sees, canView, recentlyAuthed } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { auditLabel } from "@/lib/auditLabels";
import { auditWhere } from "@/app/(app)/audit/query";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // CSV formula injection guard
  return `"${safe.replace(/"/g, '""')}"`;
};

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) return NextResponse.json({ error: "mfa required" }, { status: 401 });
  const he = ctx.user.locale !== "en";
  if (!canView(ctx, "audit") || !sees(ctx, "audit") || !can(ctx, "export")) return NextResponse.json({ error: he ? "אין הרשאה לייצוא יומן הביקורת" : "No permission to export the audit log" }, { status: 403 });
  if (!recentlyAuthed(ctx)) return NextResponse.json({ error: he ? "נדרש אימות מחדש לפני ייצוא" : "Re-authentication required before export" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const f = { entity: sp.get("entity") ?? "", user: sp.get("user") ?? "", action: sp.get("action") ?? "", from: sp.get("from") ?? "", to: sp.get("to") ?? "", q: sp.get("q") ?? "" };
  const rows = await db.auditEvent.findMany({ where: auditWhere(ctx, f), orderBy: { createdAt: "asc" }, take: 50000 });
  const lang = he ? "he" : "en";
  const head = ["time", "actor", "action", "action_label", "entity_type", "entity_id", "entity_label", "before", "after", "ip", "source"];
  const lines = [head.join(","), ...rows.map((r) => [r.createdAt.toISOString(), r.actorName, r.action, auditLabel(r.action, lang), r.entityType, r.entityId, r.entityLabel, r.before, r.after, r.ip, r.source].map(cell).join(","))];
  await audit(ctx, { action: "audit.exported", entityType: "AuditEvent", entityLabel: `${f.from || "…"} → ${f.to || "…"}`, after: { rows: rows.length, filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) } });
  const name = `audit-${ctx.org.code}-${f.from || "start"}-${f.to || new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse("﻿" + lines.join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
