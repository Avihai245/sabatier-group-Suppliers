import { NextResponse } from "next/server";
import { signatureByToken, progressPdf } from "@/lib/contracts";
import { isSignVerified } from "@/lib/signing";
import { readStored } from "@/lib/files";

// Contract PDF for the holder of a signing link — only after email-OTP verification (short-lived cookie):
// the document to sign while the signature is pending, or the final signed PDF once every party signed.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sig = await signatureByToken(token);
  if (!sig) return new NextResponse("not found", { status: 404 });
  if (!(await isSignVerified(sig))) return new NextResponse("verification required", { status: 403 });
  const c = sig.contract;
  const completed = !!c.finalPdfPath && ["active", "renew", "expired"].includes(c.status);
  const pending = sig.status === "pending" && ["pending_supplier", "pending_company"].includes(c.status);
  if (!completed && !pending) return new NextResponse("not available", { status: 403 });
  // pending: the source document + whatever earlier signers already filled in and signed
  const buf = completed ? await readStored(c.finalPdfPath!) : await progressPdf(c.id);
  const dl = new URL(req.url).searchParams.has("download");
  const fname = `${c.number}${completed ? "-signed" : ""}.pdf`;
  return new NextResponse(new Uint8Array(buf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${fname}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
