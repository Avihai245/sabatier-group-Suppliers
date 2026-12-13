"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { saveOrgAction, saveSourceAccountsAction } from "./actions";

type Org = { name: string; nameEn: string; legalId: string; defaultCurrency: string; vatRate: number; usdRate: number; defaultTerms: number; slaDays: number };

export function OrgDetailsForm({ org, editable }: { org: Org; editable: boolean }) {
  const { L } = useI18n();
  return (
    <ActionForm action={saveOrgAction}>
      {(s) => {
        const fe = s.fieldErrors ?? {};
        const F = ({ name, label, hint, type = "text", ltr, def, step }: { name: keyof Org; label: string; hint?: string; type?: string; ltr?: boolean; def: string | number; step?: string }) => (
          <label className="block">
            <span className="lbl">{label}</span>
            <input name={name} type={type} step={step} defaultValue={def} disabled={!editable} className={`inp ${ltr ? "ltr" : ""}`} aria-invalid={!!fe[name]} />
            {fe[name] ? <div className="err">{fe[name]}</div> : hint ? <div className="hint">{hint}</div> : null}
          </label>
        );
        return (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {F({ name: "name", label: L("שם החברה", "Company name"), def: org.name })}
              {F({ name: "nameEn", label: L("שם באנגלית", "Name in English"), def: org.nameEn, ltr: true })}
              {F({ name: "legalId", label: L("ח.פ", "Company ID"), def: org.legalId, ltr: true })}
              <label className="block">
                <span className="lbl">{L("מטבע ברירת מחדל", "Default currency")}</span>
                <select name="defaultCurrency" defaultValue={org.defaultCurrency} disabled={!editable} className="sel inp">
                  <option value="ILS">ILS ₪</option><option value="USD">USD $</option><option value="EUR">EUR €</option>
                </select>
              </label>
              {F({ name: "vatRate", label: L("שיעור מע״מ (%)", "VAT rate (%)"), def: org.vatRate, type: "number", step: "0.1", ltr: true })}
              {F({ name: "usdRate", label: L("שער דולר", "USD rate"), def: org.usdRate, type: "number", step: "0.0001", ltr: true, hint: L("משמש להמרת דרישות בדולר לשקלים בחוקים ובדוחות", "Used to convert USD requests to ILS in rules and reports") })}
              {F({ name: "defaultTerms", label: L("תנאי תשלום ברירת מחדל (שוטף+)", "Default payment terms (EOM+)"), def: org.defaultTerms, type: "number", ltr: true })}
              {F({ name: "slaDays", label: L("זמן יעד לשלב אישור (ימים)", "Approval step SLA (days)"), def: org.slaDays, type: "number", ltr: true, hint: L("אחרי זמן היעד — תזכורת; אחרי פי 2 — הסלמה", "After SLA — reminder; after 2× — escalation") })}
            </div>
            {editable && <div className="flex justify-end"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>}
          </div>
        );
      }}
    </ActionForm>
  );
}

type Acc = { id: string; label: string; bank: string; branch: string; account: string; currency: string };

export function SourceAccountsEditor({ initial, editable, authed }: { initial: Acc[]; editable: boolean; authed: boolean }) {
  const { L } = useI18n();
  const [rows, setRows] = useState<Acc[]>(initial);
  const set = (i: number, k: keyof Acc, v: string) => setRows((r) => r.map((x, idx) => (idx === i ? { ...x, [k]: v } : x)));
  return (
    <ActionForm action={saveSourceAccountsAction}>
      <input type="hidden" name="accounts" value={JSON.stringify(rows)} />
      <div className="scroll-x">
        <table className="tbl">
          <thead><tr><th>{L("תיאור", "Label")}</th><th>{L("בנק", "Bank")}</th><th>{L("סניף", "Branch")}</th><th>{L("חשבון", "Account")}</th><th>{L("מטבע", "Currency")}</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id || i}>
                <td><input className="inp inp-sm min-w-[220px]" value={r.label} disabled={!editable} onChange={(e) => set(i, "label", e.target.value)} aria-label={L("תיאור", "Label")} /></td>
                <td><input className="inp inp-sm ltr w-16" value={r.bank} disabled={!editable} onChange={(e) => set(i, "bank", e.target.value)} aria-label={L("בנק", "Bank")} /></td>
                <td><input className="inp inp-sm ltr w-20" value={r.branch} disabled={!editable} onChange={(e) => set(i, "branch", e.target.value)} aria-label={L("סניף", "Branch")} /></td>
                <td><input className="inp inp-sm ltr w-32" value={r.account} disabled={!editable} onChange={(e) => set(i, "account", e.target.value)} aria-label={L("חשבון", "Account")} /></td>
                <td>
                  <select className="sel inp-sm" value={r.currency} disabled={!editable} onChange={(e) => set(i, "currency", e.target.value)} aria-label={L("מטבע", "Currency")}>
                    <option>ILS</option><option>USD</option><option>EUR</option>
                  </select>
                </td>
                <td className="text-end">{editable && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows((x) => x.filter((_, idx) => idx !== i))}>{L("הסרה", "Remove")}</button>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="text-center text-ink-3">{L("אין חשבונות מקור", "No source accounts")}</td></tr>}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setRows((x) => [...x, { id: "", label: "", bank: "", branch: "", account: "", currency: "ILS" }])}>+ {L("חשבון", "Account")}</button>
          <div className="flex-1" />
          {!authed && <span className="text-[12.5px] text-warn-ink">{L("שמירה דורשת אימות מחדש (למעלה)", "Saving requires re-authentication (above)")}</span>}
          <SubmitButton size="sm" disabled={!authed}>{L("שמירת חשבונות", "Save accounts")}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
