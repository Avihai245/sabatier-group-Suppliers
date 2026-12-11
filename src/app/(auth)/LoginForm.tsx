"use client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { loginAction } from "./actions";

export function LoginForm() {
  const { L } = useI18n();
  return (
    <ActionForm action={loginAction} className="space-y-4">
      {(s) => (
        <>
          <label className="block">
            <span className="lbl">{L("אימייל", "Email")}</span>
            <input name="email" type="email" autoComplete="username" required className="inp ltr h-11" placeholder="name@company.com" autoFocus />
          </label>
          <label className="block">
            <span className="lbl">{L("סיסמה", "Password")}</span>
            <input name="password" type="password" autoComplete="current-password" required className="inp ltr h-11" />
          </label>
          {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
          <SubmitButton size="lg" className="w-full">{L("כניסה", "Sign in")}</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
