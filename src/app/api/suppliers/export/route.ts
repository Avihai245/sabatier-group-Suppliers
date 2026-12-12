import { NextResponse } from "next/server";
import { getCtx, canView, can, sees } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { SUPPLIER_STATUS, ENTITY_TYPES, catLabel, deptLabel, label, pair } from "@/lib/status";
import { listWhere, supplierHealth, HEALTH_META, VIEWS } from "@/app/(app)/suppliers/_lib/server";

const esc = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s; // spreadsheet formula injection: supplier names come from a public form
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// CSV export of suppliers: selected ids (?ids=a,b) or the current list filters (?view=&cat=&q=&owner=).
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("unauthorized", { status: 401 });
  if (!canView(ctx, "suppliers") || !can(ctx, "export")) return new NextResponse("forbidden", { status: 403 });
  const { locale } = await getI18n();
  const u = new URL(req.url);
  const ids = (u.searchParams.get("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const view = u.searchParams.get("view") ?? "all";
  const where = ids.length
    ? { organizationId: ctx.org.id, id: { in: ids } }
    : listWhere(ctx.org.id, { view: VIEWS.some((v) => v.key === view) ? view : "all", cat: u.searchParams.get("cat") ?? "", q: u.searchParams.get("q") ?? "", owner: u.searchParams.get("owner") ?? "" });
  const [sups, users, paid] = await Promise.all([
    db.supplier.findMany({ where, include: { documents: true, bankAccounts: true }, orderBy: { number: "asc" } }),
    db.user.findMany({ where: { organizationId: ctx.org.id }, select: { id: true, name: true } }),
    db.paymentRequest.groupBy({ by: ["supplierId"], where: { organizationId: ctx.org.id, status: "paid" }, _sum: { total: true }, _max: { paidAt: true } }),
  ]);
  const owner = new Map(users.map((x) => [x.id, x.name]));
  const pm = new Map(paid.map((p) => [p.supplierId, p]));
  const bank = sees(ctx, "bank");
  const head = ["number", "name", "legalId", "entityType", "category", "department", "status", "health", "owner", "email", "phone", "contactName", "address", "currency", "paymentTerms", "withholdingRate", "totalPaid", "lastPayment", "bank", "branch", "account", "holder", "bankStatus", "since"];
  const lines = [head.join(",")];
  for (const s of sups) {
    const h = supplierHealth(s);
    const b = s.bankAccounts.find((x) => x.status === "active") ?? s.bankAccounts.find((x) => x.status === "pending");
    const p = pm.get(s.id);
    lines.push([
      s.number, s.name, s.legalId, pair(ENTITY_TYPES, s.entityType, locale), catLabel(s.category, locale), deptLabel(s.department, locale),
      label(SUPPLIER_STATUS, s.status, locale), locale === "en" ? HEALTH_META[h.level].en : HEALTH_META[h.level].he, s.ownerId ? owner.get(s.ownerId) : "",
      s.email, s.phone, s.contactName, s.address, s.currency, s.paymentTerms, s.withholdingRate, p?._sum.total ?? 0, p?._max.paidAt?.toISOString().slice(0, 10) ?? "",
      b?.bankName ?? "", b?.branch ?? "", b ? (bank ? b.iban || b.accountNumber : "****" + b.accountNumber.slice(-4)) : "", b?.holderName ?? "", b?.status ?? "", s.since?.toISOString().slice(0, 10) ?? "",
    ].map(esc).join(","));
  }
  await audit(ctx, { action: "supplier.exported", entityType: "Supplier", entityLabel: `CSV · ${sups.length}`, after: { count: sups.length, ids: ids.length ? ids.length : undefined, view } });
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="suppliers-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
