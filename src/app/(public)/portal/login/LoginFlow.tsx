"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { requestPortalCode, verifyPortalCode } from "./actions";

export function LoginFlow() {
  const { L } = useI18n();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");

  if (step === "email")
    return (
      <ActionForm action={requestPortalCode} successToast={false} onDone={(r) => { const d = r.data as { email: string } | undefined; if (d?.email) { setEmail(d.email); setStep("code"); } }} className="space-y-4">
        {(s) => (
          <>
            <label className="block">
              <span className="lbl">{L("אימייל", "Email")}</span>
              <input name="email" type="email" inputMode="email" autoComplete="email" required className="inp ltr h-12 text-[15px]" placeholder="billing@company.co.il" defaultValue={email} autoFocus />
              {s.fieldErrors?.email && <div className="err">{s.fieldErrors.email}</div>}
            </label>
            {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
            <SubmitButton size="lg" className="h-12 w-full">{L("שליחת קוד כניסה", "Send sign-in code")}</SubmitButton>
            <p className="text-[12.5px] text-ink-3">{L("נשלח קוד חד־פעמי לכתובת שרשומה אצל החברה. אין צורך בסיסמה.", "We'll email a one-time code to the address the company has on file. No password needed.")}</p>
          </>
        )}
      </ActionForm>
    );

  return (
    <ActionForm action={verifyPortalCode} successToast={false} className="space-y-4">
      {(s) => (
        <>
          <div className="notice notice-info">
            <div>
              {L("אם הכתובת רשומה אצלנו, נשלח אליה קוד בן 6 ספרות. הקוד בתוקף ל־10 דקות.", "If this address is registered, a 6-digit code was sent to it. The code is valid for 10 minutes.")}
              <div className="ltr mt-1 font-medium">{email}</div>
            </div>
          </div>
          <input type="hidden" name="email" value={email} />
          <label className="block">
            <span className="lbl">{L("קוד אימות", "Verification code")}</span>
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus className="inp ltr num h-12 text-center text-[22px] tracking-[0.4em]" placeholder="••••••" />
            {s.fieldErrors?.code && <div className="err">{s.fieldErrors.code}</div>}
          </label>
          {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
          <SubmitButton size="lg" className="h-12 w-full">{L("כניסה לפורטל", "Sign in to the portal")}</SubmitButton>
          <div className="flex justify-between text-[13px]">
            <button type="button" className="text-ink-3 hover:text-ink" onClick={() => setStep("email")}>{L("שינוי כתובת", "Change address")}</button>
            <ResendLink email={email} />
          </div>
        </>
      )}
    </ActionForm>
  );
}

function ResendLink({ email }: { email: string }) {
  const { L } = useI18n();
  const [sent, setSent] = useState(false);
  return (
    <button type="button" className="text-accent hover:underline disabled:text-ink-3" disabled={sent}
      onClick={async () => { const fd = new FormData(); fd.set("email", email); await requestPortalCode({ ok: true }, fd); setSent(true); }}>
      {sent ? L("נשלח קוד חדש", "New code sent") : L("שליחת קוד חדש", "Send a new code")}
    </button>
  );
}
