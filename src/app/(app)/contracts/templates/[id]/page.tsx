import { notFound } from "next/navigation";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Pill } from "@/components/ui";
import { templateFields, templateSigners, SIGNER_ROLES } from "@/lib/contracts";
import { FieldEditor, type EField } from "./FieldEditor";
import { EditDetails } from "./EditDetails";

export default async function TemplateEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "contracts")) return <Denied screen={L("חוזים", "Contracts")} locale={locale} />;
  const { id } = await params;
  const t = await db.contractTemplate.findFirst({ where: { id, organizationId: ctx.org.id } });
  if (!t) notFound();
  const edit = canEdit(ctx, "contracts");
  const signers = templateSigners(t).map((s) => ({ role: s.role, label: s.label || (locale === "en" ? SIGNER_ROLES[s.role][1] : SIGNER_ROLES[s.role][0]) }));
  const used = (await db.contract.findMany({ where: { organizationId: ctx.org.id, templateId: t.id }, select: { supplierId: true }, distinct: ["supplierId"] })).length;
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/contracts?tab=templates", label: L("תבניות", "Templates") }}
        kicker={<span><span className="ltr">{t.code}</span> · {L("עורך שדות חתימה", "Signature field editor")}</span>}
        title={locale === "en" ? t.nameEn || t.name : t.name}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2">{signers.map((s) => s.label).join(" → ")} · {L(`בשימוש ${used} ספקים`, `used by ${used} suppliers`)} <Pill>{t.basePdfPath ? L("PDF מועלה", "Uploaded PDF") : L("נוסח טקסט", "Text body")}</Pill></span>}
        actions={edit && <EditDetails initial={{ id: t.id, name: t.name, nameEn: t.nameEn ?? "", note: t.note ?? "", months: t.validityMonths, autoRenew: t.autoRenew, body: t.body ?? "", signers: signers.map((s) => ({ role: s.role, label: s.label })) }} hasBasePdf={!!t.basePdfPath} />}
      />
      <FieldEditor key={t.updatedAt.toISOString()} templateId={t.id} pdfUrl={`/api/contracts/templates/${t.id}/pdf`} initial={templateFields(t) as EField[]} signers={signers} readOnly={!edit} />
    </div>
  );
}
