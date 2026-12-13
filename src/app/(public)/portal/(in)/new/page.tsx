import { db } from "@/lib/db";
import { ym, monthLabel } from "@/lib/format";
import { PageHeader, Notice, ButtonLink } from "@/components/ui";
import { portalCtx, budgetControlOn, ownerOf } from "../../_lib/ctx";
import { NewRequestForm } from "./NewRequestForm";

export default async function NewPortalRequest() {
  const { sup, org, L, locale } = await portalCtx();
  const [budgets, owner] = await Promise.all([
    db.supplierBudget.findMany({ where: { supplierId: sup.id, status: "open" }, orderBy: [{ month: "desc" }, { project: "asc" }] }),
    ownerOf(sup),
  ]);
  const budgetOn = budgetControlOn(sup, org);
  const ownerName = owner?.name ?? L("מנהל הספקים", "your vendor manager");
  const blocked = sup.status !== "active" ? L(`הספק אינו פעיל מול החברה ולכן לא ניתן להגיש דרישה. פנו ל${ownerName}.`, `Your supplier account is not active, so a request can't be submitted. Please contact ${ownerName}.`)
    : budgetOn && budgets.length === 0 ? L(`אין תקציב פתוח עבורך החודש, ולכן לא ניתן להגיש דרישה. פנה/י ל${ownerName}.`, `There's no open budget for you this month, so a request can't be submitted. Please contact ${ownerName}.`) : null;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader kicker={L("פורטל ספקים", "Supplier portal")} title={L("הגשת דרישת תשלום", "New payment request")} subtitle={L("מעלים חשבונית, המערכת ממלאת את הפרטים — ואתם מוודאים ומגישים.", "Upload the invoice, we fill in the details — you check and submit.")} back={{ href: "/portal", label: L("בית", "Home") }} />
      {blocked ? (
        <Notice tone="warn" title={L("לא ניתן להגיש דרישת תשלום כרגע", "You can't submit a payment request right now")} action={<ButtonLink href="/portal" size="sm">{L("חזרה", "Back")}</ButtonLink>}>{blocked}</Notice>
      ) : (
        <NewRequestForm
          supplier={{ currency: sup.currency, vatApplies: sup.entityType !== "exempt" && sup.entityType !== "foreign", entityType: sup.entityType ?? "company" }}
          vatRate={org.vatRate}
          lockedMonth={org.lockedMonth}
          lockedLabel={org.lockedMonth ? monthLabel(org.lockedMonth, locale) : null}
          currentMonth={ym()}
          budgetRequired={budgetOn}
          ownerName={ownerName}
          budgets={budgets.map((b) => ({ id: b.id, label: `${b.project} · ${monthLabel(b.month, locale)}`, remaining: Math.max(0, Math.round((b.budget - b.used) * 100) / 100), month: b.month }))}
        />
      )}
    </div>
  );
}
