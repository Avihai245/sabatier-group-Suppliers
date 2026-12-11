"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { Switch } from "../_shared/client";
import { saveProfileAction, changePasswordAction, disableMfaAction } from "./actions";

export function ProfileForm({ u }: { u: { name: string; email: string; locale: string; theme: string; digest: boolean } }) {
  const { L } = useI18n();
  const [digest, setDigest] = useState(u.digest);
  return (
    <ActionForm action={saveProfileAction} className="space-y-4">
      {(s) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="lbl">{L("שם", "Name")}</span><input name="name" defaultValue={u.name} className="inp" />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
            <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input value={u.email} readOnly className="inp ltr opacity-80" /><div className="hint">{L("שינוי אימייל — דרך מנהל המערכת", "Email changes go through your administrator")}</div></label>
            <label className="block"><span className="lbl">{L("שפה", "Language")}</span><select name="locale" defaultValue={u.locale} className="sel inp"><option value="he">עברית</option><option value="en">English</option></select></label>
            <label className="block"><span className="lbl">{L("ערכת צבעים", "Theme")}</span><select name="theme" defaultValue={u.theme} className="sel inp"><option value="dark">{L("כהה", "Dark")}</option><option value="light">{L("בהירה", "Light")}</option></select></label>
          </div>
          <div className="flex items-center gap-3">
            <Switch on={digest} onChange={setDigest} name="digest" label={L("סיכום יומי", "Daily digest")} />
            <div><div className="text-[13.5px]">{L("סיכום יומי במייל", "Daily email digest")}</div><div className="text-[12px] text-ink-3">{L("במקום מייל לכל התראה — מייל אחד ביום עם מה שלא נקרא", "Instead of an email per notification — one daily email with what's unread")}</div></div>
          </div>
          <div className="flex justify-end"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

export function PasswordForm() {
  const { L } = useI18n();
  return (
    <ActionForm action={changePasswordAction} reset className="space-y-3">
      {(s) => (
        <>
          <label className="block"><span className="lbl">{L("סיסמה נוכחית", "Current password")}</span><input name="current" type="password" required autoComplete="current-password" className="inp" />{s.fieldErrors?.current && <div className="err">{s.fieldErrors.current}</div>}</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="lbl">{L("סיסמה חדשה", "New password")}</span><input name="password" type="password" required minLength={8} autoComplete="new-password" className="inp" />{s.fieldErrors?.password ? <div className="err">{s.fieldErrors.password}</div> : <div className="hint">{L("8 תווים לפחות", "At least 8 characters")}</div>}</label>
            <label className="block"><span className="lbl">{L("אימות סיסמה", "Confirm")}</span><input name="confirm" type="password" required autoComplete="new-password" className="inp" />{s.fieldErrors?.confirm && <div className="err">{s.fieldErrors.confirm}</div>}</label>
          </div>
          <div className="flex items-center justify-end gap-3"><span className="text-[12px] text-ink-3">{L("שאר ההתחברויות ינותקו", "Other sessions will be signed out")}</span><SubmitButton>{L("עדכון סיסמה", "Update password")}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

export function MfaDisable({ locked }: { locked: boolean }) {
  const { L } = useI18n();
  if (locked) return <div className="text-[12.5px] text-ink-3">{L("הארגון מחייב אימות דו־שלבי לתפקיד שלך — אי אפשר לבטל.", "Your organization requires two-factor for your role — it can't be turned off.")}</div>;
  return (
    <ActionForm action={disableMfaAction} className="flex flex-wrap items-center gap-2">
      <input name="code" inputMode="numeric" required maxLength={7} className="inp inp-sm ltr w-32 text-center tracking-[0.25em]" placeholder="000000" aria-label={L("קוד מהאפליקציה", "Code from the app")} />
      <SubmitButton variant="danger" size="sm">{L("ביטול אימות דו־שלבי", "Turn off two-factor")}</SubmitButton>
      <span className="text-[12px] text-ink-3">{L("הזינו קוד נוכחי מהאפליקציה לאישור", "Enter a current code from your app to confirm")}</span>
    </ActionForm>
  );
}
