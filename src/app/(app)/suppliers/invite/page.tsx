import { requireUser, canEdit, can } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied } from "@/components/ui";
import { parseSteps, countFields } from "../_lib/form";
import { InviteWizard } from "./InviteWizard";
import { isOneOff } from "@/app/(app)/contracts/shared";

export default async function InvitePage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canEdit(ctx, "suppliers") || !can(ctx, "invite")) return <Denied screen={L("הזמנת ספק", "Supplier invitation")} locale={locale} />;
  const O = ctx.org.id;
  const [forms, contracts, users] = await Promise.all([
    db.formTemplate.findMany({ where: { organizationId: O, active: true }, orderBy: { code: "asc" } }),
    db.contractTemplate.findMany({ where: { organizationId: O }, orderBy: { code: "asc" } }),
    db.user.findMany({ where: { organizationId: O, status: "active" }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader back={{ href: "/suppliers", label: L("ספקים", "Suppliers") }} kicker={L("ספקים · קליטת ספק", "Suppliers · onboarding")} title={L("הזמנת ספק חדש", "Invite a new supplier")} />
      <InviteWizard
        forms={forms.map((f) => {
          const steps = parseSteps(f.steps);
          return { id: f.id, code: f.code, name: locale === "en" ? f.nameEn || f.name : f.name, note: f.note ?? "", entityType: f.entityType ?? "", fields: countFields(steps), docs: j<string[]>(f.requiredDocs, []), steps };
        })}
        contracts={contracts.filter((c) => !isOneOff(c)).map((c) => ({ id: c.id, code: c.code, name: locale === "en" ? c.nameEn || c.name : c.name }))}
        owners={users.map((u) => ({ id: u.id, name: u.name }))}
        me={ctx.user.id}
        org={{ name: locale === "en" ? ctx.org.nameEn || ctx.org.name : ctx.org.name, brand: ctx.org.brandColor, welcome: (locale === "en" ? ctx.org.welcomeTextEn : ctx.org.welcomeText) || "", terms: ctx.org.defaultTerms, currency: ctx.org.defaultCurrency }}
      />
    </div>
  );
}
