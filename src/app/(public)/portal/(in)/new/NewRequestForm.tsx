"use client";
import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { Sparkles, CheckCircle2 } from "lucide-react";
import { FileDrop, useToast, useToastDismiss } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";
import { extractDraftInvoice, submitPortalRequest, type DraftInvoice } from "../actions";
import { focusFirstError, errorReason } from "../../_components/focusError";
import { termsLabel } from "@/lib/format";

type Flag = { code: string; severity: "block" | "warn"; he: string; en: string };
type Props = {
  supplier: { currency: string; vatApplies: boolean; entityType: string };
  vatRate: number; lockedMonth: string | null; lockedLabel: string | null; currentMonth: string;
  budgetRequired: boolean; ownerName: string;
  budgets: { id: string; label: string; remaining: number; month: string }[];
};

const fmt = (n: number, cur: string) => (cur === "USD" ? "$" : "₪") + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toNum = (s: string) => { const n = Number(String(s).replace(/[,\s₪$]/g, "")); return s.trim() === "" || !isFinite(n) ? NaN : n; };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function NewRequestForm({ supplier, vatRate, lockedMonth, lockedLabel, currentMonth, budgetRequired, ownerName, budgets }: Props) {
  const { L, locale } = useI18n();
  const toast = useToast();
  const dismiss = useToastDismiss();
  const source = useId(); // a new submit attempt clears this form's earlier error toasts
  const [draft, setDraft] = useState<DraftInvoice | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [auto, setAuto] = useState<Record<string, boolean>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const [f, setF] = useState({ budgetId: "", invoiceNumber: "", invoiceDate: "", billingMonth: currentMonth, currency: supplier.currency, before: "", vat: "", description: "" });
  const [vatTouched, setVatTouched] = useState(false);
  const [state, setState] = useState<ActionResult>({ ok: true });
  const [pending, start] = useTransition();
  const [done, setDone] = useState<{ id: string; number: string; approver: string | null; flags: Flag[]; dueDate: string | null; terms: number } | null>(null);

  const vatApplies = supplier.vatApplies && f.currency === "ILS";
  const before = toNum(f.before);
  const vat = vatApplies ? toNum(f.vat) : 0;
  const total = isFinite(before) ? r2(before + (isFinite(vat) ? vat : 0)) : NaN;
  // only budgets of the billing month that still have room; exactly one → chosen for the supplier
  const monthBudgets = budgets.filter((b) => b.month === f.billingMonth && b.remaining > 0);
  const budgetId = monthBudgets.some((b) => b.id === f.budgetId) ? f.budgetId : monthBudgets.length === 1 ? monthBudgets[0].id : "";
  const budget = budgets.find((b) => b.id === budgetId);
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
    dismiss(source);
    start(async () => {
      const r = await submitPortalRequest({ ok: true }, fd).catch((err) => ({ ok: false, error: String(err) }) as ActionResult);
      setState(r);
      if (r.ok && r.data) { setDone(r.data as typeof done & object); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else if (!r.ok) {
        toast({ tone: "bad", title: L("הדרישה לא הוגשה", "Request not submitted"), body: errorReason(r.fieldErrors, r.error), source });
        focusFirstError(formRef.current, r.fieldErrors);
      }
    });
  }

  if (done)
    return (
      <div className="card card-pad fade-in text-center">
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-ok-bg text-ok-ink"><CheckCircle2 size={24} strokeWidth={1.7} /></div>
        <h2 className="text-[22px]">{L("הדרישה הוגשה", "Request submitted")}</h2>
        <p className="mx-auto mt-2 max-w-[46ch] text-[14px] text-ink-2">
          {L("מספר הדרישה", "Request number")} <span className="ltr font-medium text-ink">{done.number}</span>.{" "}
          {L(`היא נכנסה לבדיקת ${done.approver ?? ownerName}, ותקבלו עדכון במייל בכל שלב.`, `It is now with ${done.approver ?? ownerName} for review — you'll get an email update at every step.`)}
        </p>
        {done.dueDate && (
          <p className="mx-auto mt-3 max-w-[46ch] rounded-[10px] bg-fill px-3 py-2 text-[13.5px]">
            {L(`לפי ${termsLabel(done.terms, "he")} · תשלום צפוי עד `, `${termsLabel(done.terms, "en")} · expected payment by `)}<span className="num font-medium">{new Date(done.dueDate).toLocaleDateString("en-GB").replace(/\//g, ".")}</span>{L(" (בכפוף לאישור)", " (subject to approval)")}
          </p>
        )}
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
  const x = draft?.extracted;
  const found = x ? [x.invoiceNumber && L("מספר חשבונית", "invoice number"), x.invoiceDate && L("תאריך", "date"), x.amountBeforeVat !== undefined && L("סכומים", "amounts")].filter(Boolean) as string[] : [];
  const missingNow = [!f.invoiceNumber && L("מספר חשבונית", "invoice number"), !f.invoiceDate && L("תאריך", "date"), !f.before && L("סכום לפני מע״מ", "amount before VAT"), budgetRequired && !budgetId && L("פרויקט", "project")].filter(Boolean) as string[];
  const lockedHit = lockedMonth && f.billingMonth && f.billingMonth <= lockedMonth;
  const overBudget = budget && isFinite(before) && before > budget.remaining + 0.5;
  const AutoTag = ({ k }: { k: string }) => (auto[k] ? <span className="ms-1.5 inline-flex items-center gap-0.5 rounded bg-accent-100 px-1 text-[10.5px] font-normal text-accent"><Sparkles size={10} />{L("זוהה", "auto")}</span> : null);

  return (
    <form method="post" ref={formRef} onSubmit={submit} className="space-y-4" noValidate>
      <input type="hidden" name="docId" value={draft?.docId ?? ""} />
      <section className="card card-pad space-y-3" data-field="file">
        <h3 className="text-[15px]">{L("1 · קובץ החשבונית", "1 · Invoice file")}</h3>
        <FileDrop name="upload" accept="application/pdf,image/png,image/jpeg" onFile={onFile}
          label={L("PDF מתוכנת החשבוניות ימולא אוטומטית · בצילום ממלאים ידנית", "A PDF from your invoicing software fills in automatically · for a photo, fill in by hand")} />
        {uploading && <div className="flex items-center gap-2 text-[13px] text-ink-2"><span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />{L("מעלה וקורא את החשבונית…", "Uploading and reading the invoice…")}</div>}
        {uploadErr && <div className="err">{uploadErr}</div>}
        {fe.file && <div className="err">{fe.file}</div>}
        {draft && !uploading && (
          conf > 0 && found.length
            ? <div className="notice notice-info"><Sparkles size={15} className="mt-0.5 shrink-0" /><div>{L("החשבונית צורפה", "Invoice attached")} · {L("זוהו", "Read")}: {found.join(", ")}{missingNow.length ? <> · {L("יש להשלים", "To fill in")}: {missingNow.join(", ")}</> : <> · {L("יש לוודא ולהגיש", "check and submit")}</>}</div></div>
            : <div className="notice notice-warn">{L("החשבונית צורפה. לא ניתן היה לקרוא ממנה פרטים (צילום / סריקה) — יש למלא אותם ידנית.", "Invoice attached. Its details couldn't be read (photo / scan), so please fill them in by hand.")}</div>
        )}
        {draft?.duplicateOf && <div className="notice notice-bad">{L(`אותו קובץ כבר הוגש בדרישה ${draft.duplicateOf} — לא ניתן להגיש אותו שוב.`, `This exact file was already submitted in ${draft.duplicateOf} — it can't be submitted again.`)}</div>}
      </section>

      <section className="card card-pad space-y-4">
        <h3 className="text-[15px]">{L("2 · פרטי הדרישה", "2 · Request details")}</h3>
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
        {(budgets.length > 0 || budgetRequired) && (
          <label className="block">
            <span className="lbl">{L("עבור איזה פרויקט?", "For which project?")}{budgetRequired && <span className="text-bad-ink"> *</span>}</span>
            {monthBudgets.length === 0 ? (
              <div className="err" data-field="budgetId">{budgetRequired
                ? L(`אין תקציב פתוח עבורך לחודש החיוב הזה — בחרו חודש חיוב אחר או פנו ל${ownerName}`, `No open budget for this billing month. Pick another month or contact ${ownerName}`)
                : L("אין פרויקט פתוח לחודש הזה — אפשר להגיש בלי שיוך", "No open project for this month. You can submit without one")}</div>
            ) : (
              <select name="budgetId" className={clsx("sel h-11", fe.budgetId && "border-[var(--bad)]")} value={budgetId} onChange={(e) => set("budgetId", e.target.value)}>
                {(monthBudgets.length > 1 || !budgetRequired) && <option value="">{budgetRequired ? L("בחירת פרויקט…", "Choose a project…") : L("ללא שיוך לפרויקט", "No project")}</option>}
                {monthBudgets.map((b) => <option key={b.id} value={b.id}>{b.label} · {L("יתרה", "remaining")} {fmt(b.remaining, supplier.currency)}</option>)}
              </select>
            )}
            {fe.budgetId ? <div className="err">{fe.budgetId}</div> : overBudget ? <div className="err">{L(`הסכום עובר את יתרת התקציב (${fmt(budget!.remaining, supplier.currency)})`, `Amount exceeds the remaining budget (${fmt(budget!.remaining, supplier.currency)})`)}</div> : budget && monthBudgets.length === 1 ? <div className="hint">{L("נבחר אוטומטית — הפרויקט היחיד הפתוח לחודש הזה", "Chosen for you: the only open project this month")}</div> : null}
          </label>
        )}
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
          {generalBlocks.length > 0 && <><div className="text-[13px] font-medium text-bad-ink">{L("מה מונע את ההגשה", "What's stopping the submission")}</div><FlagUl flags={generalBlocks} locale={locale} /></>}
          {warns.length > 0 && <><div className="text-[13px] font-medium text-warn-ink">{L("לידיעתך (אפשר להגיש)", "For your information (you can still submit)")}</div><FlagUl flags={warns} locale={locale} /></>}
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
