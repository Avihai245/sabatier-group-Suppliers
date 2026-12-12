import { NextResponse } from "next/server";
import { getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { progressPdf } from "@/lib/contracts";

// The contract as it stands right now, for signed-in users with access to the contracts screen:
// the source document + the fields of everyone who signed so far, or the final signed PDF once completed.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("unauthorized", { status: 401 });
  if (ctx.screens.contracts === "none") return new NextResponse("forbidden", { status: 403 });
  const c = await db.contract.findFirst({ where: { id, organizationId: ctx.org.id }, select: { id: true, number: true, finalPdfPath: true } });
  if (!c) return new NextResponse("not found", { status: 404 });
  const buf = await progressPdf(c.id);
  const dl = new URL(req.url).searchParams.has("download");
  return new NextResponse(new Uint8Array(buf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${c.number}${c.finalPdfPath ? "-signed" : ""}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
