"use client";
import { Upload } from "lucide-react";
import { ModalButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../../_components/PForm";
import { uploadCertificate } from "../actions";

export function CertUploadButton({ types, fixedType, replaceId, label, primary }: { types: { key: string; label: string }[]; fixedType?: string; replaceId?: string; label?: string; primary?: boolean }) {
  const { L } = useI18n();
  const name = fixedType ? types.find((t) => t.key === fixedType)?.label ?? fixedType : null;
  return (
    <ModalButton size={fixedType ? "sm" : undefined} variant={primary || !fixedType ? "primary" : "secondary"} label={<><Upload size={14} strokeWidth={1.6} />{label ?? L("העלאת מסמך", "Upload document")}</>} title={name ? `${L("העלאת", "Upload")} ${name}` : L("העלאת מסמך", "Upload document")}>
      {(close) => (
        <PForm action={uploadCertificate} onDone={close} className="space-y-3">
          {(s) => (
            <>
              {replaceId && <input type="hidden" name="replaceId" value={replaceId} />}
              {fixedType ? <input type="hidden" name="type" value={fixedType} /> : (
                <label className="block"><span className="lbl">{L("סוג המסמך", "Document type")}</span>
                  <select name="type" className="sel" required defaultValue="">
                    <option value="" disabled>{L("בחירה…", "Choose…")}</option>
                    {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>{s.fieldErrors?.type && <div className="err">{s.fieldErrors.type}</div>}</label>
              )}
              <label className="block"><span className="lbl">{L("בתוקף עד", "Valid until")}</span>
                <input name="validUntil" type="date" className="inp ltr" min={new Date().toISOString().slice(0, 10)} />
                {s.fieldErrors?.validUntil ? <div className="err">{s.fieldErrors.validUntil}</div> : <div className="hint">{L("חובה לאישור ניהול ספרים, ניכוי במקור וביטוח", "Required for bookkeeping, withholding and insurance certificates")}</div>}</label>
              <div><FileDrop name="file" required />{s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}</div>
              {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
              <p className="text-[12px] text-ink-3">{L("הגרסה החדשה תחליף את הקודמת, ואיש הקשר שלך בחברה יקבל עדכון.", "The new version replaces the previous one, and your company contact is notified.")}</p>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><PSubmit pending={s.pending}>{L("העלאה", "Upload")}</PSubmit></div>
            </>
          )}
        </PForm>
      )}
    </ModalButton>
  );
}
