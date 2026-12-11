"use client";
import { ModalButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { TemplateForm } from "../TemplateForm";
import { updateTemplate } from "../actions";

type Init = { id: string; name: string; nameEn: string; note: string; months: number; autoRenew: boolean; body: string; signers: { role: "supplier" | "company" | "third"; label: string }[] };

export function EditDetails({ initial, hasBasePdf }: { initial: Init; hasBasePdf: boolean }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("פרטי התבנית ונוסח", "Template details & text")} title={L("עריכת תבנית", "Edit template")} wide>
      {(close) => <TemplateForm action={updateTemplate} initial={initial} hasBasePdf={hasBasePdf} onDone={close} />}
    </ModalButton>
  );
}
