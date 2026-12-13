"use client";
// Israeli bank picker (all banks with their codes + "בנק אחר" with a typed name and code). Used by the onboarding
// wizard and the portal bank-change form. With `names` it also renders hidden inputs for a plain form post.
import { useState } from "react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { ISRAELI_BANKS, bankByCode, bankAnswer, parseBankAnswer } from "@/lib/banks";

const OTHER = "__other";

export function BankPicker({ value, onChange, names, error, id, invalid }: {
  value: string; // stored answer "בנק לאומי (10)" or ""
  onChange: (answer: string, parts: { name: string; code: string }) => void;
  names?: { name: string; code: string }; // hidden inputs for form posts
  error?: string; id?: string; invalid?: boolean;
}) {
  const { L, locale } = useI18n();
  const cur = parseBankAnswer(value);
  const known = bankByCode(cur.code);
  const [other, setOther] = useState(!!value && !known);
  const [oName, setOName] = useState(!known ? cur.name : "");
  const [oCode, setOCode] = useState(!known ? cur.code : "");
  const sel = other ? OTHER : known?.code ?? "";
  const emit = (name: string, code: string) => onChange(name && code ? bankAnswer(name, code) : name ? name : "", { name, code });

  return (
    <div className="space-y-2">
      <select id={id} className={clsx("sel h-11", invalid && "border-[var(--bad)]")} value={sel} aria-invalid={invalid}
        onChange={(e) => {
          const v = e.target.value;
          if (v === OTHER) { setOther(true); emit(oName, oCode); return; }
          setOther(false);
          const b = ISRAELI_BANKS.find((x) => x.code === v);
          emit(b ? b.he : "", b ? b.code : "");
        }}>
        <option value="">{L("בחירת בנק…", "Choose a bank…")}</option>
        {ISRAELI_BANKS.map((b) => <option key={b.code} value={b.code}>{locale === "en" ? b.en : b.he} ({b.code})</option>)}
        <option value={OTHER}>{L("בנק אחר…", "Another bank…")}</option>
      </select>
      {other && (
        <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
          <label className="block"><span className="mb-1 block text-[11.5px] text-ink-3">{L("שם הבנק", "Bank name")}</span>
            <input className="inp h-11" value={oName} maxLength={60} onChange={(e) => { setOName(e.target.value); emit(e.target.value, oCode); }} /></label>
          <label className="block"><span className="mb-1 block text-[11.5px] text-ink-3">{L("קוד בנק", "Bank code")}</span>
            <input className="inp ltr num h-11" inputMode="numeric" maxLength={3} value={oCode} onChange={(e) => { const c = e.target.value.replace(/\D/g, "").slice(0, 3); setOCode(c); emit(oName, c); }} /></label>
        </div>
      )}
      {names && (
        <>
          <input type="hidden" name={names.name} value={other ? oName : known?.he ?? ""} />
          <input type="hidden" name={names.code} value={other ? oCode : known?.code ?? ""} />
        </>
      )}
      {error && <div className="err">{error}</div>}
    </div>
  );
}
