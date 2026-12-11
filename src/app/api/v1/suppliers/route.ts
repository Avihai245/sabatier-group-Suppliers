// Read-only supplier list for API consumers (no bank details are ever exposed here).
import { db } from "@/lib/db";
import { apiKeyFrom, unauthorized, json } from "@/lib/integrations";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const key = await apiKeyFrom(req);
  if (!key) return unauthorized();
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  const rows = await db.supplier.findMany({ where: { organizationId: key.organizationId, ...(status ? { status } : {}) }, orderBy: { number: "asc" }, take: limit });
  return json({
    data: rows.map((s) => ({ id: s.id, number: s.number, name: s.name, legal_id: s.legalId, entity_type: s.entityType, category: s.category, department: s.department, status: s.status, currency: s.currency, payment_terms: s.paymentTerms, email: s.email, phone: s.phone, created_at: s.createdAt, updated_at: s.updatedAt })),
    count: rows.length,
  });
}
