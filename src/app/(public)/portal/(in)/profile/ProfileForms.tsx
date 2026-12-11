"use client";
import { Plus } from "lucide-react";
import { ModalButton, ActionButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../../_components/PForm";
import { updatePortalProfile, savePortalContact, removePortalContact } from "../actions";

export function ProfileForm({ initial }: { initial: { contactName: string; phone: string; address: string } }) {
  const { L } = useI18n();
  return (
    <PForm action={updatePortalProfile} className="space-y-4">
      {(s) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="lbl">{L("איש קשר ראשי", "Main contact")}</span><input name="contactName" className="inp h-11" defaultValue={initial.contactName} required />{s.fieldErrors?.contactName && <div className="err">{s.fieldErrors.contactName}</div>}</label>
            <label className="block"><span className="lbl">{L("טלפון", "Phone")}</span><input name="phone" type="tel" className="inp ltr h-11" defaultValue={initial.phone} />{s.fieldErrors?.phone && <div className="err">{s.fieldErrors.phone}</div>}</label>
          </div>
          <label className="block"><span className="lbl">{L("כתובת", "Address")}</span><input name="address" className="inp h-11" defaultValue={initial.address} /></label>
          <PSubmit pending={s.pending}>{L("שמירה", "Save")}</PSubmit>
        </>
      )}
    </PForm>
  );
}

type C = { id: string; name: string; role: string; email: string; phone: string; isPrimary: boolean; notify: boolean; me: boolean };

function ContactFields({ c, close }: { c?: C; close: () => void }) {
  const { L } = useI18n();
  return (
    <PForm action={savePortalContact} onDone={close} className="space-y-3">
      {(s) => (
        <>
          {c && <input type="hidden" name="contactId" value={c.id} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="lbl">{L("שם", "Name")}</span><input name="name" className="inp" defaultValue={c?.name} required />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
            <label className="block"><span className="lbl">{L("תפקיד", "Role")}</span><input name="role" className="inp" defaultValue={c?.role} placeholder={L("למשל: הנהלת חשבונות", "e.g. Accounts")} /></label>
            <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input name="email" type="email" className="inp ltr" defaultValue={c?.email} />{s.fieldErrors?.email && <div className="err">{s.fieldErrors.email}</div>}</label>
            <label className="block"><span className="lbl">{L("טלפון", "Phone")}</span><input name="phone" type="tel" className="inp ltr" defaultValue={c?.phone} />{s.fieldErrors?.phone && <div className="err">{s.fieldErrors.phone}</div>}</label>
          </div>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="notify" className="chk" defaultChecked={c ? c.notify : true} />{L("לקבל עדכונים במייל", "Receive email updates")}</label>
          <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><PSubmit pending={s.pending}>{L("שמירה", "Save")}</PSubmit></div>
        </>
      )}
    </PForm>
  );
}

export function AddContact() {
  const { L } = useI18n();
  return <ModalButton size="sm" label={<><Plus size={14} strokeWidth={1.6} />{L("הוספה", "Add")}</>} title={L("איש קשר חדש", "New contact")}>{(close) => <ContactFields close={close} />}</ModalButton>;
}

export function ContactRow({ c }: { c: C }) {
  const { L } = useI18n();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-medium">{c.name}{c.isPrimary && <span className="pill pill-info">{L("ראשי", "Primary")}</span>}{c.me && <span className="pill pill-neutral">{L("את/ה", "You")}</span>}</div>
        <div className="truncate text-[12px] text-ink-3">{[c.role, c.email, c.phone].filter(Boolean).join(" · ") || "—"}</div>
      </div>
      <ModalButton size="sm" variant="ghost" label={L("עריכה", "Edit")} title={L("עריכת איש קשר", "Edit contact")}>{(close) => <ContactFields c={c} close={close} />}</ModalButton>
      {!c.isPrimary && !c.me && <ActionButton action={removePortalContact} fields={{ contactId: c.id }} size="sm" variant="ghost" confirm={L(`להסיר את ${c.name}?`, `Remove ${c.name}?`)}>{L("הסרה", "Remove")}</ActionButton>}
    </li>
  );
}
