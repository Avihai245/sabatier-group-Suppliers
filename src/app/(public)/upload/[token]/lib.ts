import "server-only";
import { db } from "@/lib/db";

/** A document-request token works as a supplier-scoped upload key while the supplier still owes documents. */
export async function resolveUpload(t: string) {
  const dr = await db.documentRequest.findUnique({ where: { token: t }, include: { supplier: true } });
  if (!dr || dr.status === "cancelled") return null;
  const org = await db.organization.findUniqueOrThrow({ where: { id: dr.organizationId } });
  const pays = await db.payment.findMany({ where: { organizationId: dr.organizationId, status: "paid", request: { supplierId: dr.supplierId } }, include: { request: true }, orderBy: { paidAt: "desc" }, take: 24 });
  const missing = pays.filter((p) => p.receiptStatus === "missing");
  const open = dr.status === "pending" || missing.length > 0;
  return { dr, org, pays, missing, open };
}
