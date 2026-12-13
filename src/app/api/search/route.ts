import { NextResponse } from "next/server";
import { getCtx, canView, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/lib/perms";

// Global search across the entities the user is allowed to see (hidden screens never appear in results).
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json([], { status: 401 });
  const { L, locale } = await getI18n();
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 80) ?? "";
  if (q.length < 2) return NextResponse.json([]);
  const org = ctx.org.id;
  const hits: { kind: string; title: string; meta: string; href: string }[] = [];
  const [suppliers, requests, clients, contracts, campaigns, users] = await Promise.all([
    canView(ctx, "suppliers") ? db.supplier.findMany({ where: { organizationId: org, OR: [{ name: { contains: q } }, { number: { contains: q } }, { legalId: { contains: q } }, { email: { contains: q } }] }, take: 5 }) : [],
    // payment requests by number, invoice number or description
    canView(ctx, "payments") ? db.paymentRequest.findMany({ where: { organizationId: org, OR: [{ number: { contains: q } }, { invoiceNumber: { contains: q } }, { description: { contains: q } }] }, include: { supplier: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 5 }) : [],
    canView(ctx, "clients") ? db.client.findMany({ where: { organizationId: org, OR: [{ name: { contains: q } }, { number: { contains: q } }] }, take: 4 }) : [],
    canView(ctx, "contracts") ? db.contract.findMany({ where: { organizationId: org, OR: [{ number: { contains: q } }, { title: { contains: q } }] }, include: { supplier: { select: { name: true } } }, take: 4 }) : [],
    canView(ctx, "media") ? db.campaign.findMany({ where: { organizationId: org, OR: [{ name: { contains: q } }, { account: { contains: q } }] }, orderBy: { month: "desc" }, take: 4 }) : [],
    // people: only for those who manage users
    ctx.role === "admin" || can(ctx, "manageUsers") ? db.user.findMany({ where: { organizationId: org, OR: [{ name: { contains: q } }, { email: { contains: q.toLowerCase() } }] }, select: { name: true, email: true, role: true, status: true }, take: 4 }) : [],
  ]);
  suppliers.forEach((x) => hits.push({ kind: L("ספק", "Supplier"), title: x.name, meta: [x.number, x.legalId].filter(Boolean).join(" · "), href: `/suppliers/${x.id}` }));
  requests.forEach((x) => hits.push({ kind: L("דרישה", "Request"), title: `${x.number} · ${x.supplier.name}`, meta: `${L("חשבונית", "Invoice")} ${x.invoiceNumber} · ${money(x.total, x.currency)}`, href: `/payments/${x.id}` }));
  clients.forEach((x) => hits.push({ kind: L("לקוח", "Client"), title: x.name, meta: x.number, href: `/clients/${x.id}` }));
  contracts.forEach((x) => hits.push({ kind: L("חוזה", "Contract"), title: `${x.number} · ${x.title}`, meta: x.supplier.name, href: `/contracts/${x.id}` }));
  const clientNames = campaigns.some((c) => c.clientId) ? new Map((await db.client.findMany({ where: { organizationId: org, id: { in: campaigns.map((c) => c.clientId!).filter(Boolean) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name])) : new Map<string, string>();
  campaigns.forEach((x) => hits.push({
    kind: L("קמפיין", "Campaign"), title: x.name,
    meta: `${x.platform === "meta" ? "Meta" : x.platform === "google" ? "Google Ads" : x.platform} · ${x.month} · ${x.clientId ? clientNames.get(x.clientId) ?? "" : L("ללא לקוח", "no client")}`,
    href: x.clientId ? "/ads" : "/ads?f=unassigned",
  }));
  users.forEach((x) => hits.push({ kind: L("משתמש", "User"), title: x.name, meta: `${x.email} · ${(ROLE_LABELS[x.role as Role] ?? [x.role, x.role])[locale === "en" ? 1 : 0]}${x.status !== "active" ? ` · ${x.status === "invited" ? L("הוזמן", "invited") : L("מושבת", "disabled")}` : ""}`, href: `/settings/users?q=${encodeURIComponent(x.email)}` }));
  return NextResponse.json(hits.slice(0, 16));
}
