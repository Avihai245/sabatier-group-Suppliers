"use client";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { emailDecideAction } from "./actions";

export function EmailDecision({ token, blocked }: { token: string; blocked: boolean }) {
  const { L } = useI18n();
  const [mode, setMode] = useState<"approve" | "rejected" | "changes">("approve");
  return (
    <div className="card card-pad space-y-3">
      <div className="seg w-full">
        <button type="button" className="flex-1 justify-center" aria-pressed={mode === "approve"} onClick={() => setMode("approve")}>{L("אישור", "Approve")}</button>
        <button type="button" className="flex-1 justify-center" aria-pressed={mode === "changes"} onClick={() => setMode("changes")}>{L("בקשת תיקון", "Request changes")}</button>
        <button type="button" className="flex-1 justify-center" aria-pressed={mode === "rejected"} onClick={() => setMode("rejected")}>{L("דחייה", "Reject")}</button>
      </div>
      <ActionForm action={emailDecideAction} className="space-y-3" key={mode}>
        {(st) => (
          <>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="decision" value={mode === "approve" ? "approved" : mode} />
            {mode === "approve" ? (
              <>
                {blocked && <div className="err">{L("בדיקה חוסמת מונעת אישור — יש להיכנס למערכת לטיפול.", "A blocking check prevents approval — sign in to handle it.")}</div>}
                <SubmitButton variant="ok" size="lg" className="w-full" disabled={blocked}>{L("אישור התשלום", "Approve payment")}</SubmitButton>
              </>
            ) : (
              <>
                <label className="block"><span className="lbl">{L("נימוק — נשלח לספק (חובה)", "Reason — sent to the supplier (required)")}</span><textarea name="comment" className="txt" rows={3} aria-invalid={!!st.fieldErrors?.comment} />{st.fieldErrors?.comment && <div className="err">{st.fieldErrors.comment}</div>}</label>
                <SubmitButton variant={mode === "rejected" ? "danger" : "primary"} size="lg" className="w-full">{mode === "rejected" ? L("דחיית הדרישה", "Reject request") : L("החזרה לתיקון", "Return for changes")}</SubmitButton>
              </>
            )}
            {!st.ok && st.error && !st.fieldErrors && <div className="notice notice-bad">{st.error}</div>}
          </>
        )}
      </ActionForm>
    </div>
  );
}
