import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readStored } from "@/lib/files";
import { resolveToken } from "../lib";

// The one-time approval link also grants read access to that request's invoice (only while the link is live).
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await resolveToken(token);
  if (t.state !== "ok") return new NextResponse("link expired or used", { status: 410 });
  const doc = await db.document.findFirst({ where: { paymentRequestId: t.r.id, organizationId: t.r.organizationId, type: "invoice" }, orderBy: { createdAt: "desc" } });
  if (!doc) return new NextResponse("not found", { status: 404 });
  const buf = await readStored(doc.filePath);
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": doc.mime || "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`, "Cache-Control": "private, no-store" } });
}
