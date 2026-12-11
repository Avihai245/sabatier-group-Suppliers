"use client";
import { useState } from "react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton } from "@/components/ui/client";
import type { ActionResult } from "@/lib/action";
import { decideAction, messageAction } from "../actions";

type FormAction = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

/** Approve with optional comment. */
export function ApproveForm({ id, label, disabled }: { id: string; label: string; disabled?: boolean }) {
  const { L } = useI18n();
  return (
    <ActionForm action={decideAction} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" value="approved" />
      <textarea name="comment" className="txt" rows={2} placeholder={L("הערה לאישור (רשות)", "Approval note (optional)")} disabled={disabled} />
      <SubmitButton variant="ok" size="lg" className="w-full" disabled={disabled}>{label}</SubmitButton>
    </ActionForm>
  );
}

/** Reject / request changes — reason is mandatory and is sent to the supplier. */
export function ReasonDecision({ id, decision, label, title, body, variant = "secondary", size, className }: { id: string; decision: "rejected" | "changes"; label: string; title: string; body: string; variant?: "secondary" | "danger" | "ghost"; size?: "sm" | "lg"; className?: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={label} title={title} variant={variant} size={size} className={className}>
      {(close) => (
        <ActionForm action={decideAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="decision" value={decision} />
              <p className="text-[13px] text-ink-2">{body}</p>
              <label className="block">
                <span className="lbl">{L("נימוק — נשלח לספק ונשמר ב־Audit Log (חובה)", "Reason — sent to the supplier and stored in the audit log (required)")}</span>
                <textarea name="comment" className="txt" rows={3} required aria-invalid={!!st.fieldErrors?.comment} />
                {st.fieldErrors?.comment && <div className="err">{st.fieldErrors.comment}</div>}
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button>
                <SubmitButton variant={decision === "rejected" ? "danger" : "primary"}>{decision === "rejected" ? L("דחיית הדרישה", "Reject request") : L("החזרה לתיקון", "Return for changes")}</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Admin-only override of a blocking check, with a mandatory documented note. */
export function OverrideForm({ id }: { id: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("אישור חריג (Admin)", "Override approve (admin)")} title={L("אישור חריג מתועד", "Documented override approval")} variant="danger" size="sm">
      {(close) => (
        <ActionForm action={decideAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="decision" value="approved" />
              <input type="hidden" name="override" value="1" />
              <div className="notice notice-warn">{L("הדרישה נושאת בדיקה חוסמת. אישור חריג נרשם ב־Audit Log עם הנימוק ושמך.", "The request carries a blocking check. An override is recorded in the audit log with your note and name.")}</div>
              <label className="block"><span className="lbl">{L("נימוק לאישור החריג (חובה)", "Override justification (required)")}</span><textarea name="comment" className="txt" rows={3} aria-invalid={!!st.fieldErrors?.comment} />{st.fieldErrors?.comment && <div className="err">{st.fieldErrors.comment}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton variant="danger">{L("אישור חריג", "Override & approve")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Generic "action with a mandatory reason" (cancel, hold). */
export function ReasonAction({ action, id, label, title, body, confirm, variant = "secondary", danger }: { action: FormAction; id: string; label: string; title: string; body: string; confirm: string; variant?: "secondary" | "ghost" | "danger"; danger?: boolean }) {
  const { L } = useI18n();
  return (
    <ModalButton label={label} title={title} variant={variant} size="sm">
      {(close) => (
        <ActionForm action={action} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <p className="text-[13px] text-ink-2">{body}</p>
              <label className="block"><span className="lbl">{L("נימוק (חובה)", "Reason (required)")}</span><textarea name="reason" className="txt" rows={2} aria-invalid={!!st.fieldErrors?.reason} />{st.fieldErrors?.reason && <div className="err">{st.fieldErrors.reason}</div>}</label>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton variant={danger ? "danger" : "primary"}>{confirm}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

type Msg = { id: string; channel: string; who: string; initials: string; role: string; when: string; text: string; fromSupplier: boolean };

export function Thread({ id, messages, canWrite, supplierName, initial = "supplier" }: { id: string; messages: Msg[]; canWrite: boolean; supplierName: string; initial?: "supplier" | "internal" }) {
  const { L } = useI18n();
  const [ch, setCh] = useState<"supplier" | "internal">(initial);
  const list = messages.filter((m) => m.channel === ch);
  return (
    <div>
      <div className="seg mb-3">
        <button type="button" aria-pressed={ch === "supplier"} onClick={() => setCh("supplier")}>{L("מול הספק", "With supplier")} <span className="ms-1 num text-ink-3">{messages.filter((m) => m.channel === "supplier").length}</span></button>
        <button type="button" aria-pressed={ch === "internal"} onClick={() => setCh("internal")}>{L("פנימי", "Internal")} <span className="ms-1 num text-ink-3">{messages.filter((m) => m.channel === "internal").length}</span></button>
      </div>
      {list.length === 0 ? (
        <div className="py-4 text-[13px] text-ink-3">{ch === "supplier" ? L(`אין עדיין הודעות מול ${supplierName}.`, `No messages with ${supplierName} yet.`) : L("אין הערות פנימיות.", "No internal notes.")}</div>
      ) : (
        <ul className="mb-3 space-y-3">
          {list.map((m) => (
            <li key={m.id} className="flex gap-2.5">
              <span className={clsx("avatar", m.fromSupplier && "bg-warn-bg text-warn-ink")}>{m.initials}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px]"><span className="font-medium text-ink">{m.who}</span><span className="text-ink-3">{m.role}</span><span className="text-ink-3">· {m.when}</span></div>
                <div className="mt-0.5 whitespace-pre-wrap text-[13.5px] text-ink-2">{m.text}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <ActionForm action={messageAction} reset className="flex items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="channel" value={ch} />
          <textarea name="text" className="txt min-h-[40px] flex-1" rows={1} placeholder={ch === "supplier" ? L("הודעה לספק — נשלחת באימייל ומופיעה בפורטל", "Message to the supplier — emailed and shown in the portal") : L("הערה פנימית — אינה נראית לספק", "Internal note — not visible to the supplier")} />
          <SubmitButton size="sm">{L("שליחה", "Send")}</SubmitButton>
        </ActionForm>
      )}
      <div className="mt-2 text-[12px] text-ink-3">{L("הודעות ״מול הספק״ נשלחות באימייל ומופיעות בפורטל. הערות פנימיות נראות לצוות בלבד.", "\"With supplier\" messages are emailed and shown in the portal. Internal notes are visible to the team only.")}</div>
    </div>
  );
}
