"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton, ModalButton } from "@/components/ui/client";
import { SignWorkspace, type WField } from "@/components/signature/SignWorkspace";
import { PdfPages } from "@/components/signature/pdf-client";
import { useI18n } from "@/i18n/client";
import { setLang } from "@/app/actions/prefs";
import { requestCode, verifyCode, signDocument, declineDocument } from "./actions";

export function LangSwitch() {
  const { locale } = useI18n();
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <button type="button" className="btn btn-ghost btn-sm" disabled={p} onClick={() => start(async () => { await setLang(locale === "en" ? "he" : "en"); router.refresh(); })}>
      {locale === "en" ? "עברית" : "English"}
    </button>
  );
}

type Props = { token: string; mode: "sign" | "completed"; verified: boolean; signerName: string; maskedEmail: string; finalHash: string; signedAt: string; roleLabel?: string; orgName?: string; fields?: WField[] };

export function SignFlow(p: Props) {
  if (!p.verified) return <Identity {...p} />;
  return p.mode === "completed" ? <Completed {...p} /> : <Sign {...p} />;
}

function Identity({ token, maskedEmail, mode }: Props) {
  const { L } = useI18n();
  const [sent, setSent] = useState(false);
  return (
    <div className="card card-pad space-y-4">
      <div>
        <div className="text-[12px] text-ink-3">{L("שלב 1 מתוך 2", "Step 1 of 2")}</div>
        <h2 className="mt-1 text-[18px]">{L("אימות זהות", "Verify your identity")}</h2>
        <p className="mt-1 text-[14px] text-ink-2" data-testid="otp-status">{sent
          ? L(`נשלח אליך קוד ל־${maskedEmail}. הקוד בתוקף ל־10 דקות.`, `We sent a code to ${maskedEmail}. The code is valid for 10 minutes.`)
          : mode === "completed"
            ? L(`להורדת העותק החתום נשלח קוד חד־פעמי ל־${maskedEmail} — לחצו לשליחה.`, `To download the signed copy we'll send a one-time code to ${maskedEmail} — click to send.`)
            : L(`לפני הצפייה והחתימה נשלח קוד חד־פעמי ל־${maskedEmail} — לחצו לשליחה.`, `Before you view and sign we'll send a one-time code to ${maskedEmail} — click to send.`)}</p>
      </div>
      <ActionForm action={requestCode} onDone={() => setSent(true)}>
        <input type="hidden" name="token" value={token} />
        <SubmitButton variant={sent ? "ghost" : "primary"} className={sent ? "" : "w-full sm:w-auto"}>{sent ? L("שליחת קוד חדש", "Send a new code") : L("שליחת קוד אימות", "Send verification code")}</SubmitButton>
      </ActionForm>
      {sent && (
        <ActionForm action={verifyCode}>
          {(s) => (
            <div className="space-y-2 border-t border-line pt-4">
              <input type="hidden" name="token" value={token} />
              <label className="block">
                <span className="lbl">{L("קוד בן 6 ספרות", "6-digit code")}</span>
                <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required autoFocus
                  className="inp num ltr h-12 max-w-[220px] text-center text-[22px] tracking-[0.4em]" />
              </label>
              {s.fieldErrors?.code && <div className="err">{s.fieldErrors.code}</div>}
              <SubmitButton>{L("אימות והמשך", "Verify & continue")}</SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </div>
  );
}

function Sign({ token, signerName, roleLabel, orgName, fields = [] }: Props) {
  const { L } = useI18n();
  return (
    <SignWorkspace
      pdfUrl={`/api/sign/${token}/pdf`} fields={fields} signerName={signerName} action={signDocument} hidden={{ token }} maxWidth={760}
      stepLabel={L("שלב 2 מתוך 2", "Step 2 of 2")} title={`${L("מילוי וחתימה", "Fill in & sign")}${roleLabel ? ` · ${roleLabel}` : ""}`}
      consentText={L(`קראתי את המסמך ואני מסכים/ה לחתום עליו באופן אלקטרוני מול ${orgName ?? "החברה"}. חתימה זו מחייבת כחתימה בכתב יד.`, `I have read the document and agree to sign it electronically with ${orgName ?? "the company"}. This signature is binding like a handwritten one.`)}
      recordedHint={L("יתועדו: השם, מועד החתימה, כתובת הרשת והדפדפן, אימות האימייל, השדות שמולאו וקוד אימות של המסמך.", "Recorded: your name, the time, network address and browser, email verification, the fields you filled and a verification code for the document.")}
      submitLabel={L("חתימה על המסמך", "Sign the document")} secondary={<DeclineButton token={token} />}
    />
  );
}

function DeclineButton({ token }: { token: string }) {
  const { L } = useI18n();
  const router = useRouter();
  return (
    <ModalButton label={L("סירוב לחתום", "Decline to sign")} title={L("סירוב לחתום על המסמך", "Decline to sign")} variant="ghost">
      {(close) => (
        <ActionForm action={declineDocument} onDone={() => { close(); router.refresh(); }}>
          {(s) => (
            <div className="space-y-3">
              <input type="hidden" name="token" value={token} />
              <p className="text-[13.5px] text-ink-2">{L("הנימוק יישלח לחברה וייחשב כסירוב. החברה תוכל לשלוח גרסה מתוקנת.", "The reason is sent to the company. They can send a corrected version.")}</p>
              <label className="block"><span className="lbl">{L("נימוק", "Reason")}</span><textarea name="reason" rows={3} className="txt" required minLength={3} />{s.fieldErrors?.reason && <div className="err">{s.fieldErrors.reason}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("חזרה", "Back")}</button><SubmitButton variant="danger">{L("שליחת סירוב", "Send decline")}</SubmitButton></div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

function Completed({ token, finalHash, signedAt }: Props) {
  const { L } = useI18n();
  const pdf = `/api/sign/${token}/pdf`;
  return (
    <div className="space-y-5">
      <div className="notice notice-ok">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{L("החוזה נחתם על ידי כל הצדדים", "Signed by all parties")}</div>
          <div className="mt-0.5 opacity-90">{signedAt && <>{L("חתמת", "You signed")} <span className="num">{signedAt}</span> · </>}{L("קוד אימות המסמך:", "Document verification code:")} <span className="ltr num break-all">{finalHash}</span></div>
        </div>
        <a href={`${pdf}?download=1`} className="btn btn-ok btn-sm shrink-0">{L("הורדת העותק החתום", "Download signed copy")}</a>
      </div>
      <section className="card"><div className="max-h-[75vh] overflow-y-auto bg-fill/50 p-3 sm:p-4"><PdfPages url={pdf} maxWidth={760} /></div></section>
    </div>
  );
}
