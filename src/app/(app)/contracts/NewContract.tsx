"use client";
import { useCallback, useMemo, useState } from "react";
import { ActionForm, Modal, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { createContract } from "./actions";

type Opt = { id: string; label: string; sub?: string };
type Tpl = Opt & { months: number; signers: string; prefill?: { id: string; type: string; label: string; required: boolean }[] };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function NewContractButton({ suppliers, templates, defaultSupplier, variant = "primary" }: { suppliers: Opt[]; templates: Tpl[]; defaultSupplier?: string; variant?: "primary" | "secondary" }) {
  const { L } = useI18n();
  // opened directly (e.g. "send contract" next to a supplier that has none) when a default supplier is passed
  const [open, setOpen] = useState(!!defaultSupplier);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className={`btn${variant === "primary" ? " btn-primary" : ""}`} onClick={() => setOpen(true)}>{L("חוזה חדש", "New contract")}</button>
      <Modal open={open} onClose={close} title={L("חוזה חדש לחתימה", "New contract for signature")} wide>
        <NewContractForm suppliers={suppliers} templates={templates} defaultSupplier={defaultSupplier} onDone={close} />
      </Modal>
    </>
  );
}

function NewContractForm({ suppliers, templates, defaultSupplier, onDone }: { suppliers: Opt[]; templates: Tpl[]; defaultSupplier?: string; onDone: () => void }) {
  const { L } = useI18n();
  const [tplId, setTplId] = useState(templates[0]?.id ?? "");
  const tpl = templates.find((t) => t.id === tplId);
  const today = useMemo(() => new Date(), []);
  const [from, setFrom] = useState(iso(today));
  const [to, setTo] = useState(() => { const d = new Date(today); d.setMonth(d.getMonth() + (templates[0]?.months ?? 12)); return iso(d); });
  const [title, setTitle] = useState(templates[0]?.label ?? "");
  const recompute = (f: string, months: number) => { const d = new Date(f); if (isNaN(d.getTime())) return; d.setMonth(d.getMonth() + months); setTo(iso(d)); };
  return (
    <ActionForm action={createContract} onDone={onDone}>
      {(s) => (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="lbl">{L("ספק", "Supplier")}</span>
              <select name="supplierId" className="sel" defaultValue={defaultSupplier ?? ""} required>
                <option value="" disabled>{L("בחירת ספק…", "Choose a supplier…")}</option>
                {suppliers.map((o) => <option key={o.id} value={o.id}>{o.label}{o.sub ? ` · ${o.sub}` : ""}</option>)}
              </select>
              {s.fieldErrors?.supplierId && <div className="err">{s.fieldErrors.supplierId}</div>}
            </label>
            <label className="block">
              <span className="lbl">{L("תבנית", "Template")}</span>
              <select name="templateId" className="sel" value={tplId} onChange={(e) => { setTplId(e.target.value); const t = templates.find((x) => x.id === e.target.value); if (t) { recompute(from, t.months); setTitle(t.label); } }} required>
                {templates.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              {tpl && <div className="hint">{L("סדר חותמים", "Signing order")}: {tpl.signers}</div>}
              {s.fieldErrors?.templateId && <div className="err">{s.fieldErrors.templateId}</div>}
            </label>
          </div>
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
          <p className="hint">{L("המסמך יופק מהתבנית עם פרטי הספק, יישמר עם hash ויישלח לחותם הראשון עם קישור אישי ואימות בקוד חד־פעמי.", "The document is generated from the template with the supplier's details, hashed, and sent to the first signer with a personal link and one-time code verification.")}</p>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" className="btn btn-ghost" onClick={onDone}>{L("ביטול", "Cancel")}</button>
            <SubmitButton>{L("יצירה ושליחה לחתימה", "Create & send for signature")}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
