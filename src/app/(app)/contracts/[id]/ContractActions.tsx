"use client";
import { ActionForm, ActionButton, ModalButton, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { remindSigner, resend, renew, cancelContract } from "../actions";

export function RemindButton({ contractId, label, size }: { contractId: string; label: string; size?: "sm" }) {
  return <ActionButton action={remindSigner} fields={{ contractId }} size={size}>{label}</ActionButton>;
}

export function ResendButton({ contractId, label, confirm, size }: { contractId: string; label: string; confirm: string; size?: "sm" }) {
  return <ActionButton action={resend} fields={{ contractId }} confirm={confirm} variant="ghost" size={size}>{label}</ActionButton>;
}

export function RenewButton({ contractId, title, value, from, to }: { contractId: string; title: string; value: string; from: string; to: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("חידוש מוקדם", "Early renewal")} title={L("חידוש חוזה", "Renew contract")} variant="ghost">
      {(close) => (
        <ActionForm action={renew} onDone={close}>
          {(s) => (
            <div className="space-y-4">
              <input type="hidden" name="contractId" value={contractId} />
              <p className="text-[13px] text-ink-2">{L("ייווצר חוזה חדש מאותה תבנית עם תוקף חדש, והוא יישלח לחתימה לפי סדר החותמים. החוזה הנוכחי יסומן ״לחידוש״.", "A new contract is created from the same template with a new validity period and sent for signature. The current one is marked “renewal due”.")}</p>
              <label className="block"><span className="lbl">{L("כותרת", "Title")}</span><input name="title" className="inp" defaultValue={title} /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("בתוקף מ־", "Valid from")}</span><input type="date" name="validFrom" className="inp ltr" defaultValue={from} required /></label>
                <label className="block"><span className="lbl">{L("בתוקף עד", "Valid to")}</span><input type="date" name="validTo" className="inp ltr" defaultValue={to} required />{s.fieldErrors?.validTo && <div className="err">{s.fieldErrors.validTo}</div>}</label>
              </div>
              <label className="block"><span className="lbl">{L("שווי", "Value")}</span><input name="value" className="inp" defaultValue={value} /></label>
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button>
                <SubmitButton>{L("יצירה ושליחה לחתימה", "Create & send")}</SubmitButton>
              </div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function CancelButton({ contractId }: { contractId: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("ביטול החוזה", "Cancel contract")} title={L("ביטול חוזה שממתין לחתימה", "Cancel a contract awaiting signature")} variant="danger">
      {(close) => (
        <ActionForm action={cancelContract} onDone={close}>
          {(s) => (
            <div className="space-y-4">
              <input type="hidden" name="contractId" value={contractId} />
              <p className="text-[13px] text-ink-2">{L("הקישורים לחתימה יבוטלו והחוזה יסומן ״נדחה לחתימה״. הנימוק נשמר ביומן הביקורת.", "Signing links stop working and the contract is marked declined. The reason is kept in the audit log.")}</p>
              <label className="block"><span className="lbl">{L("נימוק (חובה)", "Reason (required)")}</span><textarea name="reason" className="txt" rows={3} required minLength={3} />{s.fieldErrors?.reason && <div className="err">{s.fieldErrors.reason}</div>}</label>
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <button type="button" className="btn btn-ghost" onClick={close}>{L("חזרה", "Back")}</button>
                <SubmitButton variant="danger">{L("ביטול החוזה", "Cancel contract")}</SubmitButton>
              </div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}
