import { notFound } from "next/navigation";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Pill, Notice, ButtonLink } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { templateFields, templateSigners } from "@/lib/contracts";
import { signerDisplay, isOneOff } from "../../shared";
import { keepAsTemplate } from "../actions";
import { FieldEditor, type EField } from "./FieldEditor";
import { EditDetails } from "./EditDetails";

export default async function TemplateEditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ placed?: string; send?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "contracts")) return <Denied screen={L("חוזים", "Contracts")} locale={locale} />;
  const { id } = await params;
  const sp = await searchParams;
  const t = await db.contractTemplate.findFirst({ where: { id, organizationId: ctx.org.id } });
  if (!t) notFound();
  const edit = canEdit(ctx, "contracts");
  const oneOff = isOneOff(t);
  // raw labels go to the editor (it translates the default ones at display time)
  const signers = templateSigners(t).map((s) => ({ role: s.role, label: s.label ?? "" }));
  const [usedRows, sendTo] = await Promise.all([
    db.contract.findMany({ where: { organizationId: ctx.org.id, templateId: t.id }, select: { supplierId: true }, distinct: ["supplierId"] }),
    edit && sp.send ? db.supplier.findFirst({ where: { id: sp.send, organizationId: ctx.org.id }, select: { id: true, name: true } }) : null,
  ]);
  const used = usedRows.length;
  const name = locale === "en" ? t.nameEn || t.name : t.name;
  return (
    <div className="space-y-6">
      <PageHeader
        back={sendTo ? { href: "/contracts", label: L("חוזים", "Contracts") } : { href: "/contracts?tab=templates", label: L("תבניות", "Templates") }}
        kicker={<span><span className="ltr">{t.code}</span> · {sendTo ? L("חוזה חדש · מיקום השדות", "New contract · place the fields") : L("עורך שדות חתימה", "Signature field editor")}</span>}
        title={name}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2">{signers.map((s) => signerDisplay(s.role, s.label, locale)).join(" → ")} · {L(`בשימוש ${used} ספקים`, `used by ${used} suppliers`)} <Pill>{t.basePdfPath ? L("PDF מועלה", "Uploaded PDF") : L("נוסח טקסט", "Text body")}</Pill>{oneOff && <Pill tone="info" shape="hollow">{L("חד־פעמי", "One-off")}</Pill>}</span>}
        actions={edit && (
          <>
            <EditDetails initial={{ id: t.id, name: t.name, nameEn: t.nameEn ?? "", note: oneOff ? "" : t.note ?? "", months: t.validityMonths, autoRenew: t.autoRenew, body: t.body ?? "", signers }} hasBasePdf={!!t.basePdfPath} />
            {!sendTo && <ButtonLink href={`/contracts?tpl=${t.id}`} variant="primary">{L("שליחת חוזה מתבנית זו", "Send a contract from this template")}</ButtonLink>}
          </>
        )}
      />
      {sendTo && (
        <Notice tone="info" title={L(`שלב 2 מתוך 3 · חוזה ל־${sendTo.name}`, `Step 2 of 3 · contract for ${sendTo.name}`)}>
          {L("גררו את השדות למקומם על המסמך (חתימה, שם, תאריך, ושדות למילוי) ולחצו ״שמירה והמשך לשליחה״. בשלב הבא תאשרו את הנמענים ותשלחו.", "Drag the fields into place on the document (signature, name, date and fields to fill) and click “Save & continue to send”. Next you confirm the recipients and send.")}
        </Notice>
      )}
      {oneOff && !sendTo && (
        <Notice tone="info" title={L("קובץ חד־פעמי", "One-off document")} action={edit ? <ActionButton action={keepAsTemplate} fields={{ id: t.id }} size="sm">{L("שמירה כתבנית לשימוש חוזר", "Save as a reusable template")}</ActionButton> : undefined}>
          {L("הקובץ הועלה לחוזה יחיד ולכן אינו מופיע ברשימת התבניות.", "This PDF was uploaded for a single contract, so it isn't listed among the templates.")}
        </Notice>
      )}
      <FieldEditor key={t.updatedAt.toISOString()} templateId={t.id} pdfUrl={`/api/contracts/templates/${t.id}/pdf`} initial={templateFields(t) as EField[]} signers={signers} readOnly={!edit} placed={sp.placed === "1"} sendTo={sendTo ?? undefined} />
    </div>
  );
}
