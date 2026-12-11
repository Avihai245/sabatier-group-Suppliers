"use client";
import { useState } from "react";
import { ActionForm, ActionButton, ModalButton, SubmitButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { notifySupplier, requestDoc, uploadReplacement, saveRules, runScan } from "./actions";

type TypeOpt = { key: string; label: string };

export function NotifyButton({ supplierId, type, missing }: { supplierId: string; type: string; missing?: boolean }) {
  const { L } = useI18n();
  return <ActionButton action={notifySupplier} fields={{ supplierId, type, missing: missing ? "1" : "0" }} size="sm">{L("התראה לספק", "Notify supplier")}</ActionButton>;
}

export function RequestButton({ supplierId, supplierName, types, defaultType, size = "sm" }: { supplierId: string; supplierName: string; types: TypeOpt[]; defaultType?: string; size?: "sm" }) {
  const { L } = useI18n();
  const now = new Date();
  return (
    <ModalButton label={L("בקשת מסמך", "Request document")} title={`${L("בקשת מסמך", "Request a document")} · ${supplierName}`} size={size} variant="ghost">
      {(close) => (
        <ActionForm action={requestDoc} onDone={close}>
          {(s) => (
            <div className="space-y-4">
              <input type="hidden" name="supplierId" value={supplierId} />
              <label className="block"><span className="lbl">{L("סוג מסמך", "Document type")}</span>
                <select name="type" className="sel" defaultValue={defaultType ?? types[0]?.key}>{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
                {s.fieldErrors?.type && <div className="err">{s.fieldErrors.type}</div>}
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("חודש (רשות)", "Month (optional)")}</span>
                  <select name="month" className="sel" defaultValue=""><option value="">—</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={String(i + 1)}>{String(i + 1).padStart(2, "0")}</option>)}</select>
                </label>
                <label className="block"><span className="lbl">{L("שנה", "Year")}</span>
                  <select name="year" className="sel" defaultValue={String(now.getFullYear())}>{[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => <option key={y} value={y}>{y}</option>)}</select>
                </label>
              </div>
              <label className="block"><span className="lbl">{L("הערה לספק", "Note to supplier")}</span><textarea name="note" className="txt" rows={3} maxLength={500} /></label>
              <p className="hint">{L("הספק יקבל מייל עם קישור מאובטח להעלאה. הבקשה תסומן כהושלמה כשהמסמך יתקבל.", "The supplier receives an email with a secure upload link. The request closes when the document arrives.")}</p>
              <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שליחת בקשה", "Send request")}</SubmitButton></div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function UploadButton({ supplierId, supplierName, type, typeLabel, name, required, types }: { supplierId: string; supplierName: string; type?: string; typeLabel?: string; name?: string; required?: boolean; types: TypeOpt[] }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("העלאת גרסה", "Upload new")} title={`${L("העלאת אישור מעודכן", "Upload an updated certificate")} · ${supplierName}`} size="sm" variant="ghost">
      {(close) => (
        <ActionForm action={uploadReplacement} onDone={close}>
          {(s) => (
            <div className="space-y-4">
              <input type="hidden" name="supplierId" value={supplierId} />
              {type ? <input type="hidden" name="type" value={type} /> : null}
              {type ? <div className="text-[13px] text-ink-2">{typeLabel}</div> : (
                <label className="block"><span className="lbl">{L("סוג", "Type")}</span><select name="type" className="sel">{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
              )}
              <label className="block"><span className="lbl">{L("שם המסמך", "Document name")}</span><input name="name" className="inp" defaultValue={name} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("בתוקף עד", "Valid until")}</span><input type="date" name="validUntil" className="inp ltr" /></label>
                <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" name="required" value="on" className="chk" defaultChecked={required ?? true} /> {L("חובה (חוסם תשלום כשפג)", "Required (blocks payment when expired)")}</label>
              </div>
              <input type="hidden" name="requiredSet" value="1" />
              <FileDrop name="file" accept="application/pdf,image/png,image/jpeg" />
              {s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}
              <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירת גרסה חדשה", "Save new version")}</SubmitButton></div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function RulesForm({ rules, canEdit }: { rules: { lead: number; notifySupplier: boolean; notifyOwner: boolean; activeOnly: boolean }; canEdit: boolean }) {
  const { L } = useI18n();
  const [lead, setLead] = useState(rules.lead);
  const toggles = [
    { key: "notifySupplier", label: L("התראה לספק במייל עם קישור להעלאה", "Email the supplier an upload link"), note: L("נשלח פעם ב־24 שעות לכל היותר לכל מסמך", "At most once per 24h per document"), on: rules.notifySupplier },
    { key: "notifyOwner", label: L("עדכון גם ל־Owner הפנימי", "Also notify the internal owner"), note: L("מנהל הספק מקבל סיכום לפני שהמסמך פג", "The supplier's owner gets a summary before expiry"), on: rules.notifyOwner },
    { key: "activeOnly", label: L("רק ספקים פעילים", "Active suppliers only"), note: L("ספק מושהה / לא פעיל — מסומן אך לא מקבל התראה", "On-hold / inactive suppliers are flagged but not emailed"), on: rules.activeOnly },
  ];
  return (
    <ActionForm action={saveRules}>
      <input type="hidden" name="lead" value={lead} />
      <div className="space-y-4">
        <div>
          <div className="lbl">{L("התראה מראש", "Notify ahead")}</div>
          <div className="seg">
            {[14, 30, 60].map((n) => <button key={n} type="button" disabled={!canEdit} aria-pressed={lead === n} onClick={() => setLead(n)}>{L(`${n} יום`, `${n} days`)}</button>)}
          </div>
        </div>
        <div className="space-y-3">
          {toggles.map((t) => (
            <label key={t.key} className="flex items-start gap-2.5">
              <input type="checkbox" name={t.key} className="chk mt-0.5" defaultChecked={t.on} disabled={!canEdit} />
              <span><span className="block text-[13.5px]">{t.label}</span><span className="block text-[12px] text-ink-3">{t.note}</span></span>
            </label>
          ))}
        </div>
        {canEdit && <SubmitButton variant="secondary" size="sm">{L("שמירת הכללים", "Save rules")}</SubmitButton>}
      </div>
    </ActionForm>
  );
}

export function ScanButton() {
  const { L } = useI18n();
  return <ActionButton action={runScan} variant="primary">{L("הרצת בדיקת תוקף", "Run validity check")}</ActionButton>;
}
