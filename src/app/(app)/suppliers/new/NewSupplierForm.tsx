"use client";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { CATEGORIES, DEPARTMENTS, ENTITY_TYPES } from "@/lib/status";
import { createSupplierAction } from "../actions";
import type { DupHit } from "../_lib/server";
import { termsLabel } from "@/lib/format";

export const IL_BANKS = ["לאומי (10)", "הפועלים (12)", "דיסקונט (11)", "מזרחי טפחות (20)", "הבינלאומי (31)", "מרכנתיל (17)", "ירושלים (54)", "יהב (04)", "מסד (46)", "וואן זירו (18)"];

export function DupList({ dups }: { dups: DupHit[] }) {
  const { L } = useI18n();
  if (!dups?.length) return null;
  const f = (x: DupHit) => ({ legalId: L("אותו ח.פ / ע.מ", "same company ID"), email: L("אותו אימייל", "same email"), bank: L("אותו חשבון בנק", "same bank account") })[x.field];
  return (
    <div className="notice notice-bad">
      <div>
        <div className="font-medium">{L("הספק כבר קיים במערכת — לא נוצר ספק שני", "This supplier already exists — no second supplier was created")}</div>
        <ul className="mt-1 space-y-0.5">
          {dups.map((d, i) => <li key={i}><Link href={`/suppliers/${d.id}`} className="underline"><span className="ltr">{d.number}</span> · {d.name}</Link> — {f(d)}</li>)}
        </ul>
      </div>
    </div>
  );
}

export function NewSupplierForm({ owners, me, defaultTerms, canBank = true }: { owners: { id: string; name: string }[]; me: string; defaultTerms: number; canBank?: boolean }) {
  const { L, locale } = useI18n();
  const [v, setV] = useState<Record<string, string>>({ entityType: "company", ownerId: me, currency: "ILS", paymentTerms: String(defaultTerms), withholdingRate: "0" });
  const [portal, setPortal] = useState(false);
  const entity = v.entityType;
  const foreign = entity === "foreign";
  const bind = (k: string) => ({ name: k, value: v[k] ?? "", onChange: (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: ev.target.value })) });
  return (
    <ActionForm action={createSupplierAction} className="space-y-4">
      {(st) => {
        const e = st.fieldErrors ?? {};
        const F = ({ name, label, type = "text", req, ltr, ph }: { name: string; label: string; type?: string; req?: boolean; ltr?: boolean; def?: string; ph?: string }) => (
          <label className="block" key={name}>
            <span className="lbl">{label}{req && " *"}</span>
            <input {...bind(name)} type={type} required={req} placeholder={ph} className={`inp ${ltr ? "ltr" : ""}`} aria-invalid={!!e[name]} />
            {e[name] && <div className="err">{e[name]}</div>}
          </label>
        );
        return (
          <>
            {!st.ok && (st.data as { duplicates?: DupHit[] } | undefined)?.duplicates && <DupList dups={(st.data as { duplicates: DupHit[] }).duplicates} />}
            <section className="card card-pad">
              <h3 className="mb-3 text-[15px]">{L("פרטי העסק", "Business details")}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {F({ name: "name", label: L("שם הספק", "Supplier name"), req: true })}
                <label className="block"><span className="lbl">{L("סוג ישות", "Entity type")} *</span>
                  <select {...bind("entityType")} className="sel">
                    {Object.entries(ENTITY_TYPES).map(([k, v]) => <option key={k} value={k}>{locale === "en" ? v[1] : v[0]}</option>)}
                  </select></label>
                {F({ name: "legalId", label: foreign ? L("מספר רישום / EIN", "Registration no. / EIN") : L("ח.פ / ע.מ", "Company / dealer ID"), req: !foreign, ltr: true, ph: foreign ? "" : "514882301" })}
                {F({ name: "taxFileNo", label: L("תיק ניכויים", "Withholding file no."), ltr: true })}
                <label className="block"><span className="lbl">{L("קטגוריה", "Category")}</span>
                  <select {...bind("category")} className="sel"><option value="">—</option>{CATEGORIES.map((c) => <option key={c[0]} value={c[0]}>{locale === "en" ? c[2] : c[1]}</option>)}</select></label>
                <label className="block"><span className="lbl">{L("מחלקה", "Department")}</span>
                  <select {...bind("department")} className="sel"><option value="">—</option>{DEPARTMENTS.map((c) => <option key={c[0]} value={c[0]}>{locale === "en" ? c[2] : c[1]}</option>)}</select></label>
                <label className="block"><span className="lbl">{L("אחראי", "Owner")}</span>
                  <select {...bind("ownerId")} className="sel">{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
                {F({ name: "address", label: L("כתובת", "Address") })}
              </div>
            </section>
            <section className="card card-pad">
              <h3 className="mb-3 text-[15px]">{L("איש קשר", "Contact")}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {F({ name: "contactName", label: L("שם איש קשר", "Contact name") })}
                {F({ name: "email", type: "email", label: L("אימייל", "Email"), req: portal, ltr: true })}
                {F({ name: "phone", label: L("טלפון", "Phone"), ltr: true })}
              </div>
            </section>
            <section className="card card-pad">
              <h3 className="mb-3 text-[15px]">{L("תנאים ומס", "Terms & tax")}</h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span><select {...bind("currency")} className="sel"><option>ILS</option><option>USD</option><option>EUR</option></select></label>
                <label className="block"><span className="lbl">{L("תנאי תשלום (שוטף+)", "Payment terms (net days)")}</span>
                  <select {...bind("paymentTerms")} className="sel">{[0, 15, 30, 45, 60, 90].map((n) => <option key={n} value={n}>{termsLabel(n, locale)}</option>)}</select>
                  {e.paymentTerms && <div className="err">{e.paymentTerms}</div>}</label>
                {F({ name: "withholdingRate", type: "number", label: L("ניכוי במקור %", "Withholding %"), def: "0", ltr: true })}
                {F({ name: "withholdingUntil", type: "date", label: L("אישור ניכוי בתוקף עד", "Certificate valid until"), ltr: true })}
              </div>
            </section>
            {canBank && <section className="card card-pad">
              <h3 className="text-[15px]">{L("פרטי בנק (אופציונלי)", "Bank details (optional)")}</h3>
              <p className="mb-3 mt-1 text-[12.5px] text-ink-3">{L("החשבון יישמר כ״ממתין לאימות״ ותיפתח חריגת שינוי בנק. תשלומים חסומים עד שמשתמש אחר יאמת.", "The account is saved as pending verification and a bank-change exception is opened. Payments stay blocked until another user verifies it.")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {foreign ? F({ name: "bankName", label: L("שם הבנק", "Bank name") }) : (
                  <label className="block"><span className="lbl">{L("בנק", "Bank")}</span>
                    <select {...bind("bankName")} className="sel"><option value="">—</option>{IL_BANKS.map((b) => <option key={b}>{b}</option>)}</select>
                    {e.bankName && <div className="err">{e.bankName}</div>}</label>
                )}
                {foreign ? F({ name: "iban", label: "IBAN", ltr: true }) : F({ name: "branch", label: L("סניף", "Branch"), ltr: true })}
                {foreign ? F({ name: "swift", label: "SWIFT", ltr: true }) : F({ name: "accountNumber", label: L("מספר חשבון", "Account number"), ltr: true })}
                {F({ name: "holderName", label: L("שם בעל החשבון", "Account holder") })}
              </div>
              {foreign && e.accountNumber && <div className="err mt-2">{e.accountNumber}</div>}
            </section>}
            <section className="card card-pad">
              <label className="flex items-start gap-2.5">
                <input type="checkbox" name="sendPortal" className="chk mt-0.5" checked={portal} onChange={(ev) => setPortal(ev.target.checked)} />
                <span><span className="font-medium">{L("שליחת מייל גישה לפורטל הספקים", "Send supplier portal access email")}</span>
                  <span className="block text-[12.5px] text-ink-3">{L("הפורטל ייפתח לספק והוא יקבל קישור לכניסה בקוד חד־פעמי, כדי להשלים מסמכים ולהגיש דרישות.", "The portal is enabled and the supplier receives a one-time-code login link to complete documents and submit requests.")}</span></span>
              </label>
            </section>
            <div className="flex justify-end gap-2">
              <Link href="/suppliers" className="btn btn-ghost">{L("ביטול", "Cancel")}</Link>
              <SubmitButton>{L("יצירת ספק", "Create supplier")}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
