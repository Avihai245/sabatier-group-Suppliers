"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { acceptUserInviteAction } from "./actions";

export function AcceptForm({ token, email }: { token: string; email: string }) {
  const { L } = useI18n();
  const [p, setP] = useState("");
  const [c, setC] = useState("");
  const mismatch = c.length > 0 && p !== c;
  return (
    <ActionForm action={acceptUserInviteAction} className="space-y-4">
      {(s) => (
        <>
          <input type="hidden" name="token" value={token} />
          <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input value={email} readOnly className="inp ltr opacity-80" autoComplete="username" /></label>
          <label className="block">
            <span className="lbl">{L("סיסמה חדשה", "New password")}</span>
            <input name="password" type="password" required minLength={8} value={p} onChange={(e) => setP(e.target.value)} className="inp" autoComplete="new-password" />
            <div className="hint">{L("8 תווים לפחות", "At least 8 characters")}</div>
          </label>
          <label className="block">
            <span className="lbl">{L("אימות סיסמה", "Confirm password")}</span>
            <input name="confirm" type="password" required value={c} onChange={(e) => setC(e.target.value)} className="inp" autoComplete="new-password" />
            {(mismatch || s.fieldErrors?.confirm) && <div className="err">{L("הסיסמאות אינן תואמות", "Passwords don't match")}</div>}
          </label>
          {s.error && !s.fieldErrors && <div className="err">{s.error}</div>}
          <SubmitButton className="w-full" disabled={p.length < 8 || mismatch}>{L("הגדרת סיסמה וכניסה", "Set password & sign in")}</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
