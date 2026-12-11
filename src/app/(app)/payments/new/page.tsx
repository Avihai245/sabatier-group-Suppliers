import { requireUser, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied } from "@/components/ui";
import { DEPARTMENTS, SUPPLIER_STATUS, deptLabel, label } from "@/lib/status";
import { ym, addMonths, monthLabel } from "@/lib/format";
import { NewRequestForm } from "./NewRequestForm";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ supplier?: string; kind?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canEdit(ctx, "payments")) return <Denied screen={L("דרישה בשם ספק", "Request on behalf of supplier")} locale={locale} />;
  const sp = await searchParams;
  const sups = await db.supplier.findMany({
    where: { organizationId: ctx.org.id, status: { notIn: ["archived", "invited", "expired"] } },
    include: { budgets: { where: { status: "open" }, orderBy: { month: "desc" } } },
    orderBy: { name: "asc" },
  });
  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym(), 1 - i));
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader back={{ href: "/payments", label: L("דרישות תשלום", "Payment requests") }} kicker={L("דרישה פנימית", "Internal request")} title={L("דרישת תשלום בשם ספק", "Payment request on behalf of a supplier")}
        subtitle={L("לחשבונית שהגיעה במייל או בדואר. אותן בדיקות ואותה שרשרת אישורים כמו הגשה בפורטל.", "For an invoice that arrived by email or post. Same checks and approval chain as a portal submission.")} />
      <NewRequestForm
        preselect={sp.supplier ?? ""}
        kind={sp.kind === "credit" ? "credit" : "invoice"}
        vatRate={ctx.org.vatRate}
        lockedMonth={ctx.org.lockedMonth}
        months={months.map((m) => ({ v: m, l: monthLabel(m, locale) }))}
        depts={DEPARTMENTS.map(([k]) => ({ v: k, l: deptLabel(k, locale) }))}
        suppliers={sups.map((s) => ({
          id: s.id, name: s.name, number: s.number, status: s.status, statusLabel: label(SUPPLIER_STATUS, s.status, locale), currency: s.currency, entityType: s.entityType ?? "company", department: s.department ?? "",
          budgetOn: s.budgetMode === "on" || (s.budgetMode === "system" && ctx.org.budgetControl),
          budgets: s.budgets.map((b) => ({ id: b.id, label: `${b.project} · ${monthLabel(b.month, locale)}`, rest: Math.max(0, b.budget - b.used) })),
        }))}
      />
    </div>
  );
}
