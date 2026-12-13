"use client";
import { useState } from "react";
import { Upload } from "lucide-react";
import { ModalButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { PForm, PSubmit } from "../../_components/PForm";
import { uploadCertificate } from "../actions";

// certificates with an expiry date (others — incorporation, bank letter — have none, so no date is asked)
const DATED = ["books", "withholding", "insurance", "w8"];

export function CertUploadButton({ types, fixedType, replaceId, label, primary }: { types: { key: string; label: string }[]; fixedType?: string; replaceId?: string; label?: string; primary?: boolean }) {
  const { L } = useI18n();
  const name = fixedType ? types.find((t) => t.key === fixedType)?.label ?? fixedType : null;
  return (
    <ModalButton size={fixedType ? "sm" : undefined} variant={primary || !fixedType ? "primary" : "secondary"} label={<><Upload size={14} strokeWidth={1.6} />{label ?? L("העלאת מסמך", "Upload document")}</>} title={name ? `${L("העלאת", "Upload")} ${name}` : L("העלאת מסמך", "Upload document")}>
      {(close) => <CertForm types={types} fixedType={fixedType} replaceId={replaceId} close={close} />}
    </ModalButton>
  );
}

function CertForm({ types, fixedType, replaceId, close }: { types: { key: string; label: string }[]; fixedType?: string; replaceId?: string; close: () => void }) {
  const { L } = useI18n();
  const [type, setType] = useState(fixedType ?? "");
  const dated = DATED.includes(type);
  return (
        <PForm action={uploadCertificate} onDone={close} className="space-y-3">
          {(s) => (
            <>
              {replaceId && <input type="hidden" name="replaceId" value={replaceId} />}
              {fixedType ? <input type="hidden" name="type" value={fixedType} /> : (
                <label className="block"><span className="lbl">{L("סוג המסמך", "Document type")}</span>
                  <select name="type" className="sel h-11" value={type} onChange={(e) => setType(e.target.value)}>
                    <option value="" disabled>{L("בחירה…", "Choose…")}</option>
                    {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>{s.fieldErrors?.type && <div className="err">{s.fieldErrors.type}</div>}</label>
              )}
              {dated && (
                <label className="block"><span className="lbl">{L("בתוקף עד", "Valid until")} *</span>
                  <input name="validUntil" type="date" className="inp ltr h-11" min={new Date().toISOString().slice(0, 10)} />
                  {s.fieldErrors?.validUntil ? <div className="err">{s.fieldErrors.validUntil}</div> : <div className="hint">{L("התאריך מופיע על האישור", "The date is printed on the certificate")}</div>}</label>
              )}
              <div data-field="file"><FileDrop name="file" required />{s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}</div>
              {!s.ok && s.error && <div className="notice notice-bad">{s.error}</div>}
              <p className="text-[12px] text-ink-3">{L("המסמך ייבדק על ידי החברה ויחליף את הגרסה הקודמת לאחר האישור.", "The company checks the document; it replaces the previous version once approved.")}</p>
              <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t border-line bg-raised px-5 py-3"><button type="button" className="btn min-h-11 sm:min-h-0" onClick={close}>{L("חזרה", "Back")}</button><PSubmit pending={s.pending} className="btn btn-primary min-h-11 sm:min-h-0">{L("העלאה", "Upload")}</PSubmit></div>
            </>
          )}
        </PForm>
  );
}
