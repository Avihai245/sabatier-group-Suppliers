"use client";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../_components/PForm";
import { requestPortalCode, verifyPortalCode } from "./actions";

const RESEND_AFTER = 60;

export function LoginFlow({ next }: { next: string }) {
  const { L } = useI18n();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [throttle, setThrottle] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);

  if (step === "email")
    return (
      <PForm action={requestPortalCode} successToast={false} onDone={(r) => {
        const d = r.data as { email: string; throttled?: boolean } | undefined;
        if (!d?.email) return;
        setEmail(d.email); setStep("code"); setSentAt(Date.now());
        setThrottle(d.throttled ? r.message ?? null : null);
      }} className="space-y-4">
        {(s) => (
          <>
            <label className="block">
              <span className="lbl">{L("אימייל", "Email")}</span>
              <input name="email" type="email" inputMode="email" autoComplete="email" className={clsx("inp ltr h-12 text-[15px]", s.fieldErrors?.email && "border-[var(--bad)]")}
                placeholder="billing@company.co.il" defaultValue={email} autoFocus aria-invalid={!!s.fieldErrors?.email} aria-describedby={s.fieldErrors?.email ? "email-err" : undefined} />
              {s.fieldErrors?.email && <div id="email-err" className="err" role="alert">{s.fieldErrors.email}</div>}
            </label>
            <PSubmit pending={s.pending} className="btn btn-primary btn-lg h-12 w-full">{L("שליחת קוד כניסה", "Send sign-in code")}</PSubmit>
            <p className="text-[12.5px] text-ink-3">{L("נשלח קוד חד־פעמי לכתובת שרשומה אצל החברה. אין צורך בסיסמה.", "We'll email a one-time code to the address the company has on file. No password needed.")}</p>
          </>
        )}
      </PForm>
    );

  return <CodeStep email={email} next={next} throttle={throttle} sentAt={sentAt} onResent={(t) => { setThrottle(t); if (!t) setSentAt(Date.now()); }} onChangeEmail={() => { setStep("email"); setThrottle(null); }} />;
}

function CodeStep({ email, next, throttle, sentAt, onResent, onChangeEmail }: { email: string; next: string; throttle: string | null; sentAt: number; onResent: (throttle: string | null) => void; onChangeEmail: () => void }) {
  const { L } = useI18n();
  return (
    <div>
      <PForm action={verifyPortalCode} successToast={false} className="space-y-4">
        {(s) => (
          <>
            {throttle
              ? <div className="notice notice-warn" role="status">{throttle}</div>
              : (
                <div className="notice notice-info">
                  <div>
                    {L("אם הכתובת רשומה אצלנו, נשלח אליה קוד בן 6 ספרות. הקוד בתוקף ל־10 דקות.", "If this address is registered, a 6-digit code was sent to it. The code is valid for 10 minutes.")}
                    <div className="ltr mt-1 font-medium">{email}</div>
                  </div>
                </div>
              )}
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="next" value={next} />
            <label className="block">
              <span className="lbl">{L("קוד אימות", "Verification code")}</span>
              <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus aria-invalid={!!s.fieldErrors?.code}
                className={clsx("inp ltr num h-12 text-center text-[22px] tracking-[0.4em]", s.fieldErrors?.code && "border-[var(--bad)]")} placeholder="••••••"
                onChange={(e) => {
                  // six digits typed or pasted → sign in without an extra tap
                  const digits = e.target.value.replace(/\D/g, "");
                  if (digits.length === 6 && !s.pending) e.currentTarget.form?.requestSubmit();
                }} />
              {s.fieldErrors?.code && <div className="err" role="alert">{s.fieldErrors.code}</div>}
            </label>
            <PSubmit pending={s.pending} className="btn btn-primary btn-lg h-12 w-full">{L("כניסה לפורטל", "Sign in to the portal")}</PSubmit>
          </>
        )}
      </PForm>
      <div className="mt-2 flex items-center justify-between gap-2 text-[13px]">
        <button type="button" className="min-h-11 px-1 text-ink-3 hover:text-ink" onClick={onChangeEmail}>{L("שינוי כתובת", "Change address")}</button>
        <ResendButton email={email} sentAt={sentAt} onResent={onResent} />
      </div>
    </div>
  );
}

function ResendButton({ email, sentAt, onResent }: { email: string; sentAt: number; onResent: (throttle: string | null) => void }) {
  const { L } = useI18n();
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, RESEND_AFTER - Math.floor((now - sentAt) / 1000));
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; // 1:00, 0:59 … 0:01
  return (
    <button type="button" className="min-h-11 px-1 text-accent hover:underline disabled:text-ink-3 disabled:no-underline" disabled={left > 0 || busy} aria-live="polite"
      onClick={async () => {
        setBusy(true);
        const fd = new FormData(); fd.set("email", email);
        const r = await requestPortalCode({ ok: true }, fd).catch(() => null);
        setBusy(false);
        const d = r?.data as { throttled?: boolean } | undefined;
        onResent(d?.throttled ? r?.message ?? null : null);
      }}>
      {left > 0 ? <>{L("שליחת קוד חדש בעוד", "Send a new code in")} <span className="num ltr">{mmss}</span></> : L("שליחת קוד חדש", "Send a new code")}
    </button>
  );
}
