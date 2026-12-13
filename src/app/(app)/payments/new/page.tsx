import { requireUser, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied } from "@/components/ui";
import { DEPARTMENTS, SUPPLIER_STATUS, deptLabel, label } from "@/lib/status";
import { ym, addMonths, monthLabel, money } from "@/lib/format";
import { submissionBlockers } from "@/lib/engine/validation";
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
  // what already stops a submission for each supplier, shown the moment one is picked (and marked in the picker)
  const blockers = await submissionBlockers(ctx.org.id, sups.map((x) => x.id));
  const clientIds = [...new Set(sups.flatMap((x) => x.budgets.map((b) => b.clientId)).filter(Boolean) as string[])];
  const [clients, users] = await Promise.all([
    clientIds.length ? db.client.findMany({ where: { id: { in: clientIds }, organizationId: ctx.org.id }, select: { id: true, name: true, ownerId: true } }) : Promise.resolve([]),
    db.user.findMany({ where: { organizationId: ctx.org.id }, select: { id: true, name: true } }),
  ]);
  const uname = (id: string | null | undefined) => users.find((u) => u.id === id)?.name;
  // a short reason for the picker: "· חוזה פג"
  const shortOf: Record<string, [string, string]> = {
    supplier_inactive: ["", ""], contract: ["חוזה לא בתוקף", "no valid contract"], doc_expired: ["מסמך חובה פג", "required document expired"],
    doc_missing: ["חסר מסמך חובה", "required document missing"], budget_required: ["אין תקציב פתוח", "no open budget"],
  };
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
        suppliers={sups.map((s) => {
          const f = blockers.get(s.id) ?? [];
          const firstBlock = f.find((x) => x.severity === "block");
          const statusLabel = label(SUPPLIER_STATUS, s.status, locale);
          return {
            id: s.id, name: s.name, number: s.number, status: s.status, statusLabel, currency: s.currency, entityType: s.entityType ?? "company", department: s.department ?? "",
            budgetOn: s.budgetMode === "on" || (s.budgetMode === "system" && ctx.org.budgetControl),
            blockers: f.map((x) => ({ text: locale === "en" ? x.en : x.he, block: x.severity === "block" })),
            short: firstBlock ? (firstBlock.code === "supplier_inactive" ? statusLabel : L(...(shortOf[firstBlock.code] ?? ["חסום", "blocked"]))) : "",
            budgets: s.budgets.map((b) => {
              const c = clients.find((x) => x.id === b.clientId);
              const owner = uname(c?.ownerId) ?? uname(s.ownerId);
              const rest = Math.max(0, b.budget - b.used);
              return { id: b.id, rest, label: [`${b.project} · ${monthLabel(b.month, locale)}`, `${L("יתרה", "remaining")} ${money(rest)}`, c?.name, owner && `${L("אחראי", "owner")}: ${owner}`].filter(Boolean).join(" · ") };
            }),
          };
        })}
      />
    </div>
  );
}
