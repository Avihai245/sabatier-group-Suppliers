// Read-only payment requests for API consumers. Filter: ?status=approved,paid  &month=YYYY-MM  &limit=
import { db } from "@/lib/db";
import { apiKeyFrom, unauthorized, json } from "@/lib/integrations";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const key = await apiKeyFrom(req);
  if (!key) return unauthorized();
  const url = new URL(req.url);
  const statuses = (url.searchParams.get("status") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const month = url.searchParams.get("month");
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  const rows = await db.paymentRequest.findMany({
    where: { organizationId: key.organizationId, ...(statuses.length ? { status: { in: statuses } } : {}), ...(month ? { billingMonth: month } : {}) },
    include: { supplier: { select: { number: true, name: true } } }, orderBy: { createdAt: "desc" }, take: limit,
  });
  return json({
    data: rows.map((r) => ({ id: r.id, number: r.number, kind: r.kind, status: r.status, supplier: { number: r.supplier.number, name: r.supplier.name }, invoice_number: r.invoiceNumber, invoice_date: r.invoiceDate, billing_month: r.billingMonth, amount_before_vat: r.amountBeforeVat, vat: r.vatAmount, total: r.total, currency: r.currency, withholding: r.withholding, net_amount: r.netAmount, due_date: r.dueDate, submitted_at: r.submittedAt, approved_at: r.approvedAt, paid_at: r.paidAt })),
    count: rows.length,
  });
}
