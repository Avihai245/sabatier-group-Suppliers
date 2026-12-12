import { NextResponse } from "next/server";
import { getCtx, sees } from "@/lib/auth";
import { db } from "@/lib/db";
import { readStored, downloadName } from "@/lib/files";
import { getPortalSupplier, portalOpen } from "@/lib/portal";

// Documents are never public: served only to a signed-in user of the same org (tax/bank docs need the
// matching sensitive permission), or to the supplier who owns the document via their portal session.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await db.document.findUnique({ where: { id } });
  if (!doc) return new NextResponse("not found", { status: 404 });
  const ctx = await getCtx();
  let allowed = false;
  if (ctx && ctx.org.id === doc.organizationId) {
    // deny by default: each document type needs a screen that shows it, and sensitive types need the matching permission
    const scr = ctx.screens;
    const any = (...k: (keyof typeof scr)[]) => k.some((x) => scr[x] !== "none");
    if (doc.type === "bank_ownership") allowed = sees(ctx, "bank") && any("suppliers", "finance", "exceptions", "documents");
    else if (["withholding", "books", "w8"].includes(doc.type)) allowed = sees(ctx, "tax") && any("documents", "suppliers", "finance");
    else if (doc.type === "contract") allowed = any("contracts");
    else if (["invoice", "receipt", "tax_invoice_receipt", "proof"].includes(doc.type)) allowed = any("payments", "finance", "receipts", "approvals");
    else allowed = any("documents", "suppliers");
  } else {
    const sup = await getPortalSupplier();
    if (sup && portalOpen(sup) && doc.supplierId === sup.id) allowed = true;
  }
  if (!allowed) return new NextResponse("forbidden", { status: 403 });
  const buf = await readStored(doc.filePath);
  const dl = new URL(req.url).searchParams.has("download");
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": doc.mime || "application/octet-stream",
      "Content-Disposition": `${dl ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(downloadName(doc.name, doc.mime || ""))}`,
      "Cache-Control": "private, no-store",
    },
  });
}
