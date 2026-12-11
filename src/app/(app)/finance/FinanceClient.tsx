"use client";
import Link from "next/link";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton, ActionButton, useSelection } from "@/components/ui/client";
import { createBatchAction } from "./actions";
import { retryAction } from "../payments/actions";
import { PayButton, FailButton } from "./PayButtons";

export type FRow = {
  id: string; number: string; supplier: string; dept: string; invoice: string; amount: string; remaining: number; remainingLabel: string; currency: string; remainingIls: number; remainingUsd: number;
  wh: string; partial: boolean; bank: string; due: string; overdue: boolean; status: string; statusLabel: string; tone: string; shape: string; blockNote: string; iApproved: boolean;
  batch: { id: string; number: string } | null; failReason: string;
};

const fmt = (n: number, c: string) => (c === "USD" ? "$" : "₪") + n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function FinanceTable({ rows, queue, canPay, canBatch }: { rows: FRow[]; queue: string; canPay: boolean; canBatch: boolean }) {
  const { L } = useI18n();
  const selectable = rows.filter((r) => r.status === "approved" && !r.blockNote).map((r) => r.id);
  const s = useSelection(selectable);
  const sel = rows.filter((r) => s.sel.includes(r.id));
  const selIls = sel.reduce((a, r) => a + r.remainingIls, 0), selUsd = sel.reduce((a, r) => a + r.remainingUsd, 0);
  const selSum = [selIls ? fmt(selIls, "ILS") : "", selUsd ? fmt(selUsd, "USD") : ""].filter(Boolean).join(" · ") || "—";
  const anyMine = sel.some((r) => r.iApproved);

  if (!rows.length) {
    return (
      <div className="card"><div className="flex flex-col items-center px-6 py-12 text-center">
        <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-ok-bg text-ok-ink">✓</div>
        <div className="font-[family-name:var(--font-display)] text-[16px] font-medium">{L("התור נקי", "Queue is clear")}</div>
        <div className="mt-1.5 text-[13.5px] text-ink-2">{L("אין דרישות בתור הזה. התורים עם פריטים מסומנים ברשימה בצד.", "Nothing in this queue. Queues with items are counted in the side list.")}</div>
      </div></div>
    );
  }
  return (
    <div className="card">
      {s.sel.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-50 px-4 py-2.5 text-[13px]">
          <span className="font-medium"><span className="num">{s.sel.length}</span> {L("תשלומים", "payments")} · <span className="num">{selSum}</span></span>
          {canBatch && (
            <ModalButton label={L("יצירת מרוכז תשלומים", "Create payment batch")} title={L("מרוכז תשלומים חדש", "New payment batch")} size="sm" variant="primary">
              {(close) => (
                <ActionForm action={createBatchAction} onDone={() => { close(); s.clear(); }} className="space-y-3">
                  <input type="hidden" name="ids" value={s.sel.join(",")} />
                  <p className="text-[13px] text-ink-2">{L(`${s.sel.length} תשלומים · ${selSum}. המרוכז נוצר כטיוטה — אפשר לערוך, לבדוק ולייצא קובץ בנק לפני הביצוע.`, `${s.sel.length} payments · ${selSum}. The batch starts as a draft — edit, check and export the bank file before execution.`)}</p>
                  <label className="block"><span className="lbl">{L("שם המרוכז", "Batch name")}</span><input name="name" className="inp" placeholder={L("תשלומי ספקים · ", "Supplier payments · ") + new Date(Date.now() + 86400000).toLocaleDateString("en-GB")} /></label>
                  <label className="block"><span className="lbl">{L("תאריך ביצוע", "Execution date")}</span><input type="date" name="executeDate" className="inp ltr" defaultValue={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} /></label>
                  <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("יצירת מרוכז", "Create batch")}</SubmitButton></div>
                </ActionForm>
              )}
            </ModalButton>
          )}
          {canPay && <PayButton ids={s.sel} title={L(`${s.sel.length} תשלומים`, `${s.sel.length} payments`)} supplier={[...new Set(sel.map((r) => r.supplier))].slice(0, 3).join(", ")} sum={selSum} disabled={anyMine} onDone={s.clear} />}
          {anyMine && <span className="err !mt-0">{L("הפרדת סמכויות: הבחירה כוללת דרישה שאישרת", "Segregation of duties: selection includes a request you approved")}</span>}
          <button type="button" className="btn btn-ghost btn-sm ms-auto" onClick={s.clear}>{L("ביטול", "Cancel")}</button>
        </div>
      )}
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-8">{selectable.length > 0 && <input type="checkbox" className="chk" checked={s.all} onChange={s.toggleAll} aria-label={L("בחירת הכל", "Select all")} />}</th>
              <th>{L("ספק", "Supplier")}</th><th>{L("חשבונית", "Invoice")}</th><th className="text-end">{L("סכום", "Amount")}</th><th className="text-end">{queue === "paid" ? L("שולם", "Paid") : L("לתשלום", "To pay")}</th>
              <th>{L("חשבון לתשלום", "Pay to account")}</th><th>{L("מועד", "Due")}</th><th>{L("מצב", "State")}</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={clsx(s.sel.includes(r.id) && "sel-row")}>
                <td>{selectable.includes(r.id) && <input type="checkbox" className="chk" checked={s.sel.includes(r.id)} onChange={() => s.toggle(r.id)} aria-label={r.number} />}</td>
                <td className="max-w-[240px]"><Link href={`/payments/${r.id}`} className="block truncate font-medium hover:text-accent">{r.supplier}</Link><div className="truncate text-[12px] text-ink-3"><span className="ltr">{r.number}</span> · {r.dept}</div></td>
                <td className="whitespace-nowrap"><span className="ltr num">{r.invoice}</span></td>
                <td className="num text-end whitespace-nowrap">{r.amount}</td>
                <td className="num text-end whitespace-nowrap font-medium">{r.remainingLabel}{r.partial && <div className="text-[11.5px] font-normal text-warn-ink">{L("יתרה אחרי תשלום חלקי", "balance after partial")}</div>}{r.wh !== "—" && <div className="text-[11.5px] font-normal text-ink-3">{L("ניכוי", "withholding")} <span className="num">{r.wh}</span></div>}</td>
                <td className="whitespace-nowrap text-[12.5px] text-ink-2"><span className="ltr" dir="ltr">{r.bank}</span></td>
                <td className={clsx("num whitespace-nowrap", r.overdue ? "text-bad-ink" : "text-ink-2")}>{r.due}</td>
                <td className="max-w-[220px]">
                  <span className={`pill pill-${r.tone}`}><i className={`dot dot-${r.shape}`} />{r.statusLabel}</span>
                  {r.batch && <div className="mt-0.5 text-[12px]"><Link href={`/finance/batches/${r.batch.id}`} className="ltr text-accent">{r.batch.number}</Link></div>}
                  {r.blockNote && <div className="mt-0.5 text-[12px] text-bad-ink">{r.blockNote}</div>}
                  {r.failReason && <div className="mt-0.5 text-[12px] text-bad-ink">{r.failReason}</div>}
                </td>
                <td className="whitespace-nowrap text-end">
                  <div className="flex justify-end gap-1.5">
                    {r.status === "finance" && <Link href={`/payments/${r.id}`} className="btn btn-sm">{L("לאישור", "Review")}</Link>}
                    {["approved", "scheduled"].includes(r.status) && !r.blockNote && (canPay || r.iApproved) && (r.iApproved
                      ? <span className="text-[12px] text-ink-3" title={L("הפרדת סמכויות", "Segregation of duties")}>{L("אישרת — לא ניתן לסמן", "You approved — can't mark")}</span>
                      : <PayButton ids={[r.id]} title={r.number} supplier={r.supplier} sum={r.remainingLabel} remaining={r.remaining} currency={r.currency} />)}
                    {r.status === "scheduled" && canPay && <FailButton id={r.id} number={r.number} />}
                    {r.status === "failed" && canPay && <ActionButton action={retryAction} fields={{ id: r.id }} size="sm" variant="primary">{L("ניסיון חוזר", "Retry")}</ActionButton>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
