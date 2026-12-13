"use client";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { ActionForm, SubmitButton, FileDrop, useToast, useToastDismiss } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";
import { sendPortalMessage, resubmitPortalRequest } from "../../actions";
import { focusFirstError, errorReason } from "../../../_components/focusError";

export function MessageForm({ requestId }: { requestId: string }) {
  const { L } = useI18n();
  return (
    <ActionForm action={sendPortalMessage} reset className="space-y-2">
      {(s) => (
        <>
          <input type="hidden" name="requestId" value={requestId} />
          <textarea name="text" rows={3} required maxLength={2000} className="txt" placeholder={L("כתבו הודעה לחברה…", "Write a message to the company…")} />
          {s.fieldErrors?.text && <div className="err">{s.fieldErrors.text}</div>}
          <div className="flex justify-end"><SubmitButton>{L("שליחה", "Send")}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

type Flag = { code: string; severity: "block" | "warn"; he: string; en: string };
const toNum = (s: string) => { const n = Number(String(s).replace(/[,\s₪$]/g, "")); return s.trim() === "" || !isFinite(n) ? NaN : n; };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function ResubmitForm({ requestId, currency, vatApplies, vatRate, budgetRequired, budgets, initial }: {
  requestId: string; currency: string; vatApplies: boolean; vatRate: number; budgetRequired: boolean;
  budgets: { id: string; label: string; remaining: number; month: string }[];
  initial: { invoiceNumber: string; invoiceDate: string; billingMonth: string; before: string; vat: string; description: string; budgetId: string };
}) {
  const { L, locale } = useI18n();
  const toast = useToast();
  const dismiss = useToastDismiss();
  const source = useId(); // a new submit attempt clears this form's earlier error toasts
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [f, setF] = useState(initial);
  const [vatTouched, setVatTouched] = useState(false);
  const [state, setState] = useState<ActionResult>({ ok: true });
  const [pending, start] = useTransition();
  const fe = state.fieldErrors ?? {};
  const flags = ((state.data as { flags?: Flag[] } | undefined)?.flags ?? []).filter((x) => !["duplicate_invoice", "duplicate_file", "budget_required", "budget_invalid", "budget_over", "locked_month"].includes(x.code) || x.severity === "warn");
  const before = toNum(f.before), vat = vatApplies ? toNum(f.vat) : 0;
  const total = isFinite(before) ? r2(before + (isFinite(vat) ? vat : 0)) : NaN;
  const sym = currency === "USD" ? "$" : "₪";
  // only budgets of the billing month (the request's own budget always stays selectable), without empty ones
  const shown = budgets.filter((b) => b.id === initial.budgetId || (b.month === f.billingMonth && b.remaining > 0));
  const budgetValue = f.budgetId || (shown.length === 1 && budgetRequired ? shown[0].id : "");
  const set = (k: keyof typeof f, v: string) => {
    setF((p) => {
      const n = { ...p, [k]: v };
      if (k === "before" && !vatTouched && vatApplies) { const b = toNum(v); n.vat = isFinite(b) ? r2((b * vatRate) / 100).toFixed(2) : ""; }
      if (k === "invoiceDate" && /^\d{4}-\d{2}/.test(v) && p.billingMonth === p.invoiceDate.slice(0, 7)) n.billingMonth = v.slice(0, 7);
      if (k === "billingMonth" || n.billingMonth !== p.billingMonth) {
        const fit = budgets.filter((b) => b.month === n.billingMonth && b.remaining > 0);
        if (!fit.some((b) => b.id === n.budgetId) && n.budgetId !== initial.budgetId) n.budgetId = fit.length === 1 ? fit[0].id : "";
      }
      return n;
    });
    const fk = k === "before" ? "amountBeforeVat" : k === "vat" ? "vatAmount" : k;
    if (state.fieldErrors?.[fk]) setState((s) => ({ ...s, fieldErrors: { ...s.fieldErrors, [fk]: "" } }));
  };

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    dismiss(source);
    start(async () => {
      const r = await resubmitPortalRequest({ ok: true }, fd).catch((err) => ({ ok: false, error: String(err) }) as ActionResult);
      setState(r);
      if (r.ok) { toast({ tone: "ok", title: r.message ?? L("הוגש מחדש", "Resubmitted"), source }); router.refresh(); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else {
        toast({ tone: "bad", title: L("ההגשה החוזרת לא בוצעה", "Resubmission failed"), body: errorReason(r.fieldErrors, r.error), source });
        focusFirstError(formRef.current, r.fieldErrors);
      }
    });
  }

  return (
    <form method="post" ref={formRef} onSubmit={submit} className="space-y-4" noValidate>
      <input type="hidden" name="requestId" value={requestId} />
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block"><span className="lbl">{L("מספר חשבונית", "Invoice number")}</span>
          <input name="invoiceNumber" className={clsx("inp ltr h-11", fe.invoiceNumber && "border-[var(--bad)]")} value={f.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} maxLength={40} />
          {fe.invoiceNumber && <div className="err">{fe.invoiceNumber}</div>}</label>
        <label className="block"><span className="lbl">{L("תאריך חשבונית", "Invoice date")}</span>
          <input name="invoiceDate" type="date" className={clsx("inp ltr h-11", fe.invoiceDate && "border-[var(--bad)]")} value={f.invoiceDate} onChange={(e) => set("invoiceDate", e.target.value)} />
          {fe.invoiceDate && <div className="err">{fe.invoiceDate}</div>}</label>
        <label className="block"><span className="lbl">{L("חודש חיוב", "Billing month")}</span>
          <input name="billingMonth" type="month" className={clsx("inp ltr h-11", fe.billingMonth && "border-[var(--bad)]")} value={f.billingMonth} onChange={(e) => set("billingMonth", e.target.value)} />
          {fe.billingMonth && <div className="err">{fe.billingMonth}</div>}</label>
      </div>
      {(shown.length > 0 || budgetRequired) && (
        <label className="block">
          <span className="lbl">{L("עבור איזה פרויקט?", "For which project?")}{budgetRequired && <span className="text-bad-ink"> *</span>}</span>
          {shown.length === 0 ? (
            <div className="err" data-field="budgetId">{L("אין תקציב פתוח לחודש החיוב הזה — בחרו חודש אחר או פנו לאיש הקשר שלכם", "No open budget for this billing month. Pick another month or contact your company contact")}</div>
          ) : (
            <select name="budgetId" className={clsx("sel h-11", fe.budgetId && "border-[var(--bad)]")} value={budgetValue} onChange={(e) => set("budgetId", e.target.value)}>
              {(shown.length > 1 || !budgetRequired) && <option value="">{budgetRequired ? L("בחירת פרויקט…", "Choose a project…") : L("ללא שיוך לפרויקט", "No project")}</option>}
              {shown.map((b) => <option key={b.id} value={b.id}>{b.label} · {L("יתרה", "remaining")} {sym}{Math.round(b.remaining).toLocaleString("en-US")}</option>)}
            </select>
          )}
          {fe.budgetId && <div className="err">{fe.budgetId}</div>}
        </label>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block"><span className="lbl">{L("סכום לפני מע״מ", "Amount before VAT")}</span>
          <input name="amountBeforeVat" inputMode="decimal" className={clsx("inp ltr num h-11", fe.amountBeforeVat && "border-[var(--bad)]")} value={f.before} onChange={(e) => set("before", e.target.value)} />
          {fe.amountBeforeVat && <div className="err">{fe.amountBeforeVat}</div>}</label>
        <label className="block"><span className="lbl">{vatApplies ? L(`מע״מ ${vatRate}%`, `VAT ${vatRate}%`) : L("מע״מ", "VAT")}</span>
          <input name="vatAmount" inputMode="decimal" className="inp ltr num h-11" value={vatApplies ? f.vat : "0"} disabled={!vatApplies} onChange={(e) => { setVatTouched(true); set("vat", e.target.value); }} />
          {!vatApplies && <input type="hidden" name="vatAmount" value="0" />}
          {fe.vatAmount && <div className="err">{fe.vatAmount}</div>}</label>
        <div><span className="lbl">{L("סה״כ", "Total")}</span><div className="num flex h-11 items-center rounded-[9px] border border-line bg-fill px-3 font-semibold">{isFinite(total) ? `${sym}${total.toLocaleString("en-US", { minimumFractionDigits: 2 })}` : "—"}</div></div>
      </div>
      <label className="block"><span className="lbl">{L("תיאור העבודה", "Work description")}</span>
        <textarea name="description" rows={2} className="txt" value={f.description} onChange={(e) => set("description", e.target.value)} /></label>
      <div data-field="file">
        <span className="lbl">{L("חשבונית מתוקנת (לא חובה)", "Corrected invoice (optional)")}</span>
        <FileDrop name="file" />
        {fe.file && <div className="err">{fe.file}</div>}
      </div>
      {flags.length > 0 && (
        <ul className="space-y-1.5">
          {flags.map((x, i) => <li key={i} className={clsx("flex items-start gap-2 text-[13px]", x.severity === "block" ? "text-bad-ink" : "text-warn-ink")}><span className={clsx("mt-[7px] dot", x.severity === "block" ? "dot-cross" : "dot-hollow")} /><span>{locale === "en" ? x.en : x.he}</span></li>)}
        </ul>
      )}
      <button type="submit" className="btn btn-primary btn-lg h-12 w-full sm:w-auto" disabled={pending}>
        {pending && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
        {L("הגשה מחדש", "Resubmit")}
      </button>
    </form>
  );
}
