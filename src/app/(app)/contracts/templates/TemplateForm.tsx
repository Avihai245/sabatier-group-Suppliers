"use client";
import { useState } from "react";
import { ActionForm, SubmitButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";

type Role = "supplier" | "company" | "third";
type Signer = { role: Role; label: string };
const ROLE: Record<Role, [string, string]> = { supplier: ["ספק", "Supplier"], company: ["מנהל ספקים (החברה)", "Vendor manager (company)"], third: ["יועץ משפטי", "Legal counsel"] };

export const SAMPLE_BODY = `הסכם מסגרת לשירותים

הסכם זה נערך בין {{org}} ("החברה") לבין {{supplier}} ("הספק"), ח.פ / ע.מ {{legalId}}.

1. השירותים, ההיקף והתמורה לכל פרויקט נקבעים בשיוך שנפתח לספק במערכת.
2. תנאי תשלום: שוטף + {{terms}} מיום אישור הדרישה. תמורה: {{value}}.
3. הספק מתחייב להמציא חשבונית מס / קבלה לכל תשלום ולשמור על תוקף אישורי המס והביטוח.
4. סודיות: הספק ישמור בסודיות כל מידע שיגיע אליו במסגרת ההתקשרות.
5. תוקף ההסכם: מ־{{from}} ועד {{to}}. כל צד רשאי לסיים בהודעה של 30 יום.`;

export function SignersEditor({ value, onChange, error }: { value: Signer[]; onChange: (s: Signer[]) => void; error?: string }) {
  const { L, locale } = useI18n();
  const missing = (Object.keys(ROLE) as Role[]).filter((r) => !value.some((s) => s.role === r));
  const move = (i: number, d: number) => { const n = [...value]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); };
  return (
    <div>
      <span className="lbl">{L("סדר חותמים", "Signing order")}</span>
      <ol className="space-y-2">
        {value.map((s, i) => (
          <li key={s.role} className="flex items-center gap-2 rounded-lg border border-line bg-fill/40 px-3 py-2">
            <span className="num grid h-6 w-6 place-items-center rounded-full bg-accent-100 text-[12px] text-accent">{i + 1}</span>
            <span className="w-36 shrink-0 text-[13px] text-ink-2">{locale === "en" ? ROLE[s.role][1] : ROLE[s.role][0]}</span>
            <input className="inp h-8 flex-1" value={s.label} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label={L("תווית", "Label")} />
            <button type="button" className="btn btn-ghost btn-sm btn-icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label="up">↑</button>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label="down">↓</button>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" disabled={value.length === 1} onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="remove">✕</button>
          </li>
        ))}
      </ol>
      {missing.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {missing.map((r) => <button key={r} type="button" className="chip" onClick={() => onChange([...value, { role: r, label: ROLE[r][0] }])}>+ {locale === "en" ? ROLE[r][1] : ROLE[r][0]}</button>)}
        </div>
      )}
      {error ? <div className="err">{error}</div> : <div className="hint">{L("כל חותם מקבל קישור רק כשהקודם לו חתם", "Each signer gets a link only after the previous one signed")}</div>}
      <input type="hidden" name="signers" value={JSON.stringify(value.map((s, i) => ({ ...s, order: i + 1 })))} />
    </div>
  );
}

export function TemplateForm({ action, initial, isNew, hasBasePdf, onDone }: {
  action: (p: ActionResult, fd: FormData) => Promise<ActionResult>;
  initial?: { id: string; name: string; nameEn: string; note: string; months: number; autoRenew: boolean; body: string; signers: Signer[] };
  isNew?: boolean; hasBasePdf?: boolean; onDone?: () => void;
}) {
  const { L } = useI18n();
  const [mode, setMode] = useState<"body" | "pdf">(hasBasePdf ? "pdf" : "body");
  const [signers, setSigners] = useState<Signer[]>(initial?.signers ?? [{ role: "supplier", label: "ספק" }, { role: "company", label: "מנהל ספקים" }]);
  return (
    <ActionForm action={action} onDone={onDone}>
      {(s) => (
        <div className="space-y-5">
          {initial && <input type="hidden" name="id" value={initial.id} />}
          <input type="hidden" name="mode" value={mode} />
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block"><span className="lbl">{L("שם התבנית", "Template name")}</span><input name="name" className="inp" defaultValue={initial?.name} required maxLength={80} />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
            <label className="block"><span className="lbl">{L("שם באנגלית (רשות)", "English name (optional)")}</span><input name="nameEn" className="inp" dir="ltr" defaultValue={initial?.nameEn} maxLength={80} /></label>
            <label className="block md:col-span-2"><span className="lbl">{L("הערה", "Note")}</span><input name="note" className="inp" defaultValue={initial?.note} maxLength={140} placeholder={L("לדוגמה: ברירת מחדל לספקים מקומיים", "e.g. default for local suppliers")} /></label>
            <label className="block"><span className="lbl">{L("תוקף (חודשים)", "Validity (months)")}</span><input name="validityMonths" type="number" min={1} max={120} className="inp num" defaultValue={initial?.months ?? 12} required />{s.fieldErrors?.validityMonths && <div className="err">{s.fieldErrors.validityMonths}</div>}</label>
            <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" name="autoRenew" className="chk" defaultChecked={initial?.autoRenew} /> {L("חידוש אוטומטי לפני תום התוקף", "Auto-renew before expiry")}</label>
          </div>
          <SignersEditor value={signers} onChange={setSigners} error={s.fieldErrors?.signers} />
          {isNew && (
            <div className="seg">
              <button type="button" aria-pressed={mode === "body"} onClick={() => setMode("body")}>{L("כתיבת נוסח", "Write the text")}</button>
              <button type="button" aria-pressed={mode === "pdf"} onClick={() => setMode("pdf")}>{L("העלאת PDF קיים", "Upload an existing PDF")}</button>
            </div>
          )}
          {mode === "pdf" ? (
            <div>
              {(isNew || hasBasePdf) && <FileDrop name="file" accept="application/pdf" label={isNew ? L("גררו PDF של ההסכם לכאן", "Drop the agreement PDF here") : L("החלפת קובץ ה־PDF (רשות)", "Replace the PDF (optional)")} hint={L("PDF עד 10MB · אחרי ההעלאה תמקמו את שדות החתימה על העמודים", "PDF up to 10MB · after uploading, place the signature fields on the pages")} />}
              {s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}
            </div>
          ) : (
            <label className="block">
              <span className="lbl">{L("נוסח ההסכם", "Agreement text")}</span>
              <textarea name="body" className="txt font-[inherit]" rows={14} defaultValue={initial?.body ?? SAMPLE_BODY} />
              {s.fieldErrors?.body ? <div className="err">{s.fieldErrors.body}</div> : <div className="hint">{L("השורה הראשונה היא הכותרת. משתנים:", "The first line is the title. Placeholders:")} <span className="ltr">{"{{org}} {{supplier}} {{legalId}} {{terms}} {{from}} {{to}} {{value}}"}</span></div>}
            </label>
          )}
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            {onDone && <button type="button" className="btn btn-ghost" onClick={onDone}>{L("ביטול", "Cancel")}</button>}
            <SubmitButton>{isNew ? L("יצירה והמשך לשדות החתימה", "Create & place signature fields") : L("שמירה", "Save")}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
