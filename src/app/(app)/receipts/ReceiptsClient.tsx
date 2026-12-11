"use client";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton, FileDrop } from "@/components/ui/client";
import { markReceivedAction } from "./actions";

export function ReceivedButton({ id, number, amount }: { id: string; number: string; amount: number }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("רישום קבלה", "Record receipt")} title={`${L("חשבונית מס / קבלה", "Tax invoice / receipt")} · ${number}`} size="sm" variant="primary">
      {(close) => (
        <ActionForm action={markReceivedAction} onDone={close} className="space-y-3">
          {(st) => (
            <>
              <input type="hidden" name="id" value={id} />
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block"><span className="lbl">{L("מספר מסמך", "Document no.")} *</span><input name="docNo" className="inp ltr" aria-invalid={!!st.fieldErrors?.docNo} />{st.fieldErrors?.docNo && <div className="err">{st.fieldErrors.docNo}</div>}</label>
                <label className="block"><span className="lbl">{L("תאריך הפקה", "Issue date")}</span><input type="date" name="docDate" className="inp ltr" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                <label className="block"><span className="lbl">{L("סכום המסמך", "Document amount")}</span><input name="amount" inputMode="decimal" className="inp num ltr" defaultValue={String(amount)} /></label>
              </div>
              <div><span className="lbl">{L("קובץ המסמך", "Document file")}</span><FileDrop name="file" hint={L("PDF, JPG או PNG · עד 10MB · מומלץ", "PDF, JPG or PNG · up to 10MB · recommended")} />{st.fieldErrors?.file && <div className="err">{st.fieldErrors.file}</div>}</div>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("סימון כהתקבל", "Mark received")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}
