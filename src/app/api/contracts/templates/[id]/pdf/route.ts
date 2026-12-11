import { NextResponse } from "next/server";
import { getCtx, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { templatePreviewPdf } from "@/lib/contracts";

// Template preview for the signature-field editor (uploaded base PDF, or the body rendered with sample data).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("unauthorized", { status: 401 });
  if (!canView(ctx, "contracts")) return new NextResponse("forbidden", { status: 403 });
  const { id } = await params;
  const t = await db.contractTemplate.findFirst({ where: { id, organizationId: ctx.org.id } });
  if (!t) return new NextResponse("not found", { status: 404 });
  const buf = await templatePreviewPdf(t, ctx.org);
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${t.code}.pdf"`, "Cache-Control": "private, no-store" } });
}
