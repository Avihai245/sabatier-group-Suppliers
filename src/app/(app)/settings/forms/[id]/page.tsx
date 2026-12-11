import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Notice } from "@/components/ui";
import { DOC_TYPES, ENTITY_TYPES } from "@/lib/status";
import { mayViewForms, mayEditForms } from "../../_shared/guard";
import type { FStep } from "../shape";
import { FormBuilder } from "./FormBuilder";

export default async function FormBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewForms(ctx)) return <Denied screen={L("טפסים ותבניות", "Forms & templates")} locale={locale} />;
  const { id } = await params;
  const t = await db.formTemplate.findFirst({ where: { id, organizationId: ctx.org.id } });
  if (!t) notFound();
  const open = await db.invitation.count({ where: { organizationId: ctx.org.id, formTemplateId: t.id, status: { in: ["sent", "opened"] } } });
  const steps = j<FStep[]>(t.steps, []).map((s) => ({ ...s, titleEn: s.titleEn ?? s.title, fields: (s.fields ?? []).map((f) => ({ ...f, labelEn: f.labelEn ?? f.label, required: !!f.required })) }));
  return (
    <div className="space-y-5">
      <PageHeader back={{ href: "/settings/forms", label: L("טפסים ותבניות", "Forms & templates") }} kicker={<span className="ltr">{t.code} · v{t.version}</span>} title={locale === "en" ? t.nameEn || t.name : t.name}
        subtitle={L("בונה הטפסים · שלבים, שדות, תנאים ומסמכי חובה", "Form builder · steps, fields, conditions and required documents")} />
      {!t.active && <Notice tone="warn">{L("התבנית אינה פעילה — לא תוצע בהזמנת ספק חדשה.", "This template is inactive — it won't be offered for new invitations.")}</Notice>}
      <FormBuilder
        key={`${t.id}-${t.version}`}
        meta={{ id: t.id, code: t.code, version: t.version, name: t.name, nameEn: t.nameEn ?? "", entityType: t.entityType ?? "", note: t.note ?? "" }}
        initialSteps={steps} initialDocs={j<string[]>(t.requiredDocs, [])}
        docTypes={Object.entries(DOC_TYPES).filter(([k]) => !["invoice", "receipt", "tax_invoice_receipt", "tax_invoice", "proof"].includes(k)).map(([value, [he, en]]) => ({ value, he, en }))}
        entityTypes={Object.entries(ENTITY_TYPES).map(([value, [he, en]]) => ({ value, he, en }))}
        editable={mayEditForms(ctx)} openOnOld={open}
      />
    </div>
  );
}
