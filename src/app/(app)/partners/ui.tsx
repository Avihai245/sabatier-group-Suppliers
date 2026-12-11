"use client";
import { ActionForm, ModalButton, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { FieldErr } from "../clients/ui";
import { savePartner } from "./actions";

export function PartnerButton({ p }: { p?: { id: string; name: string; kind: string | null; contact: string | null; email: string | null } }) {
  const { L } = useI18n();
  return (
    <ModalButton label={p ? L("עריכה", "Edit") : L("שותף חדש", "New partner")} title={p ? L("עריכת שותף", "Edit partner") : L("שותף חדש", "New partner")} variant={p ? "ghost" : "primary"} size={p ? "sm" : undefined}>
      {(close) => (
        <ActionForm action={savePartner} onDone={close} className="space-y-3">
          {(s) => (<>
            {p && <input type="hidden" name="id" value={p.id} />}
            <label className="block"><span className="lbl">{L("שם השותף", "Partner name")} *</span><input name="name" className="inp" defaultValue={p?.name} autoFocus /><FieldErr s={s} k="name" /></label>
            <label className="block"><span className="lbl">{L("סוג", "Kind")}</span><input name="kind" className="inp" defaultValue={p?.kind ?? ""} placeholder={L("סוכנות מדיה, ייעוץ…", "Media agency, consulting…")} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="lbl">{L("איש קשר", "Contact")}</span><input name="contact" className="inp" defaultValue={p?.contact ?? ""} /></label>
              <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input name="email" type="email" className="inp ltr" defaultValue={p?.email ?? ""} /><FieldErr s={s} k="email" /></label>
            </div>
            <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}
