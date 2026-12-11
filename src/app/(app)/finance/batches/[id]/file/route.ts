import { NextResponse } from "next/server";
import { getCtx, can, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { masavText, swiftText, cp862 } from "@/lib/bankfiles";
import { loadBatchFull, bankLines, head } from "../../data";

// GET ?type=masav|swift[&preview=1] — bank transfer file for the batch. A real download marks the batch exported.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("unauthorized", { status: 401 });
  if (!canView(ctx, "finance") || !can(ctx, "batch")) return new NextResponse("forbidden", { status: 403 });
  const { id } = await params;
  const full = await loadBatchFull(ctx, id);
  if (!full) return new NextResponse("not found", { status: 404 });
  const u = new URL(req.url);
  const type = u.searchParams.get("type") === "swift" ? "swift" : "masav";
  const preview = u.searchParams.has("preview");
  const lines = bankLines(full, type === "swift" ? "USD" : "ILS");
  if (!lines.length) return new NextResponse(type === "swift" ? "no USD transfers in this batch" : "no ILS transfers in this batch", { status: 404 });
  const missing = lines.filter((l) => !l.account);
  if (missing.length) return new NextResponse(`missing verified bank account: ${missing.map((m) => m.requestNumber).join(", ")}`, { status: 409 });
  const text = type === "swift" ? swiftText(head(ctx, full, true, "USD"), lines) : masavText(head(ctx, full, false, "ILS"), lines);
  if (preview) return new NextResponse(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (full.b.status === "draft" || full.b.status === "exported") {
    await db.paymentBatch.update({ where: { id: full.b.id }, data: { status: full.b.status === "draft" ? "exported" : full.b.status, exportedAt: new Date() } });
    await audit(ctx, { action: "batch.exported", entityType: "PaymentBatch", entityId: full.b.id, entityLabel: full.b.number, after: { type, transfers: lines.length, total: lines.reduce((a, l) => a + l.amount, 0) } });
  }
  const body = type === "swift" ? Buffer.from(text, "ascii") : cp862(text);
  const name = `${full.b.number}-${type === "swift" ? "MT103.txt" : "MASAV.msv"}`;
  return new NextResponse(new Uint8Array(body), { headers: { "Content-Type": type === "swift" ? "text/plain; charset=us-ascii" : "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
