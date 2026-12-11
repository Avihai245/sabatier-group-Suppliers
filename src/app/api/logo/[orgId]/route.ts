// Public organization logo (shown on supplier-facing pages: onboarding, portal, signing).
// Serves ONLY the document referenced by Organization.logoPath (a Document id) — nothing else is public.
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readStored } from "@/lib/files";

export async function GET(_: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { logoPath: true } });
  if (!org?.logoPath) return new NextResponse("not found", { status: 404 });
  const doc = await db.document.findFirst({ where: { id: org.logoPath, organizationId: orgId } });
  if (!doc || !doc.mime?.startsWith("image/")) return new NextResponse("not found", { status: 404 });
  const buf = await readStored(doc.filePath);
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": doc.mime, "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
}
