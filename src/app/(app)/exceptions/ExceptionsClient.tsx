"use client";
import { useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { reauthAction } from "@/app/(auth)/actions";
import { decideExceptionAction, verifyBankAction } from "./actions";

type Opt = { v: string; l: string };

export function ExFilters({ values, types, sevs, owners }: { values: Record<string, string>; types: Opt[]; sevs: Opt[]; owners: Opt[] }) {
  const { L } = useI18n();
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string) => { const u = new URLSearchParams(sp.toString()); if (v) u.set(k, v); else u.delete(k); router.push(`${path}?${u.toString()}`, { scroll: false }); };
  const S = ({ k, opts, all }: { k: string; opts: Opt[]; all: string }) => (
    <div className="w-[170px]"><select className="sel inp-sm" value={values[k]} onChange={(e) => set(k, e.target.value)} aria-label={all}><option value="">{all}</option>{opts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select></div>
  );
  return (
    <div className="flex flex-wrap gap-2">
      <S k="type" opts={types} all={L("כל הסוגים", "All types")} />
      <S k="sev" opts={sevs} all={L("כל החומרות", "All severities")} />
      <S k="owner" opts={owners} all={L("כל האחראים", "All owners")} />
    </div>
  );
}

/** Nothing is pre-selected: the decision is a deliberate choice, and the submit stays disabled until one is made. */
export function ExceptionDecision({ id, options }: { id: string; options: { v: string; l: string; hint: string }[] }) {
  const { L } = useI18n();
  const [d, setD] = useState("");
  return (
    <ActionForm action={decideExceptionAction} className="space-y-3">
      {(st) => (
        <>
          <input type="hidden" name="id" value={id} />
          <div className="space-y-2">
            {options.map((o) => (
              <label key={o.v} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${d === o.v ? "border-accent-200 bg-accent-50" : "border-line"}`}>
                <input type="radio" name="decision" value={o.v} checked={d === o.v} onChange={() => setD(o.v)} className="mt-1" />
                <span><span className="block text-[13.5px] font-medium">{o.l}</span><span className="block text-[12.5px] text-ink-3">{o.hint}</span></span>
              </label>
            ))}
          </div>
          <label className="block"><span className="lbl">{L("נימוק — חובה לכל החלטה", "Reason — required for every decision")}</span><textarea name="note" className="txt" rows={3} aria-invalid={!!st.fieldErrors?.note} />{st.fieldErrors?.note && <div className="err">{st.fieldErrors.note}</div>}</label>
          {st.fieldErrors?.decision && <div className="err">{st.fieldErrors.decision}</div>}
          <SubmitButton className="w-full" disabled={!d}>{L("תיעוד ההחלטה וסגירה", "Record decision & close")}</SubmitButton>
          {!d && <div className="text-center text-[12px] text-ink-3">{L("יש לבחור החלטה", "Choose a decision")}</div>}
          <div className="text-[12px] text-ink-3">{L("ההחלטה, הנימוק, השעה וזהות המחליט נשמרים ביומן הביקורת ואינם ניתנים לשינוי.", "The decision, reason, time and decider are stored in the audit log and cannot be changed.")}</div>
        </>
      )}
    </ActionForm>
  );
}

export function ReauthForm() {
  const { L } = useI18n();
  return (
    <ActionForm action={reauthAction} className="space-y-2">
      {(st) => (
        <>
          <div className="text-[13px] text-ink-2">{L("פעולה רגישה: הזינו שוב את הסיסמה כדי לאשר את זהותכם (תקף ל־15 דקות).", "Sensitive action: re-enter your password to confirm your identity (valid for 15 minutes).")}</div>
          <div className="flex gap-2">
            <input type="password" name="password" className="inp flex-1" autoComplete="current-password" placeholder={L("סיסמה", "Password")} aria-invalid={!st.ok} />
            <SubmitButton>{L("אימות זהות", "Confirm identity")}</SubmitButton>
          </div>
          {!st.ok && st.error && <div className="err">{st.error}</div>}
        </>
      )}
    </ActionForm>
  );
}

export function BankDecision({ id, contacts, blockedReason }: { id: string; contacts: string[]; blockedReason: string | null }) {
  const { L } = useI18n();
  const [d, setD] = useState<"verified" | "rejected">("verified");
  return (
    <ActionForm action={verifyBankAction} className="space-y-3">
      {(st) => {
        const fe = st.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="id" value={id} />
            <div className="space-y-2">
              <label className="flex items-start gap-2.5 text-[13.5px]"><input type="checkbox" name="docOk" className="chk mt-0.5" />{L("אישור בעלות חשבון הועלה ותואם לשם הספק", "Account ownership document uploaded and matches the supplier name")}</label>
              {fe.docOk && <div className="err">{fe.docOk}</div>}
              <label className="flex items-start gap-2.5 text-[13.5px]"><input type="checkbox" name="phoneOk" className="chk mt-0.5" />{L("אימות טלפוני בוצע מול איש קשר מתועד", "Phone verification done with a documented contact")}</label>
              {fe.phoneOk && <div className="err">{fe.phoneOk}</div>}
              <div className="ps-6">
                <select name="contact" className="sel inp-sm" defaultValue="">
                  <option value="">{L("מול מי בוצע האימות…", "Verified with…")}</option>
                  {contacts.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                {fe.contact && <div className="err">{fe.contact}</div>}
                <div className="hint">{L("רק מספר שתועד בתיק הספק לפני הבקשה — לא מספר שהופיע בבקשה עצמה", "Only a number on file before the request — never one supplied with the request")}</div>
              </div>
              <label className="flex items-start gap-2.5 text-[13.5px]"><input type="checkbox" name="notMe" className="chk mt-0.5" />{L("אני מאשר/ת שאיני מי שהזין את הפרטים", "I confirm I am not the person who entered these details")}</label>
              {fe.notMe && <div className="err">{fe.notMe}</div>}
            </div>
            <div className="seg w-full">
              <button type="button" className="flex-1 justify-center" aria-pressed={d === "verified"} onClick={() => setD("verified")}>{L("אימות והפעלה", "Verify & activate")}</button>
              <button type="button" className="flex-1 justify-center" aria-pressed={d === "rejected"} onClick={() => setD("rejected")}>{L("דחייה — חשד להתחזות", "Reject — suspected fraud")}</button>
            </div>
            <input type="hidden" name="decision" value={d} />
            <label className="block"><span className="lbl">{L("נימוק — חובה לכל החלטה", "Reason — required for every decision")}</span><textarea name="note" className="txt" rows={2} aria-invalid={!!fe.note} />{fe.note && <div className="err">{fe.note}</div>}</label>
            {d === "rejected" && <div className="notice notice-bad">{L("דחייה תחסום את הספק (״חשד להתחזות״), תוציא את תשלומיו מאצוות התשלום ותתריע למנהלי המערכת.", "Rejecting blocks the supplier (\"suspected impersonation\"), pulls its payments from batches and alerts the admins.")}</div>}
            <SubmitButton variant={d === "verified" ? "ok" : "danger"} className="w-full" disabled={!!blockedReason}>{d === "verified" ? L("אימות החשבון", "Verify account") : L("דחיית השינוי", "Reject change")}</SubmitButton>
            {blockedReason && <div className="err">{blockedReason}</div>}
            {!st.ok && st.error && !st.fieldErrors && <div className="err">{st.error}</div>}
          </>
        );
      }}
    </ActionForm>
  );
}
