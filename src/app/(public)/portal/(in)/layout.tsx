import { db } from "@/lib/db";
import { initials } from "@/lib/format";
import { PortalShell } from "../_components/PortalShell";
import { portalCtx, orgName, docState, CERT_EXCLUDE } from "../_lib/ctx";

export const metadata = { title: "Payrail · פורטל ספקים · Supplier portal" };

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { sup, org, locale, actor } = await portalCtx();
  const [changes, missingReceipts, docs, sigs, docReqs, pendingBank] = await Promise.all([
    db.paymentRequest.count({ where: { supplierId: sup.id, status: "changes", source: "portal" } }), // staff-entered requests go back to staff
    db.payment.count({ where: { request: { supplierId: sup.id }, status: "paid", receiptStatus: "missing" } }),
    db.document.findMany({ where: { supplierId: sup.id, required: true, type: { notIn: CERT_EXCLUDE } }, select: { status: true, validUntil: true } }),
    db.signature.count({ where: { signerRole: "supplier", status: "pending", contract: { supplierId: sup.id, status: "pending_supplier" } } }),
    db.documentRequest.count({ where: { supplierId: sup.id, status: "pending" } }),
    db.bankAccount.count({ where: { supplierId: sup.id, status: "pending" } }),
  ]);
  const docIssues = docs.filter((d) => ["expired", "expiring"].includes(docState(d))).length + sigs + docReqs;
  const name = orgName(org, locale);
  return (
    <PortalShell org={{ name, brand: org.brandColor, initials: initials(org.nameEn || name) }} supplier={{ name: sup.name, number: sup.number, actor }} badges={{ requests: changes, payments: missingReceipts, documents: docIssues, bank: pendingBank }}>
      {children}
    </PortalShell>
  );
}
