import { notFound, redirect } from "next/navigation";
import { requireUser, canView, can, clientIp } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Notice } from "@/components/ui";
import { currentSigner, signerFields, markViewed } from "@/lib/contracts";
import { InternalSign } from "./InternalSign";

// Internal signer (company / legal counsel): same workspace as the supplier — fields on the document, then sign.
export default async function InternalSignPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "contracts")) return <Denied screen={L("חוזים", "Contracts")} locale={locale} />;
  const { id } = await params;
  const c = await db.contract.findFirst({ where: { id, organizationId: ctx.org.id }, include: { signatures: true, supplier: { include: { organization: true } } } });
  if (!c) notFound();
  const cur = ["pending_supplier", "pending_company"].includes(c.status) ? currentSigner(c.signatures) : null;
  if (!cur) redirect(`/contracts/${c.id}`);
  const isAdmin = ctx.realRole === "admin" && ctx.role === "admin";
  const back = { href: `/contracts/${c.id}`, label: c.number };
  const blocked = cur.signerRole === "supplier" ? L("ממתין לחתימת הספק — החברה חותמת אחריו", "Waiting for the supplier — the company signs after")
    : !can(ctx, "sign") ? L("אין לך הרשאת חתימה", "You do not have permission to sign")
    : cur.userId !== ctx.user.id && !isAdmin ? L(`החתימה הנוכחית מוקצית ל־${cur.name}`, `The current signature is assigned to ${cur.name}`) : null;
  if (blocked) return <div className="space-y-6"><PageHeader back={back} title={c.title} /><Notice tone="info">{blocked}</Notice></div>;

  const tpl = c.templateId ? await db.contractTemplate.findFirst({ where: { id: c.templateId, organizationId: ctx.org.id }, select: { fields: true } }) : null;
  if (cur.userId === ctx.user.id) await markViewed({ ...cur, contract: c }, await clientIp());
  return (
    <div className="space-y-6">
      <PageHeader back={back} kicker={<span className="ltr">{c.number}</span>} title={c.title}
        subtitle={`${c.supplier.name} · ${cur.signerRole === "third" ? L("חתימה כיועץ משפטי", "Sign as legal counsel") : L("חתימה בשם החברה", "Sign on behalf of the company")}`} />
      <InternalSign contractId={c.id} name={ctx.user.name} fields={signerFields(c, tpl, cur.signerRole)} third={cur.signerRole === "third"} />
    </div>
  );
}
