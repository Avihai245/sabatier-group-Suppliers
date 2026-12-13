"use client";
import Link from "next/link";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { useSelection } from "@/components/ui/client";
import { ReasonDecision } from "../payments/[id]/RequestClient";
import { ApproveButton, BulkApproveButton, type Warn } from "../payments/ApproveConfirm";

export type QItem = {
  id: string; number: string; supplier: string; invoice: string; dept: string; desc: string; month: string; amount: string; amountIls: number; total: number; currency: string; stage: string; waiting: string; due: string;
  sla: string; late: boolean; flags: { text: string; block: boolean }[]; exceptions: { id: string; text: string }[]; blocked: boolean; overLimit: boolean; delegate: string | null;
  /** who gets the request back when returned for changes: the staff member who entered it (internal), else null = supplier */
  returnTo: string | null;
};

const warningsOf = (a: QItem): Warn[] => [
  ...a.flags.filter((f) => !f.block).map((f) => ({ text: f.text })),
  ...a.exceptions.map((e) => ({ text: e.text, block: true, href: `/exceptions/${e.id}` })),
];

export function ApprovalQueue({ items }: { items: QItem[] }) {
  const { L } = useI18n();
  const selectable = (i: QItem) => !i.blocked && !i.overLimit;
  // "select all" takes only clean rows: a row with warnings or an open exception is chosen one by one, knowingly
  const approvable = items.filter((i) => selectable(i) && warningsOf(i).length === 0).map((i) => i.id);
  const s = useSelection(approvable);
  const flaggedN = items.filter((i) => selectable(i) && warningsOf(i).length > 0).length;
  const chosen = items.filter((i) => s.sel.includes(i.id)).map((i) => ({ id: i.id, number: i.number, amountIls: i.amountIls, total: i.total, currency: i.currency, warnings: warningsOf(i) }));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          <input type="checkbox" className="chk" checked={approvable.length > 0 && approvable.every((id) => s.sel.includes(id))} onChange={() => (approvable.every((id) => s.sel.includes(id)) ? s.setSel(s.sel.filter((x) => !approvable.includes(x))) : s.setSel([...new Set([...s.sel, ...approvable])]))} disabled={!approvable.length} />
          {L("בחירת כל הניתנות לאישור", "Select all approvable")}
        </label>
        {flaggedN > 0 && <span className="text-[12px] text-ink-3">{flaggedN === 1 ? L("דרישה אחת עם אזהרות לא נבחרת אוטומטית", "1 request with warnings is not auto-selected") : L(`${flaggedN} דרישות עם אזהרות לא נבחרות אוטומטית`, `${flaggedN} requests with warnings are not auto-selected`)}</span>}
        {s.sel.length > 0 && <BulkApproveButton items={chosen} onDone={s.clear} />}
      </div>
      {items.map((a, i) => {
        const warns = warningsOf(a);
        return (
          <div key={a.id} className={clsx("card card-pad flex min-w-0 flex-wrap items-start gap-x-4 gap-y-3", s.sel.includes(a.id) && "border-accent-200 bg-accent-50")}>
            <input type="checkbox" className="chk mt-1" checked={s.sel.includes(a.id)} onChange={() => s.toggle(a.id)} disabled={!selectable(a)} aria-label={a.number} />
            <span aria-hidden="true" className={clsx("avatar hidden sm:inline-flex", ["", "bg-ok-bg text-ok-ink", "bg-warn-bg text-warn-ink", "bg-fill-2 text-ink-2"][i % 4])}>{a.supplier.replace(/["׳'״]/g, "").split(/\s+/).filter((w) => w.length > 1).slice(0, 2).map((w) => w[0]).join("")}</span>
            <div className="min-w-0 flex-1 basis-[220px]">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/payments/${a.id}`} className="font-medium hover:text-accent">{a.supplier}</Link>
                <span className="pill pill-warn"><i className="dot dot-hollow" />{a.stage}</span>
              </div>
              {(a.flags.length > 0 || a.exceptions.length > 0) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {a.flags.map((f, k) => <span key={k} className={`pill ${f.block ? "pill-bad" : "pill-warn"}`}><i className={`dot ${f.block ? "dot-cross" : "dot-hollow"}`} />{f.text}</span>)}
                  {a.exceptions.map((e) => <Link key={e.id} href={`/exceptions/${e.id}`} className="pill pill-bad hover:underline"><i className="dot dot-cross" />{e.text}</Link>)}
                </div>
              )}
              <div className="mt-1 text-[12.5px] text-ink-3"><span className="ltr">{a.number}</span> · {L("חשבונית", "Invoice")} <span className="ltr">{a.invoice}</span> · {a.dept} · {a.month}{a.desc && ` · ${a.desc}`}</div>
              <div className="mt-0.5 text-[12.5px] text-ink-3">{L("הוגשה", "Submitted")} {a.waiting} · {L("מועד תשלום", "due")} <span className="num">{a.due}</span>{a.sla && <span className={a.late ? "text-bad-ink" : ""}> · {a.sla}</span>}{a.delegate && <> · {L(`כממלא/ת מקום של ${a.delegate}`, `as delegate for ${a.delegate}`)}</>}</div>
              {a.blocked && <div className="err">{L("בדיקה חוסמת — האישור מהמסך המלא בלבד (אישור חריג של מנהל המערכת)", "Blocking check — approve only from the full screen (admin override)")}</div>}
              {a.overLimit && <div className="err">{L("מעל תקרת האישור שלך", "Above your approval limit")}</div>}
            </div>
            <div className="num shrink-0 text-[18px] font-semibold">{a.amount}</div>
            <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
              <Link href={`/payments/${a.id}`} className="btn btn-sm btn-ghost">{L("פתיחה", "Open")}</Link>
              <ReasonDecision id={a.id} decision="changes" size="sm" label={L("החזרה לתיקון", "Return for changes")} title={`${L("החזרה לתיקון", "Return for changes")} · ${a.number}`} to={a.returnTo}
                body={a.returnTo ? L(`הדרישה הוזנה בשם הספק ותחזור ל${a.returnTo} לתיקון ולהגשה מחדש. האישורים שניתנו יבוטלו.`, `The request was entered on the supplier's behalf and goes back to ${a.returnTo} to fix and resubmit. Approvals given are cancelled.`) : L(`הדרישה תחזור ל${a.supplier} לתיקון. האישורים שניתנו יבוטלו.`, `The request goes back to ${a.supplier}. Approvals given are cancelled.`)} />
              <ReasonDecision id={a.id} decision="rejected" size="sm" label={L("דחייה", "Reject")} title={`${L("דחיית", "Reject")} ${a.number}`} body={L(`הדחייה סופית. ${a.supplier} יקבל הודעה עם הנימוק.`, `Rejection is final. ${a.supplier} is notified with the reason.`)} />
              <ApproveButton id={a.id} number={a.number} warnings={warns} size="sm" disabled={a.blocked || a.overLimit} label={warns.length ? L("אישור…", "Approve…") : L("אישור", "Approve")} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
