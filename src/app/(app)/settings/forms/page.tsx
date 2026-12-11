import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Card, Pill } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { date } from "@/lib/format";
import { pair, ENTITY_TYPES } from "@/lib/status";
import { mayViewForms, mayEditForms } from "../_shared/guard";
import { ToggleForm } from "../_shared/client";
import { createFormAction, toggleFormAction } from "./actions";
import type { FStep } from "./shape";

export default async function FormsSettings() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewForms(ctx)) return <Denied screen={L("טפסים ותבניות", "Forms & templates")} locale={locale} />;
  const editable = mayEditForms(ctx);
  const O = ctx.org.id;
  const [tpls, invs] = await Promise.all([
    db.formTemplate.findMany({ where: { organizationId: O }, orderBy: [{ active: "desc" }, { code: "asc" }] }),
    db.invitation.groupBy({ by: ["formTemplateId"], where: { organizationId: O }, _count: true }),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("טפסים ותבניות", "Forms & templates")}
        subtitle={L("טופס הקליטה שהספק ממלא — לפי סוג ישות. כל שמירה יוצרת גרסה; הזמנה שנשלחה שומרת את הגרסה שלה.", "The onboarding form suppliers fill in — per entity type. Every save creates a version; a sent invitation keeps its own.")}
        actions={editable ? <ActionButton action={createFormAction} variant="primary">+ {L("תבנית חדשה", "New template")}</ActionButton> : undefined} />
      <Card pad={false}>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>{L("תבנית", "Template")}</th><th>{L("סוג ישות", "Entity type")}</th><th>{L("גרסה", "Version")}</th><th>{L("שדות", "Fields")}</th><th>{L("מסמכי חובה", "Required docs")}</th><th>{L("הזמנות", "Invitations")}</th><th>{L("עודכן", "Updated")}</th><th>{L("פעיל", "Active")}</th><th /></tr></thead>
            <tbody>
              {tpls.map((t) => {
                const steps = j<FStep[]>(t.steps, []);
                const fields = steps.reduce((s, x) => s + (x.fields?.length ?? 0), 0);
                const req = steps.reduce((s, x) => s + (x.fields ?? []).filter((f) => f.required).length, 0);
                return (
                  <tr key={t.id}>
                    <td><Link href={`/settings/forms/${t.id}`} className="font-medium hover:text-accent">{locale === "en" ? t.nameEn || t.name : t.name}</Link><div className="text-[12px] text-ink-3"><span className="ltr">{t.code}</span>{t.note ? ` · ${t.note}` : ""}</div></td>
                    <td>{t.entityType ? pair(ENTITY_TYPES, t.entityType, locale) : "—"}</td>
                    <td><span className="num">v{t.version}</span></td>
                    <td><span className="num">{fields}</span> <span className="text-[12px] text-ink-3">· {req} {L("חובה", "required")} · {steps.length} {L("שלבים", "steps")}</span></td>
                    <td><span className="num">{j<string[]>(t.requiredDocs, []).length}</span></td>
                    <td><span className="num">{invs.find((i) => i.formTemplateId === t.id)?._count ?? 0}</span></td>
                    <td className="text-[12.5px] text-ink-2">{date(t.updatedAt)}</td>
                    <td>{editable ? <ToggleForm action={toggleFormAction} on={t.active} fields={{ id: t.id }} label={L("פעיל", "Active")} /> : <Pill tone={t.active ? "ok" : "neutral"}>{t.active ? L("פעיל", "Active") : L("כבוי", "Off")}</Pill>}</td>
                    <td className="text-end">
                      <div className="flex justify-end gap-1.5">
                        <Link href={`/settings/forms/${t.id}`} className="btn btn-sm">{editable ? L("עריכה", "Edit") : L("צפייה", "View")}</Link>
                        {editable && <ActionButton action={createFormAction} fields={{ from: t.id }} size="sm" variant="ghost">{L("שכפול", "Duplicate")}</ActionButton>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
