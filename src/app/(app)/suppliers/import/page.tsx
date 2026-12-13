import { requireUser, canEdit, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied } from "@/components/ui";
import { ImportClient } from "./ImportClient";

export default async function ImportPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canEdit(ctx, "suppliers")) return <Denied screen={L("ייבוא ספקים", "Import suppliers")} locale={locale} />;
  const forms = await db.formTemplate.findMany({ where: { organizationId: ctx.org.id, active: true }, orderBy: { code: "asc" } });
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader back={{ href: "/suppliers", label: L("ספקים", "Suppliers") }} kicker={L("ספקים · ייבוא", "Suppliers · import")} title={L("ייבוא ספקים מ־CSV", "Import suppliers from CSV")}
        subtitle={L("אף ארגון לא מתחיל מאפס: העלו רשימה קיימת, מפו עמודות לשדות, בדקו כפילויות מול ספקים קיימים וייבאו רק את השורות התקינות.", "No organization starts from zero: upload an existing list, map columns to fields, check duplicates against existing suppliers and import only valid rows.")} />
      <ImportClient forms={forms.map((f) => ({ id: f.id, name: `${locale === "en" ? f.nameEn || f.name : f.name} · ${f.code}` }))} canInvite={can(ctx, "invite")} canBank={can(ctx, "editBank")} />
    </div>
  );
}
