import { requireUser, canEdit, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied } from "@/components/ui";
import { NewSupplierForm } from "./NewSupplierForm";

export default async function NewSupplierPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canEdit(ctx, "suppliers")) return <Denied screen={L("יצירת ספק", "Create supplier")} locale={locale} />;
  const users = await db.user.findMany({ where: { organizationId: ctx.org.id, status: "active" }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader back={{ href: "/suppliers", label: L("ספקים", "Suppliers") }} kicker={L("ספקים · יצירה ידנית", "Suppliers · manual create")} title={L("ספק חדש", "New supplier")}
        subtitle={can(ctx, "editBank")
          ? L("לספק מוכר שכבר עובדים איתו. הספק נוצר פעיל; פרטי בנק שמוזנים כאן ממתינים לאימות של משתמש אחר במרכז החריגות.", "For a known supplier you already work with. The supplier is created active; bank details entered here await verification by another user in the exception center.")
          : L("לספק מוכר שכבר עובדים איתו. הספק נוצר פעיל, ופרטי הבנק יושלמו על ידי הספק בפורטל.", "For a known supplier you already work with. The supplier is created active; the supplier completes bank details in the portal.")} />
      <NewSupplierForm owners={users} me={ctx.user.id} defaultTerms={ctx.org.defaultTerms} canBank={can(ctx, "editBank")} />
    </div>
  );
}
