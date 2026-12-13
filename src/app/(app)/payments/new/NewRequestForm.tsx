"use client";
import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, FileDrop } from "@/components/ui/client";
import { newRequestAction } from "../actions";

type Sup = { id: string; name: string; number: string; status: string; statusLabel: string; currency: string; entityType: string; department: string; budgetOn: boolean; budgets: { id: string; label: string; rest: number }[]; blockers: { text: string; block: boolean }[]; short: string };
type Opt = { v: string; l: string };

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const symOf = (c: string) => (c === "USD" ? "$" : "₪");

export function NewRequestForm({ suppliers, preselect, kind, vatRate, lockedMonth, months, depts }: { suppliers: Sup[]; preselect: string; kind: "invoice" | "credit"; vatRate: number; lockedMonth: string | null; months: Opt[]; depts: Opt[] }) {
  const { L } = useI18n();
  const [supId, setSupId] = useState(suppliers.some((s) => s.id === preselect) ? preselect : "");
  const sup = suppliers.find((s) => s.id === supId);
  const [before, setBefore] = useState("");
  const [vat, setVat] = useState("");
  const [vatTouched, setVatTouched] = useState(false);
  const [cur, setCur] = useState(sup?.currency ?? "ILS");
  const noVat = !sup || sup.entityType === "exempt" || sup.entityType === "foreign" || cur !== "ILS";
  const b = Number(before.replace(/,/g, "")) || 0;
  const autoVat = noVat ? 0 : Math.round(b * vatRate) / 100;
  const v = vatTouched ? Number(vat.replace(/,/g, "")) || 0 : autoVat;
  const total = Math.round((b + v) * 100) / 100;
  const budget = useMemo(() => sup?.budgets ?? [], [sup]);
  const [budgetId, setBudgetId] = useState("");
  const chosen = budget.find((x) => x.id === budgetId);

  return (
    <ActionForm action={newRequestAction} className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      {(st) => {
        const fe = st.fieldErrors ?? {};
        const Err = ({ k }: { k: string }) => (fe[k] ? <div className="err">{fe[k]}</div> : null);
        return (
          <>
            <div className="card card-pad space-y-4">
              <input type="hidden" name="kind" value={kind} />
              <label className="block">
                <span className="lbl">{L("ספק", "Supplier")} *</span>
                <select name="supplierId" className="sel" value={supId} aria-invalid={!!fe.supplierId} onChange={(e) => { setSupId(e.target.value); const s = suppliers.find((x) => x.id === e.target.value); if (s) setCur(s.currency); setBudgetId(""); }} required>
                  <option value="">{L("בחירת ספק…", "Choose a supplier…")}</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.number}{s.short ? ` · ${s.short}` : ""}</option>)}
                </select>
                <Err k="supplierId" />
              </label>

              {sup && sup.blockers.length > 0 && (
                <div className={`notice ${sup.blockers.some((x) => x.block) ? "notice-bad" : "notice-warn"}`} role="status">
                  <div className="font-medium">{sup.blockers.some((x) => x.block) ? L("ההגשה לספק הזה תיחסם כרגע:", "A submission for this supplier is blocked right now:") : L("שימו לב לפני ההגשה:", "Note before submitting:")}</div>
                  <ul className="mt-1 list-disc space-y-0.5 ps-5 text-[13px]">{sup.blockers.map((x, i) => <li key={i}>{x.text}{!x.block && <span className="text-ink-3"> · {L("לא חוסם הגשה", "doesn't block submission")}</span>}</li>)}</ul>
                </div>
              )}

              {kind === "credit" && <div className="notice notice-info">{L("חשבונית זיכוי: לאחר אישור ניתן לקזז אותה מול דרישה פתוחה של אותו ספק.", "Credit note: once approved it can be offset against an open request of the same supplier.")}</div>}

              {sup?.budgetOn && (
                <label className="block">
                  <span className="lbl">{L("פרויקט ותקציב", "Project budget")}{kind === "credit" ? "" : " *"}</span>
                  <select name="budgetId" className="sel" value={budgetId} onChange={(e) => setBudgetId(e.target.value)} aria-invalid={!!fe.budgetId}>
                    <option value="">{budget.length ? L("בחירת תקציב…", "Choose a budget…") : L("אין תקציב פתוח לספק", "No open budget for this supplier")}</option>
                    {budget.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                  {fe.budgetId ? <Err k="budgetId" /> : <div className="hint">{L("בקרת תקציב פעילה: ההגשה רק מול תקציב פתוח ועד היתרה.", "Budget control is on: submit only against an open budget, up to its remaining balance.")}</div>}
                </label>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("מספר חשבונית", "Invoice number")} *</span><input name="invoiceNumber" className="inp ltr" required aria-invalid={!!fe.invoiceNumber} /><Err k="invoiceNumber" /></label>
                <label className="block"><span className="lbl">{L("תאריך חשבונית", "Invoice date")}</span><input name="invoiceDate" type="date" className="inp ltr" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                <label className="block">
                  <span className="lbl">{L("חודש חיוב", "Billing month")} *</span>
                  <select name="billingMonth" className="sel" defaultValue={months[1]?.v} aria-invalid={!!fe.billingMonth}>
                    {months.map((m) => <option key={m.v} value={m.v} disabled={!!lockedMonth && m.v <= lockedMonth}>{m.l}{lockedMonth && m.v <= lockedMonth ? ` · ${L("נעול", "locked")}` : ""}</option>)}
                  </select>
                  <Err k="billingMonth" />
                </label>
                <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span>
                  <select name="currency" className="sel" value={cur} onChange={(e) => setCur(e.target.value)}><option value="ILS">{L("שקל ₪", "ILS ₪")}</option><option value="USD">{L("דולר $", "USD $")}</option></select>
                </label>
                <label className="block"><span className="lbl">{L("סכום לפני מע״מ", "Amount before VAT")} *</span><input name="amountBeforeVat" inputMode="decimal" className="inp num ltr" value={before} onChange={(e) => setBefore(e.target.value)} required aria-invalid={!!fe.amountBeforeVat} />
                  {fe.amountBeforeVat ? <Err k="amountBeforeVat" /> : chosen && b > chosen.rest ? <div className="err">{L(`הסכום עובר את יתרת התקציב (₪${fmt(chosen.rest)})`, `Amount exceeds the remaining budget (₪${fmt(chosen.rest)})`)}</div> : null}
                </label>
                <label className="block"><span className="lbl">{L("מע״מ", "VAT")}{noVat ? ` · ${L("פטור", "exempt")}` : ` · ${vatRate}%`}</span>
                  <input name="vatAmount" inputMode="decimal" className="inp num ltr" value={vatTouched ? vat : String(autoVat)} onChange={(e) => { setVatTouched(true); setVat(e.target.value); }} aria-invalid={!!fe.vatAmount} />
                  {fe.vatAmount ? <Err k="vatAmount" /> : vatTouched && !noVat && b > 0 && Math.abs((v / b) * 100 - vatRate) > 0.6 ? <div className="hint text-warn-ink">{L(`שיעור מע״מ ${((v / b) * 100).toFixed(1)}% שונה מ־${vatRate}% — תסומן אזהרה`, `VAT rate ${((v / b) * 100).toFixed(1)}% differs from ${vatRate}% — will be flagged`)}</div> : null}
                </label>
                <label className="block"><span className="lbl">{L("מחלקה", "Department")}</span>
                  <select name="department" className="sel" key={supId} defaultValue={sup?.department ?? ""}><option value="">{L("לפי הספק", "From supplier")}</option>{depts.map((d) => <option key={d.v} value={d.v}>{d.l}</option>)}</select>
                </label>
                <div><span className="lbl">{L("סה״כ", "Total")}</span><div className="inp num ltr flex items-center bg-fill">{symOf(cur)}{fmt(total)}</div><input type="hidden" name="total" value={total} /></div>
              </div>
              <label className="block"><span className="lbl">{L("תיאור", "Description")}</span><textarea name="description" className="txt" rows={2} /></label>
            </div>

            <div className="space-y-4">
              <div className="card card-pad">
                <div className="lbl">{L("קובץ החשבונית", "Invoice file")} *</div>
                <FileDrop name="file" />
                <Err k="file" />
              </div>
              <div className="card card-pad text-[13px] text-ink-2">
                <div className="mb-2 font-medium text-ink">{L("מה יקרה בהגשה", "What happens on submit")}</div>
                <ul className="list-disc space-y-1 ps-5">
                  <li>{L("11 בדיקות אוטומטיות — חוסמת עוצרת את ההגשה ומוצגת ליד השדה", "11 automatic checks — a blocking one stops the submission and shows next to the field")}</li>
                  <li>{L("שרשרת אישורים מחושבת לפי חוקי הארגון", "Approval chain computed from the organization's rules")}</li>
                  <li>{L("ניכוי במקור ומועד תשלום מחושבים לפי הספק", "Withholding and due date computed from the supplier")}</li>
                </ul>
              </div>
              <SubmitButton size="lg" className="w-full">{kind === "credit" ? L("הגשת חשבונית זיכוי", "Submit credit note") : L("הגשת הדרישה", "Submit request")}</SubmitButton>
              {st.error && !st.ok && <div className="notice notice-bad">{st.error}</div>}
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
