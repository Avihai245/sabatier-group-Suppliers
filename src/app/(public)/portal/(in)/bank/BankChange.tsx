"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { ActionForm, SubmitButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../../_components/PForm";
import { BankPicker } from "../../_components/BankPicker";
import type { ActionResult } from "@/lib/action";
import { sendBankCode, verifyBankCode, submitBankChange } from "../actions";

type Step = "start" | "code" | "form" | "done";

export function BankChange({ initialStep, emailMasked, foreign, supplierName }: { initialStep: Step; emailMasked: string; foreign: boolean; supplierName: string }) {
  const { L } = useI18n();
  const [step, setStep] = useState<Step>(initialStep);
  const [bank, setBank] = useState("");
  const next = (r: ActionResult) => { const s = (r.data as { step?: Step } | undefined)?.step; if (s) setStep(s === ("start" as Step) ? "start" : s); };

  if (step === "start")
    return (
      <ActionForm action={sendBankCode} onDone={next} className="space-y-3">
        <ol className="list-inside list-decimal space-y-1 text-[13px] text-ink-2">
          <li>{L("אימות זהות בקוד חד־פעמי שיישלח למייל", "Verify your identity with a one-time code sent by email")}</li>
          <li>{L("הזנת פרטי החשבון החדש וצירוף אישור בעלות", "Enter the new account and attach proof of ownership")}</li>
          <li>{L("צוות הכספים מאמת (כולל בטלפון). עד לאימות לא יבוצעו תשלומים.", "The finance team verifies it (including by phone). No payments are made until it is verified.")}</li>
        </ol>
        <SubmitButton><ShieldCheck size={15} strokeWidth={1.6} />{L("שליחת קוד אימות", "Send verification code")}{emailMasked ? <span className="ltr text-[12px] opacity-80"> · {emailMasked}</span> : null}</SubmitButton>
      </ActionForm>
    );

  if (step === "code")
    return (
      <ActionForm action={verifyBankCode} onDone={next} className="max-w-sm space-y-3">
        {(s) => (
          <>
            <div className="notice notice-info"><div>{L("שלחנו קוד בן 6 ספרות אל", "We emailed a 6-digit code to")} <span className="ltr inline-block">{emailMasked}</span></div></div>
            <label className="block"><span className="lbl">{L("קוד אימות", "Verification code")}</span>
              <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus className="inp ltr num h-12 text-center text-[20px] tracking-[0.35em]" />
              {s.fieldErrors?.code && <div className="err">{s.fieldErrors.code}</div>}</label>
            <div className="flex gap-2"><SubmitButton>{L("אימות", "Verify")}</SubmitButton><button type="button" className="btn btn-ghost" onClick={() => setStep("start")}>{L("שליחה מחדש", "Resend")}</button></div>
          </>
        )}
      </ActionForm>
    );

  if (step === "done")
    return <div className="notice notice-ok">{L("הבקשה נשלחה לאימות צוות הכספים. עד לאימות לא יבוצעו תשלומים. שלחנו אישור לכל אנשי הקשר שלכם.", "Your request was sent to the finance team. No payments are made until it is verified. We emailed a confirmation to all your contacts.")}</div>;

  return (
    <PForm action={submitBankChange} onDone={next} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <div className="notice notice-ok"><ShieldCheck size={16} strokeWidth={1.6} className="mt-0.5 shrink-0" />{L("הזהות אומתה. יש להשלים את הבקשה תוך 15 דקות.", "Identity verified. Complete the request within 15 minutes.")}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              {foreign
                ? <label className="block"><span className="lbl">{L("שם הבנק", "Bank name")}</span><input name="bankName" className="inp h-11" />{e.bankName && <div className="err">{e.bankName}</div>}</label>
                : <div className="sm:col-span-2" data-field="bankName"><span className="lbl">{L("בנק", "Bank")}</span><BankPicker value={bank} onChange={(v) => setBank(v)} names={{ name: "bankName", code: "bankCode" }} invalid={!!(e.bankName || e.bankCode)} error={e.bankName || e.bankCode} /></div>}
              {!foreign && <label className="block"><span className="lbl">{L("מספר סניף", "Branch")}</span><input name="branch" inputMode="numeric" maxLength={4} className="inp ltr num h-11" placeholder="600" onInput={(ev) => { ev.currentTarget.value = ev.currentTarget.value.replace(/\D/g, ""); }} />{e.branch && <div className="err">{e.branch}</div>}</label>}
              <label className="block"><span className="lbl">{L("מספר חשבון", "Account number")}</span><input name="accountNumber" className="inp ltr num h-11" autoComplete="off" inputMode={foreign ? "text" : "numeric"} maxLength={20}
                onInput={foreign ? undefined : (ev) => { ev.currentTarget.value = ev.currentTarget.value.replace(/\D/g, ""); }} />{e.accountNumber ? <div className="err">{e.accountNumber}</div> : !foreign ? <div className="hint">{L("ספרות בלבד", "Digits only")}</div> : null}</label>
              {foreign && <label className="block"><span className="lbl">IBAN</span><input name="iban" className="inp ltr h-11" />{e.iban && <div className="err">{e.iban}</div>}</label>}
              {foreign && <label className="block"><span className="lbl">SWIFT</span><input name="swift" className="inp ltr h-11" />{e.swift && <div className="err">{e.swift}</div>}</label>}
              <label className="block sm:col-span-2"><span className="lbl">{L("שם בעל החשבון", "Account holder")}</span><input name="holderName" className="inp h-11" defaultValue={supplierName} />
                {e.holderName ? <div className="err">{e.holderName}</div> : <div className="hint">{L("חייב להתאים לשם הספק כפי שרשום בחברה", "Must match the supplier name registered with the company")}</div>}</label>
            </div>
            <div data-field="file"><span className="lbl">{L("אישור בעלות על החשבון", "Proof of account ownership")}</span><FileDrop name="file" hint={L("אישור ניהול חשבון מהבנק או צ׳ק מבוטל · PDF/JPG/PNG", "Bank letter or cancelled cheque · PDF/JPG/PNG")} />{e.file && <div className="err">{e.file}</div>}</div>
            {!s.ok && s.error && <div className="notice notice-bad">{s.error}{(s.data as { step?: string } | undefined)?.step === "start" && <button type="button" className="btn btn-sm ms-2" onClick={() => setStep("start")}>{L("אימות מחדש", "Verify again")}</button>}</div>}
            <PSubmit pending={s.pending} className="btn btn-primary btn-lg">{L("שליחת הבקשה לאימות", "Send for verification")}</PSubmit>
          </>
        );
      }}
    </PForm>
  );
}
