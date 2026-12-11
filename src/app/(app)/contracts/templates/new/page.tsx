import { requireUser, canEdit } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { PageHeader, Card, Denied } from "@/components/ui";
import { TemplateForm } from "../TemplateForm";
import { createTemplate } from "../actions";

export default async function NewTemplatePage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canEdit(ctx, "contracts")) return <Denied screen={L("תבניות חוזה", "Contract templates")} locale={locale} />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader back={{ href: "/contracts?tab=templates", label: L("תבניות", "Templates") }} kicker={L("חוזים", "Contracts")} title={L("תבנית חוזה חדשה", "New contract template")} subtitle={L("העלאת PDF או כתיבת נוסח, סדר חותמים ותוקף. בשלב הבא תגררו את שדות החתימה על המסמך.", "Upload a PDF or write the text, set the signing order and validity. Next you will drag signature fields onto the document.")} />
      <Card><TemplateForm action={createTemplate} isNew /></Card>
    </div>
  );
}
