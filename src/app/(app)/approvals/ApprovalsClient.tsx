"use client";
import Link from "next/link";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, useSelection } from "@/components/ui/client";
import { bulkApproveAction, decideAction } from "../payments/actions";
import { ReasonDecision } from "../payments/[id]/RequestClient";

export type QItem = {
  id: string; number: string; supplier: string; invoice: string; dept: string; desc: string; month: string; amount: string; stage: string; waiting: string; due: string;
  sla: string; late: boolean; flags: { text: string; block: boolean }[]; blocked: boolean; overLimit: boolean; delegate: string | null;
};

export function ApprovalQueue({ items }: { items: QItem[] }) {
  const { L } = useI18n();
  const approvable = items.filter((i) => !i.blocked && !i.overLimit).map((i) => i.id);
  const s = useSelection(approvable);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[13px] text-ink-2"><input type="checkbox" className="chk" checked={s.all} onChange={s.toggleAll} disabled={!approvable.length} />{L("בחירת כל הניתנות לאישור", "Select all approvable")}</label>
        {s.sel.length > 0 && (
          <ActionForm action={bulkApproveAction} onDone={s.clear} className="inline">
            <input type="hidden" name="ids" value={s.sel.join(",")} />
            <SubmitButton variant="ok" size="sm">{L(`אישור ${s.sel.length} דרישות`, `Approve ${s.sel.length} requests`)}</SubmitButton>
          </ActionForm>
        )}
      </div>
      {items.map((a, i) => (
        <div key={a.id} className={clsx("card card-pad flex flex-wrap items-start gap-4", s.sel.includes(a.id) && "border-accent-200 bg-accent-50")}>
          <input type="checkbox" className="chk mt-1" checked={s.sel.includes(a.id)} onChange={() => s.toggle(a.id)} disabled={a.blocked || a.overLimit} aria-label={a.number} />
          <span className={clsx("avatar", ["", "bg-ok-bg text-ok-ink", "bg-warn-bg text-warn-ink", "bg-fill-2 text-ink-2"][i % 4])}>{a.supplier.replace(/["׳'״]/g, "").split(/\s+/).filter((w) => w.length > 1).slice(0, 2).map((w) => w[0]).join("")}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/payments/${a.id}`} className="font-medium hover:text-accent">{a.supplier}</Link>
              <span className="pill pill-warn"><i className="dot dot-hollow" />{a.stage}</span>
              {a.flags.map((f, k) => <span key={k} className={`pill ${f.block ? "pill-bad" : "pill-warn"}`}>{f.text}</span>)}
            </div>
            <div className="mt-1 text-[12.5px] text-ink-3"><span className="ltr">{a.number}</span> · {L("חשבונית", "Invoice")} <span className="ltr">{a.invoice}</span> · {a.dept} · {a.month}{a.desc && ` · ${a.desc}`}</div>
            <div className="mt-0.5 text-[12.5px] text-ink-3">{L("הוגשה", "Submitted")} {a.waiting} · {L("מועד תשלום", "due")} <span className="num">{a.due}</span>{a.sla && <span className={a.late ? "text-bad-ink" : ""}> · {a.sla}</span>}{a.delegate && <> · {L(`כממלא/ת מקום של ${a.delegate}`, `as delegate for ${a.delegate}`)}</>}</div>
            {a.blocked && <div className="err">{L("בדיקה חוסמת — האישור מהמסך המלא בלבד (אישור חריג של Admin)", "Blocking check — approve only from the full screen (admin override)")}</div>}
            {a.overLimit && <div className="err">{L("מעל תקרת האישור שלך", "Above your approval limit")}</div>}
          </div>
          <div className="num shrink-0 text-[18px] font-semibold">{a.amount}</div>
          <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
            <Link href={`/payments/${a.id}`} className="btn btn-sm btn-ghost">{L("פתיחה", "Open")}</Link>
            <ReasonDecision id={a.id} decision="changes" size="sm" label={L("תיקון", "Changes")} title={`${L("החזרה לתיקון", "Return for changes")} · ${a.number}`} body={L(`הדרישה תחזור ל${a.supplier} לתיקון. האישורים שניתנו יבוטלו.`, `The request goes back to ${a.supplier}. Approvals given are cancelled.`)} />
            <ReasonDecision id={a.id} decision="rejected" size="sm" variant="danger" label={L("דחייה", "Reject")} title={`${L("דחיית", "Reject")} ${a.number}`} body={L(`הדחייה סופית. ${a.supplier} יקבל הודעה עם הנימוק.`, `Rejection is final. ${a.supplier} is notified with the reason.`)} />
            <ActionForm action={decideAction} className="inline">
              <input type="hidden" name="id" value={a.id} /><input type="hidden" name="decision" value="approved" />
              <SubmitButton size="sm" variant="ok" disabled={a.blocked || a.overLimit}>{L("אישור", "Approve")}</SubmitButton>
            </ActionForm>
          </div>
        </div>
      ))}
    </div>
  );
}
