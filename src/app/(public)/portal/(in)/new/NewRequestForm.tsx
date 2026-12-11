"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import clsx from "clsx";
import { Sparkles, CheckCircle2 } from "lucide-react";
import { FileDrop, useToast } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";
import { extractDraftInvoice, submitPortalRequest, type DraftInvoice } from "../actions";

type Flag = { code: string; severity: "block" | "warn"; he: string; en: string };
type Props = {
  supplier: { currency: string; vatApplies: boolean; entityType: string };
  vatRate: number; lockedMonth: string | null; lockedLabel: string | null; currentMonth: string;
  budgetRequired: boolean; ownerName: string;
  budgets: { id: string; label: string; remaining: number }[];
};

const fmt = (n: number, cur: string) => (cur === "USD" ? "$" : "₪") + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toNum = (s: string) => { const n = Number(String(s).replace(/[,\s₪$]/g, "")); return s.trim() === "" || !isFinite(n) ? NaN : n; };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function NewRequestForm({ supplier, vatRate, lockedMonth, lockedLabel, currentMonth, budgetRequired, ownerName, budgets }: Props) {
  const { L, locale } = useI18n();
  const toast = useToast();
  const [draft, setDraft] = useState<DraftInvoice | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [auto, setAuto] = useState<Record<string, boolean>>({});
  const [f, setF] = useState({ budgetId: budgets.length === 1 ? budgets[0].id : "", invoiceNumber: "", invoiceDate: "", billingMonth: currentMonth, currency: supplier.currency, before: "", vat: "", description: "" });
  const [vatTouched, setVatTouched] = useState(false);
  const [state, setState] = useState<ActionResult>({ ok: true });
  const [pending, start] = useTransition();
  const [done, setDone] = useState<{ id: string; number: string; approver: string | null; flags: Flag[] } | null>(null);

  const vatApplies = supplier.vatApplies && f.currency === "ILS";
  const before = toNum(f.before);
  const vat = vatApplies ? toNum(f.vat) : 0;
  const total = isFinite(before) ? r2(before + (isFinite(vat) ? vat : 0)) : NaN;
  const budget = budgets.find((b) => b.id === f.budgetId);
  const fe = state.fieldErrors ?? {};
  const flags = ((state.data as { flags?: Flag[] } | undefined)?.flags ?? []);
  const warns = flags.filter((x) => x.severity === "warn");
  const generalBlocks = flags.filter((x) => x.severity === "block" && !["duplicate_invoice", "duplicate_file", "budget_required", "budget_invalid", "budget_over", "locked_month"].includes(x.code));

  const set = (k: keyof typeof f, v: string) => {
    setF((p) => {
      const n = { ...p, [k]: v };
      if (k === "before" && !vatTouched) { const b = toNum(v); n.vat = isFinite(b) && supplier.vatApplies && n.currency === "ILS" ? r2((b * vatRate) / 100).toFixed(2) : ""; }
      if (k === "invoiceDate" && /^\d{4}-\d{2}/.test(v) && !auto.billingMonthUser) n.billingMonth = v.slice(0, 7);
      return n;
    });
    if (k === "billingMonth") setAuto((a) => ({ ...a, billingMonthUser: true }));
    setAuto((a) => ({ ...a, [k]: false }));
    if (state.fieldErrors?.[k === "before" ? "amountBeforeVat" : k === "vat" ? "vatAmount" : k]) setState((s) => ({ ...s, fieldErrors: { ...s.fieldErrors, [k === "before" ? "amountBeforeVat" : k === "vat" ? "vatAmount" : k]: "" } }));
  };

  async function onFile(file: File | null) {
    if (!file) return;
    setUploading(true); setUploadErr(null); setDraft(null);
    const fd = new FormData(); fd.set("file", file);
    const r = await extractDraftInvoice(fd).catch((e) => ({ ok: false, error: String(e) }) as ActionResult<DraftInvoice>);
    setUploading(false);
    if (!r.ok || !r.data) { setUploadErr(r.error ?? L("ההעלאה נכשלה", "Upload failed")); return; }
    const d = r.data; setDraft(d);
    setState((s) => ({ ...s, fieldErrors: { ...s.fieldErrors, file: "" } }));
    const x = d.extracted;
    if (x.confidence > 0) {
      const a: Record<string, boolean> = {};
      setF((p) => {
        const n = { ...p };
        if (x.invoiceNumber) { n.invoiceNumber = x.invoiceNumber; a.invoiceNumber = true; }
        if (x.invoiceDate) { n.invoiceDate = x.invoiceDate; a.invoiceDate = true; n.billingMonth = x.invoiceDate.slice(0, 7); a.billingMonth = true; }
        if (x.currency) { n.currency = x.currency; a.currency = true; }
        if (x.amountBeforeVat !== undefined) { n.before = x.amountBeforeVat.toFixed(2); a.before = true; }
        if (x.vatAmount !== undefined) { n.vat = x.vatAmount.toFixed(2); a.vat = true; }
        return n;
      });
      setVatTouched(x.vatAmount !== undefined);
      setAuto(a);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.delete("upload");
    start(async () => {
      const r = await submitPortalRequest({ ok: true }, fd).catch((err) => ({ ok: false, error: String(err) }) as ActionResult);
      setState(r);
      if (r.ok && r.data) { setDone(r.data as typeof done & object); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else if (r.error) toast({ tone: "bad", title: L("הדרישה לא הוגשה", "Request not submitted"), body: r.error });
    });
  }

  if (done)
    return (
      <div className="card card-pad fade-in text-center">
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-ok-bg text-ok-ink"><CheckCircle2 size={24} strokeWidth={1.7} /></div>
        <h2 className="text-[22px]">{L("הדרישה הוגשה", "Request submitted")}</h2>
        <p className="mx-auto mt-2 max-w-[46ch] text-[14px] text-ink-2">
          {L("מספר הדרישה", "Request number")} <span className="ltr font-medium text-ink">{done.number}</span>.{" "}
          {L(`היא נכנסה לבדיקת ${done.approver ?? ownerName}, ותקבל/י עדכון במייל בכל שלב.`, `It is now with ${done.approver ?? ownerName} for review — you'll get an email update at every step.`)}
        </p>
        {done.flags.length > 0 && (
          <div className="mx-auto mt-4 max-w-md text-start">
            <div className="mb-1.5 text-[12.5px] text-ink-3">{L("הדרישה הוגשה עם ההערות הבאות:", "Submitted with these notes:")}</div>
            <FlagUl flags={done.flags} locale={locale} />
          </div>
        )}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Link href={`/portal/requests/${done.id}`} className="btn btn-primary btn-lg">{L("מעקב אחר הדרישה", "Track this request")}</Link>
          <button type="button" className="btn btn-lg" onClick={() => { setDone(null); setDraft(null); setState({ ok: true }); setF((p) => ({ ...p, invoiceNumber: "", invoiceDate: "", before: "", vat: "", description: "" })); setAuto({}); setVatTouched(false); }}>{L("הגשת דרישה נוספת", "Submit another")}</button>
        </div>
      </div>
    );

  const conf = draft?.extracted.confidence ?? 0;
  const lockedHit = lockedMonth && f.billingMonth && f.billingMonth <= lockedMonth;
  const overBudget = budget && isFinite(before) && before > budget.remaining + 0.5;
  const AutoTag = ({ k }: { k: string }) => (auto[k] ? <span className="ms-1.5 inline-flex items-center gap-0.5 rounded bg-accent-100 px-1 text-[10.5px] font-normal text-accent"><Sparkles size={10} />{L("זוהה", "auto")}</span> : null);

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      <input type="hidden" name="docId" value={draft?.docId ?? ""} />
      <section className="card card-pad space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px]">{L("1 · קובץ החשבונית", "1 · Invoice file")}</h3>
          {draft && conf > 0 && <span className="pill pill-info"><Sparkles size={12} />{L("זוהה אוטומטית", "Detected automatically")} · <span className="num">{Math.round(conf * 100)}%</span></span>}
        </div>
        <FileDrop name="upload" accept="application/pdf,image/png,image/jpeg" onFile={onFile}
          label={L("צילום או PDF של החשבונית · המערכת תמלא את הפרטים", "Photo or PDF of the invoice · we'll fill in the details")} />
        {uploading && <div className="flex items-center gap-2 text-[13px] text-ink-2"><span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />{L("מעלה וקורא את החשבונית…", "Uploading and reading the invoice…")}</div>}
        {uploadErr && <div className="err">{uploadErr}</div>}
        {fe.file && <div className="err">{fe.file}</div>}
        {draft && !uploading && (
          conf > 0
            ? <div className="notice notice-info">{L("החשבונית צורפה · הפרטים זוהו אוטומטית — יש לוודא", "Invoice attached · details detected automatically — please verify")}</div>
            : <div className="notice notice-warn">{L("החשבונית צורפה, אך לא ניתן היה לקרוא ממנה פרטים. יש למלא אותם ידנית.", "Invoice attached, but its details couldn't be read. Please fill them in manually.")}</div>
        )}
        {draft?.duplicateOf && <div className="notice notice-bad">{L(`אותו קובץ כבר הוגש בדרישה ${draft.duplicateOf} — לא ניתן להגיש אותו שוב.`, `This exact file was already submitted in ${draft.duplicateOf} — it can't be submitted again.`)}</div>}
      </section>

      <section className="card card-pad space-y-4">
        <h3 className="text-[15px]">{L("2 · פרטי הדרישה", "2 · Request details")}</h3>
        {budgets.length > 0 && (
          <label className="block">
            <span className="lbl">{L("פרויקט ותקציב", "Project & budget")}{budgetRequired && <span className="text-bad-ink"> *</span>}</span>
            <select name="budgetId" className="sel h-11" value={f.budgetId} onChange={(e) => set("budgetId", e.target.value)}>
              <option value="">{budgetRequired ? L("בחירת פרויקט…", "Choose a project…") : L("ללא שיוך לפרויקט", "No project")}</option>
              {budgets.map((b) => <option key={b.id} value={b.id} disabled={b.remaining <= 0}>{b.label} · {L("יתרה", "remaining")} {fmt(b.remaining, supplier.currency)}</option>)}
            </select>
            {fe.budgetId ? <div className="err">{fe.budgetId}</div> : overBudget ? <div className="err">{L(`הסכום עובר את יתרת התקציב (${fmt(budget!.remaining, supplier.currency)})`, `Amount exceeds the remaining budget (${fmt(budget!.remaining, supplier.currency)})`)}</div> : budget ? <div className="hint">{L("יתרה להגשה", "Left to submit")} <span className="num">{fmt(budget.remaining, supplier.currency)}</span></div> : null}
          </label>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="lbl">{L("מספר חשבונית", "Invoice number")}<AutoTag k="invoiceNumber" /></span>
            <input name="invoiceNumber" className={clsx("inp ltr h-11", fe.invoiceNumber && "border-[var(--bad)]")} value={f.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} maxLength={40} autoComplete="off" />
            {fe.invoiceNumber && <div className="err">{fe.invoiceNumber}</div>}
          </label>
          <label className="block">
            <span className="lbl">{L("תאריך חשבונית", "Invoice date")}<AutoTag k="invoiceDate" /></span>
            <input name="invoiceDate" type="date" className="inp ltr h-11" value={f.invoiceDate} onChange={(e) => set("invoiceDate", e.target.value)} />
            {fe.invoiceDate && <div className="err">{fe.invoiceDate}</div>}
          </label>
          <label className="block">
            <span className="lbl">{L("חודש חיוב", "Billing month")}<AutoTag k="billingMonth" /></span>
            <input name="billingMonth" type="month" className="inp ltr h-11" value={f.billingMonth} onChange={(e) => set("billingMonth", e.target.value)} />
            {fe.billingMonth ? <div className="err">{fe.billingMonth}</div> : lockedHit ? <div className="err">{L(`חודש ${lockedLabel} ומטה נעולים בהנהלת החשבונות — יש לבחור חודש מאוחר יותר`, `${lockedLabel} and earlier are closed — choose a later month`)}</div> : null}
          </label>
          <label className="block">
            <span className="lbl">{L("מטבע", "Currency")}<AutoTag k="currency" /></span>
            <select name="currency" className="sel h-11" value={f.currency} onChange={(e) => set("currency", e.target.value)}>
              <option value="ILS">₪ ILS</option>
              <option value="USD">$ USD</option>
            </select>
            {f.currency !== supplier.currency && <div className="hint">{L(`המטבע שלך מול החברה הוא ${supplier.currency}`, `Your agreed currency is ${supplier.currency}`)}</div>}
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="lbl">{L("סכום לפני מע״מ", "Amount before VAT")}<AutoTag k="before" /></span>
            <input name="amountBeforeVat" inputMode="decimal" className="inp ltr num h-11" value={f.before} onChange={(e) => set("before", e.target.value)} placeholder="0.00" />
            {fe.amountBeforeVat && <div className="err">{fe.amountBeforeVat}</div>}
          </label>
          <label className="block">
            <span className="lbl">{vatApplies ? L(`מע״מ ${vatRate}%`, `VAT ${vatRate}%`) : L("מע״מ", "VAT")}<AutoTag k="vat" /></span>
            <input name="vatAmount" inputMode="decimal" className="inp ltr num h-11" value={vatApplies ? f.vat : "0"} disabled={!vatApplies} onChange={(e) => { setVatTouched(true); set("vat", e.target.value); }} placeholder="0.00" />
            {!vatApplies && <input type="hidden" name="vatAmount" value="0" />}
            {fe.vatAmount ? <div className="err">{fe.vatAmount}</div> : !vatApplies ? <div className="hint">{f.currency === "USD" ? L("ללא מע״מ בחשבונית דולרית", "No VAT on USD invoices") : L("עוסק פטור / ספק חו״ל — ללא מע״מ", "Exempt / foreign — no VAT")}</div> : vatTouched && isFinite(before) && before > 0 && isFinite(vat) && Math.abs((vat / before) * 100 - vatRate) > 0.6 ? <div className="hint text-warn-ink">{L(`שיעור ${((vat / before) * 100).toFixed(1)}% שונה מ־${vatRate}% — הדרישה תסומן לבדיקה`, `Rate ${((vat / before) * 100).toFixed(1)}% differs from ${vatRate}% — the request will be flagged`)}</div> : <div className="hint">{L("מחושב אוטומטית · ניתן לעריכה", "Calculated automatically · editable")}</div>}
          </label>
          <div>
            <span className="lbl">{L("סה״כ לתשלום", "Total")}</span>
            <div className="num flex h-11 items-center rounded-[9px] border border-line bg-fill px-3 text-[16px] font-semibold">{isFinite(total) ? fmt(total, f.currency) : "—"}</div>
          </div>
        </div>
        <label className="block">
          <span className="lbl">{L("תיאור העבודה", "Work description")}</span>
          <textarea name="description" rows={3} className="txt" maxLength={1000} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder={L("למשל: ניהול קמפיין דיגיטלי, דצמבר", "e.g. Digital campaign management, December")} />
        </label>
      </section>

      {(generalBlocks.length > 0 || warns.length > 0 || fe._general) && (
        <section className="card card-pad space-y-2">
          {generalBlocks.length > 0 && <><div className="text-[13px] font-medium text-bad-ink">{L("בדיקות חוסמות", "Blocking checks")}</div><FlagUl flags={generalBlocks} locale={locale} /></>}
          {warns.length > 0 && <><div className="text-[13px] font-medium text-warn-ink">{L("אזהרות (לא חוסמות)", "Warnings (non-blocking)")}</div><FlagUl flags={warns} locale={locale} /></>}
        </section>
      )}

      <div className="space-y-2">
        <button type="submit" className="btn btn-primary btn-lg h-12 w-full" disabled={pending || uploading}>
          {pending && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
          {L("הגשת הדרישה", "Submit request")}
        </button>
        <p className="text-center text-[12.5px] text-ink-3">{L("לפני ההגשה נבדקים: כפילות חשבונית, יתרת תקציב, תוקף מסמכים ופרטי בנק", "Before submission we check: duplicate invoice, budget balance, document validity and bank details")}</p>
      </div>
    </form>
  );
}

function FlagUl({ flags, locale }: { flags: Flag[]; locale: string }) {
  return (
    <ul className="space-y-1.5">
      {flags.map((x, i) => (
        <li key={i} className={clsx("flex items-start gap-2 text-[13px]", x.severity === "block" ? "text-bad-ink" : "text-warn-ink")}>
          <span className={clsx("mt-[7px] dot", x.severity === "block" ? "dot-cross" : "dot-hollow")} />
          <span>{locale === "en" ? x.en : x.he}</span>
        </li>
      ))}
    </ul>
  );
}
