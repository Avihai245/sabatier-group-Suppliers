import { NextResponse } from "next/server";
import { getCtx, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";

// Global search across the entities the user is allowed to see (hidden screens never appear in results).
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json([], { status: 401 });
  const { L } = await getI18n();
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json([]);
  const org = ctx.org.id;
  const hits: { kind: string; title: string; meta: string; href: string }[] = [];
  if (canView(ctx, "suppliers")) {
    const s = await db.supplier.findMany({ where: { organizationId: org, OR: [{ name: { contains: q } }, { number: { contains: q } }, { legalId: { contains: q } }, { email: { contains: q } }] }, take: 6 });
    s.forEach((x) => hits.push({ kind: L("ספק", "Supplier"), title: x.name, meta: `${x.number} · ${x.legalId ?? ""}`, href: `/suppliers/${x.id}` }));
  }
  if (canView(ctx, "payments")) {
    const r = await db.paymentRequest.findMany({ where: { organizationId: org, OR: [{ number: { contains: q } }, { invoiceNumber: { contains: q } }, { description: { contains: q } }] }, include: { supplier: true }, take: 6 });
    r.forEach((x) => hits.push({ kind: L("דרישה", "Request"), title: `${x.number} · ${x.supplier.name}`, meta: `${L("חשבונית", "Invoice")} ${x.invoiceNumber} · ${x.total.toLocaleString("en-US")} ${x.currency}`, href: `/payments/${x.id}` }));
  }
  if (canView(ctx, "clients")) {
    const c = await db.client.findMany({ where: { organizationId: org, OR: [{ name: { contains: q } }, { number: { contains: q } }] }, take: 5 });
    c.forEach((x) => hits.push({ kind: L("לקוח", "Client"), title: x.name, meta: x.number, href: `/clients/${x.id}` }));
  }
  if (canView(ctx, "contracts")) {
    const c = await db.contract.findMany({ where: { organizationId: org, OR: [{ number: { contains: q } }, { title: { contains: q } }] }, include: { supplier: true }, take: 4 });
    c.forEach((x) => hits.push({ kind: L("חוזה", "Contract"), title: `${x.number} · ${x.title}`, meta: x.supplier.name, href: `/contracts/${x.id}` }));
  }
  return NextResponse.json(hits.slice(0, 14));
}
