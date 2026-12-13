"use client";
import { useCallback, useMemo, useState } from "react";
import { ActionForm, Modal, SubmitButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { createContract } from "./actions";
import { startUploadContract } from "./templates/actions";
import { SignersEditor } from "./templates/TemplateForm";
import { roleName } from "./shared";

type Person = { name: string; email: string | null };
type Sup = { id: string; label: string; sub?: string; to: Person; company: Person | null };
type Role = "supplier" | "company" | "third";
type Tpl = { id: string; label: string; title: string; months: number; signers: string; oneOff: boolean; roles: Role[]; prefill?: { id: string; type: string; label: string; required: boolean }[] };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function NewContractButton({ suppliers, templates, legal, defaultSupplier, defaultTemplate, uploadStep, variant = "primary" }: {
  suppliers: Sup[]; templates: Tpl[]; legal: Person | null; defaultSupplier?: string; defaultTemplate?: string; variant?: "primary" | "secondary";
  /** Opened as the last step of "upload a PDF and send" (the PDF is uploaded and its fields placed): confirm & send only. */
  uploadStep?: boolean;
}) {
  const { L } = useI18n();
  // opened directly (e.g. "send contract" next to a supplier that has none, or "send from this template") when a default is passed
  const [open, setOpen] = useState(!!defaultSupplier || !!defaultTemplate);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className={`btn${variant === "primary" ? " btn-primary" : ""}`} onClick={() => setOpen(true)}>{L("חוזה חדש", "New contract")}</button>
      <Modal open={open} onClose={close} title={L("חוזה חדש לחתימה", "New contract for signature")} wide>
        <NewContractForm suppliers={suppliers} templates={templates} legal={legal} defaultSupplier={defaultSupplier} defaultTemplate={defaultTemplate} uploadStep={uploadStep && !!defaultTemplate} onDone={close} />
      </Modal>
    </>
  );
}

function NewContractForm({ suppliers, templates, legal, defaultSupplier, defaultTemplate, uploadStep, onDone }: { suppliers: Sup[]; templates: Tpl[]; legal: Person | null; defaultSupplier?: string; defaultTemplate?: string; uploadStep?: boolean; onDone: () => void }) {
  const { L } = useI18n();
  // "upload a PDF" comes first: most contracts start from a document the company already has
  const [mode, setMode] = useState<"upload" | "template">(defaultTemplate && templates.length ? "template" : "upload");
  const [supId, setSupId] = useState(defaultSupplier ?? "");
  return (
    <div className="space-y-4">
      {/* the last step of "upload a PDF": the document is already chosen, so there is nothing to switch */}
      {!uploadStep && (
        <div className="seg flex-wrap" role="group" aria-label={L("איך יוצרים את החוזה", "How to create the contract")}>
          <button type="button" aria-pressed={mode === "upload"} onClick={() => setMode("upload")}>{L("העלאת PDF", "Upload a PDF")}</button>
          <button type="button" aria-pressed={mode === "template"} disabled={!templates.length} onClick={() => setMode("template")}>{L("מתבנית", "From a template")}</button>
        </div>
      )}
      <label className="block">
        <span className="lbl">{L("ספק", "Supplier")}</span>
        <select name="supplierId" form={mode === "upload" ? "nc-upload" : "nc-template"} className="sel" value={supId} onChange={(e) => setSupId(e.target.value)} required>
          <option value="" disabled>{L("בחירת ספק…", "Choose a supplier…")}</option>
          {suppliers.map((o) => <option key={o.id} value={o.id}>{o.label}{o.sub ? ` · ${o.sub}` : ""}</option>)}
        </select>
      </label>
      {mode === "upload"
        ? <UploadForm sup={suppliers.find((s) => s.id === supId)} onDone={onDone} />
        : <TemplateForm sup={suppliers.find((s) => s.id === supId)} templates={templates} legal={legal} defaultTemplate={defaultTemplate} uploadStep={uploadStep} onDone={onDone} />}
    </div>
  );
}

/** Upload a PDF → (next screen) place the fields → send. */
function UploadForm({ sup, onDone }: { sup?: Sup; onDone: () => void }) {
  const { L, locale } = useI18n();
  const [signers, setSigners] = useState<{ role: Role; label: string }[]>([{ role: "supplier", label: locale === "en" ? "Supplier" : "ספק" }, { role: "company", label: locale === "en" ? "Vendor manager" : "מנהל ספקים" }]);
  const [title, setTitle] = useState("");
  const noEmail = !!sup && !sup.to.email && signers.some((s) => s.role === "supplier");
  return (
    // no success toast: the next screen opens with its own "fields placed" banner (a toast would cover it)
    <ActionForm action={startUploadContract} id="nc-upload" reset={false} successToast={false}>
      {(s) => (
        <div className="space-y-4" data-testid="upload-contract">
          {s.fieldErrors?.supplierId && <div className="err">{s.fieldErrors.supplierId}</div>}
          <div>
            <FileDrop name="file" accept="application/pdf" label={L("גררו לכאן את ה־PDF של החוזה", "Drop the contract PDF here")} hint={L("PDF עד 10MB · בשלב הבא תמקמו על המסמך את שדות החתימה", "PDF up to 10MB · next you place the signature fields on the document")}
              onFile={(f) => { if (f && !title) setTitle(f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").slice(0, 140)); }} />
            {s.fieldErrors?.file && <div className="err">{s.fieldErrors.file}</div>}
          </div>
          <label className="block">
            <span className="lbl">{L("כותרת החוזה", "Contract title")}</span>
            <input name="title" className="inp" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} required placeholder={L("לדוגמה: הסכם שירותי צילום 2027", "e.g. Photography services agreement 2027")} />
            {s.fieldErrors?.title && <div className="err">{s.fieldErrors.title}</div>}
          </label>
          <SignersEditor value={signers} onChange={setSigners} error={s.fieldErrors?.signers} />
          <label className="flex items-start gap-2 text-[13.5px]">
            <input type="checkbox" name="saveTemplate" className="chk mt-0.5" defaultChecked />
            <span><span className="block">{L("שמירה גם כתבנית", "Save as a template too")}</span><span className="block text-[12px] text-ink-3">{L("כך תוכלו לשלוח את אותו מסמך לספקים נוספים בלי להעלות ולמקם שוב", "So you can send the same document to more suppliers without uploading and placing it again")}</span></span>
          </label>
          {noEmail && <div className="notice notice-warn">{L("לספק שנבחר אין כתובת אימייל — עדכנו אותה בכרטיס הספק לפני השליחה.", "The selected supplier has no email address — add one on the supplier page before sending.")}</div>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            <span className="me-auto text-[12.5px] text-ink-3">{L("שלב 1 מתוך 3 · אחריו מיקום השדות ושליחה", "Step 1 of 3 · then place the fields and send")}</span>
            <button type="button" className="btn btn-ghost" onClick={onDone}>{L("ביטול", "Cancel")}</button>
            <SubmitButton disabled={!sup || noEmail}>{L("המשך למיקום השדות", "Continue to place the fields")}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

function TemplateForm({ sup, templates, legal, defaultTemplate, uploadStep, onDone }: { sup?: Sup; templates: Tpl[]; legal: Person | null; defaultTemplate?: string; uploadStep?: boolean; onDone: () => void }) {
  const { L, locale } = useI18n();
  const first = templates.find((t) => t.id === defaultTemplate) ?? templates.find((t) => !t.oneOff) ?? templates[0];
  const [tplId, setTplId] = useState(first?.id ?? "");
  const tpl = templates.find((t) => t.id === tplId);
  const today = useMemo(() => new Date(), []);
  const [from, setFrom] = useState(iso(today));
  const [to, setTo] = useState(() => { const d = new Date(today); d.setMonth(d.getMonth() + (first?.months ?? 12)); return iso(d); });
  const [title, setTitle] = useState(first?.title ?? "");
  const recompute = (f: string, months: number) => { const d = new Date(f); if (isNaN(d.getTime())) return; d.setMonth(d.getMonth() + months); setTo(iso(d)); };
  // who receives it, in signing order — resolved on the server the same way sending resolves it
  const order = (tpl?.roles ?? []).map((r) => ({ role: r, p: r === "supplier" ? sup?.to ?? null : r === "company" ? sup?.company ?? null : legal }));
  const firstTo = order[0];
  const noEmail = !!firstTo && firstTo.role === "supplier" && !!sup && !sup.to.email;
  const fixed = !!tpl && (tpl.oneOff || uploadStep); // a PDF uploaded for this contract: the template is not a choice
  return (
    <ActionForm action={createContract} id="nc-template">
      {(s) => (
        <div className="space-y-4">
          {s.fieldErrors?.supplierId && <div className="err">{s.fieldErrors.supplierId}</div>}
          <label className="block">
            <span className="lbl">{fixed ? L("מסמך", "Document") : L("תבנית", "Template")}</span>
            {fixed ? (
              <><input type="hidden" name="templateId" value={tplId} /><div className="inp flex items-center truncate">{tpl!.label}</div></>
            ) : (
              <select name="templateId" className="sel" value={tplId} onChange={(e) => { setTplId(e.target.value); const t = templates.find((x) => x.id === e.target.value); if (t) { recompute(from, t.months); setTitle(t.title); } }} required>
                {templates.filter((o) => !o.oneOff || o.id === tplId).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            )}
            {s.fieldErrors?.templateId && <div className="err">{s.fieldErrors.templateId}</div>}
          </label>
          <label className="block">
            <span className="lbl">{L("כותרת החוזה", "Contract title")}</span>
            <input name="title" className="inp" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="lbl">{L("בתוקף מ־", "Valid from")}</span>
              <input type="date" name="validFrom" className="inp ltr" value={from} onChange={(e) => { setFrom(e.target.value); if (tpl) recompute(e.target.value, tpl.months); }} required />
            </label>
            <label className="block">
              <span className="lbl">{L("בתוקף עד", "Valid to")}</span>
              <input type="date" name="validTo" className="inp ltr" value={to} onChange={(e) => setTo(e.target.value)} required />
              {s.fieldErrors?.validTo && <div className="err">{s.fieldErrors.validTo}</div>}
            </label>
            <label className="block">
              <span className="lbl">{L("שווי / תמורה", "Value")}</span>
              <input name="value" className="inp" placeholder={L("לדוגמה ₪12,000 לחודש", "e.g. ₪12,000 / month")} maxLength={80} />
            </label>
          </div>
          {tpl?.prefill && tpl.prefill.length > 0 && (
            <fieldset className="space-y-3 rounded-lg border border-line p-3" data-testid="prefill">
              <legend className="px-1 text-[12.5px] text-ink-2">{L("שדות שאתם ממלאים לפני השליחה · יוטבעו במסמך", "Fields you fill in before sending · stamped on the document")}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {tpl.prefill.map((f) => f.type === "checkbox" ? (
                  <label key={f.id} className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name={`pf_${f.id}`} value="1" className="chk" required={f.required} /> {f.label}{f.required ? " *" : ""}</label>
                ) : (
                  <label key={f.id} className="block"><span className="lbl">{f.label}{f.required ? " *" : ""}</span><input name={`pf_${f.id}`} className="inp" maxLength={300} required={f.required} dir="auto" /></label>
                ))}
              </div>
            </fieldset>
          )}
          {tpl && (
            <div className="rounded-lg border border-line bg-fill/40 px-3 py-2.5 text-[13.5px]" data-testid="send-summary">
              {!sup ? <span className="text-ink-3">{L("בחרו ספק כדי לראות למי החוזה יישלח", "Choose a supplier to see who it goes to")}</span> : (
                <div className="space-y-1">
                  <div>
                    <span className="text-ink-3">{L("יישלח אל", "Will be sent to")}: </span>
                    <span className="font-medium">{firstTo?.p?.name ?? "—"}</span>
                    {firstTo?.p?.email ? <> · <bdi className="ltr">{firstTo.p.email}</bdi></> : null}
                    {order.length > 1 && (
                      <>{L(", ואחריו: ", ", then: ")}{order.slice(1).map((o) => `${o.p?.name ?? "—"} (${roleName(o.role, locale)})`).join(locale === "en" ? " → " : " ← ")}</>
                    )}
                  </div>
                  <div className="text-[12.5px] text-ink-3">{L("כל חותם מקבל קישור אישי ואימות בקוד חד־פעמי, ורק אחרי שהקודם לו חתם.", "Each signer gets a personal link with a one-time code, only after the previous one has signed.")}</div>
                </div>
              )}
              <a href={`/api/contracts/templates/${tpl.id}/pdf`} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-[13px] text-accent hover:underline">{L("תצוגה מקדימה של המסמך", "Preview the document")} ↗</a>
            </div>
          )}
          {noEmail && <div className="notice notice-warn">{L("לספק שנבחר אין כתובת אימייל — עדכנו אותה בכרטיס הספק לפני השליחה.", "The selected supplier has no email address — add one on the supplier page before sending.")}</div>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            {uploadStep && <span className="me-auto text-[12.5px] text-ink-3" data-testid="upload-step">{L("שלב 3 מתוך 3 · אישור ושליחה", "Step 3 of 3 · confirm & send")}</span>}
            <button type="button" className="btn btn-ghost" onClick={onDone}>{L("ביטול", "Cancel")}</button>
            <SubmitButton disabled={noEmail}>{L("יצירה ושליחה לחתימה", "Create & send for signature")}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
