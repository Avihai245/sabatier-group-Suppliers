"use client";
import { useState } from "react";
import { ActionForm, ModalButton, SubmitButton, ActionButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { FieldErr, PartnerFields } from "../ui";
import {
  setClientStatus, setPartner, addClientField, updateMediaBudget, linkSupplier, unlinkSupplier,
  postClientMessage, saveReminder, reminderOp, updateClient,
} from "../actions";

type Opt = { id: string; name: string };

export function StatusSeg({ id, status, disabled }: { id: string; status: string; disabled?: boolean }) {
  const { L } = useI18n();
  const opts: [string, string][] = [["active", L("פעיל", "Active")], ["hold", L("מושהה", "On hold")], ["inactive", L("לא פעיל", "Inactive")]];
  return (
    <ActionForm action={setClientStatus} className="inline">
      <input type="hidden" name="id" value={id} />
      <div className="seg" role="group" aria-label={L("סטטוס לקוח", "Client status")}>
        {opts.map(([k, l]) => (
          <button key={k} type="submit" name="status" value={k} aria-pressed={status === k} disabled={disabled || status === k}>{l}</button>
        ))}
      </div>
    </ActionForm>
  );
}

export function PartnerEditor({ id, partners, cur }: { id: string; partners: Opt[]; cur: { partnerId: string | null; partnerDir: string | null; feeType: string | null; fee: number | null } }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("עריכת מקור", "Edit source")} title={L("מקור שיתוף פעולה ועמלה", "Partnership source & fee")} size="sm" variant="ghost">
      {(close) => (
        <ActionForm action={setPartner} onDone={close} className="space-y-4">
          {(s) => (<>
            <input type="hidden" name="id" value={id} />
            <PartnerFields partners={partners} defaults={cur} s={s} />
            <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

type FieldDef = { key: string; label: string; type: string; group: string; options: string[] };

/** The one place to edit a client: core details and every client field, saved together. */
export function EditClientButton({ c, owners, defs, values, groupLabel }: { c: { id: string; name: string; retainer: number; cardcomId: string | null; ownerId: string | null; currency: string }; owners: Opt[]; defs: FieldDef[]; values: Record<string, string>; groupLabel: Record<string, string> }) {
  const { L } = useI18n();
  const groups = [...new Set(defs.map((d) => d.group))];
  return (
    <ModalButton label={L("עריכת פרטי הלקוח", "Edit client details")} title={L("פרטי הלקוח", "Client details")} size="sm" wide>
      {(close) => (
        <ActionForm action={updateClient} onDone={close} className="space-y-4">
          {(s) => (<>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="withFields" value="1" />
            <fieldset>
              <legend className="kicker mb-2">{L("מסחרי · בסיס", "Commercial · core")}</legend>
              <label className="block"><span className="lbl">{L("שם הלקוח", "Client name")}</span><input name="name" className="inp" defaultValue={c.name} required /><FieldErr s={s} k="name" /></label>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("מנהל לקוח", "Client owner")}</span><select name="ownerId" className="sel" defaultValue={c.ownerId ?? ""}><option value="">—</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><FieldErr s={s} k="ownerId" /></label>
                <label className="block"><span className="lbl">{L("ריטיינר חודשי", "Monthly retainer")}</span><input name="retainer" className="inp num ltr" inputMode="decimal" defaultValue={c.retainer} /><FieldErr s={s} k="retainer" /></label>
                <label className="block"><span className="lbl">{L("מזהה קארדקום", "Cardcom id")}</span><input name="cardcomId" className="inp ltr" defaultValue={c.cardcomId ?? ""} /><FieldErr s={s} k="cardcomId" /></label>
                <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span><select name="currency" className="sel" defaultValue={c.currency}><option value="ILS">{L("₪ שקל", "₪ ILS")}</option><option value="USD">{L("$ דולר", "$ USD")}</option><option value="EUR">{L("€ אירו", "€ EUR")}</option></select></label>
              </div>
              <div className="hint">{L("התקציב הממומן החודשי מתעדכן בכרטיס ״תקציב ממומן״ (למורשי המדיה).", "The monthly media budget is updated on the “Media budget” card (media-authorized users).")}</div>
            </fieldset>
            {groups.map((g) => (
              <fieldset key={g}>
                <legend className="kicker mb-2">{groupLabel[g] ?? g}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {defs.filter((d) => d.group === g).map((d) => (
                    <label key={d.key} className="block">
                      <span className="lbl">{d.label}</span>
                      {d.type === "select" ? (
                        <select name={`f_${d.key}`} className="sel" defaultValue={values[d.key] ?? ""}><option value="">—</option>{d.options.map((o) => <option key={o}>{o}</option>)}</select>
                      ) : d.type === "bool" ? (
                        <><input type="hidden" name={`f_${d.key}`} value="" /><input type="checkbox" name={`f_${d.key}`} className="chk" defaultChecked={values[d.key] === "true"} /></>
                      ) : (
                        <input name={`f_${d.key}`} className={["number", "currency", "percent", "email", "phone"].includes(d.type) ? "inp ltr num" : "inp"} type={d.type === "date" ? "date" : d.type === "email" ? "email" : "text"} defaultValue={values[d.key] ?? ""} inputMode={["number", "currency", "percent"].includes(d.type) ? "decimal" : undefined} />
                      )}
                      <FieldErr s={s} k={`f_${d.key}`} />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function AddFieldButton({ clientId, catalog, types, groups }: { clientId: string; catalog: { key: string; label: string; type: string; group: string }[]; types: [string, string][]; groups: [string, string][] }) {
  const { L } = useI18n();
  const [mode, setMode] = useState<"catalog" | "custom">(catalog.length ? "catalog" : "custom");
  const [pick, setPick] = useState<string>("");
  const [type, setType] = useState("text");
  return (
    <ModalButton label={L("הוספת שדה", "Add field")} title={L("הוספת שדה ללקוחות", "Add a client field")} size="sm" wide>
      {(close) => (
        <div className="space-y-4">
          <div className="seg" role="group">
            <button type="button" aria-pressed={mode === "catalog"} onClick={() => setMode("catalog")}>{L("שדות מוכנים", "Ready-made")}</button>
            <button type="button" aria-pressed={mode === "custom"} onClick={() => setMode("custom")}>{L("שדה מותאם", "Custom field")}</button>
          </div>
          <ActionForm action={addClientField} onDone={close} className="space-y-4">
            {(s) => (<>
              <input type="hidden" name="clientId" value={clientId} />
              {mode === "catalog" ? (
                catalog.length ? (
                  <>
                    <input type="hidden" name="catalog" value={pick} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      {catalog.map((f) => (
                        <button key={f.key} type="button" onClick={() => setPick(f.key)} className="card card-pad text-start transition-colors hover:border-line-2" aria-pressed={pick === f.key} style={pick === f.key ? { borderColor: "var(--accent)" } : undefined}>
                          <div className="font-medium">{f.label}</div>
                          <div className="text-[12px] text-ink-3">{types.find((t) => t[0] === f.type)?.[1]} · {groups.find((g) => g[0] === f.group)?.[1]}</div>
                        </button>
                      ))}
                    </div>
                  </>
                ) : <div className="text-ink-3">{L("כל השדות המוכנים כבר נוספו.", "All ready-made fields were already added.")}</div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="lbl">{L("שם השדה", "Field name")} *</span><input name="label" className="inp" /><FieldErr s={s} k="label" /></label>
                  <label className="block"><span className="lbl">{L("שם באנגלית", "English name")}</span><input name="labelEn" className="inp ltr" /></label>
                  <label className="block"><span className="lbl">{L("סוג", "Type")}</span><select name="type" className="sel" value={type} onChange={(e) => setType(e.target.value)}>{types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><FieldErr s={s} k="type" /></label>
                  <label className="block"><span className="lbl">{L("קבוצה", "Group")}</span><select name="group" className="sel" defaultValue="commercial">{groups.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><FieldErr s={s} k="group" /></label>
                  {type === "select" && <label className="block sm:col-span-2"><span className="lbl">{L("אפשרויות (מופרדות בפסיק)", "Options (comma separated)")}</span><input name="options" className="inp" /><FieldErr s={s} k="options" /></label>}
                </div>
              )}
              <label className="block"><span className="lbl">{L("ערך ללקוח הזה (אופציונלי)", "Value for this client (optional)")}</span><input name="value" className="inp" /></label>
              <p className="hint">{L("שדה שנוסף כאן זמין לכל הלקוחות, ונשמר כשדה מותאם של הארגון — בלי פיתוח.", "A field added here is available on every client and saved as an organization custom field — no development needed.")}</p>
              <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton disabled={mode === "catalog" && !pick}>{L("הוספה", "Add")}</SubmitButton></div>
            </>)}
          </ActionForm>
        </div>
      )}
    </ModalButton>
  );
}

export function MediaBudgetForm({ id, current, disabled }: { id: string; current: number; disabled?: boolean }) {
  const { L } = useI18n();
  const [scope, setScope] = useState<"month" | "onward">("month");
  return (
    <ActionForm action={updateMediaBudget} className="space-y-2" reset>
      {(s) => (<>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="scope" value={scope} />
        <div className="seg" role="group">
          <button type="button" aria-pressed={scope === "month"} onClick={() => setScope("month")}>{L("לחודש זה", "This month")}</button>
          <button type="button" aria-pressed={scope === "onward"} onClick={() => setScope("onward")}>{L("מהחודש והלאה", "From this month on")}</button>
        </div>
        <div className="flex gap-2">
          <input name="amount" className="inp num ltr" inputMode="decimal" placeholder={String(current)} disabled={disabled} />
          <SubmitButton variant="secondary" disabled={disabled}>{L("עדכון תקציב", "Update budget")}</SubmitButton>
        </div>
        <FieldErr s={s} k="amount" />
        <input name="note" className="inp" placeholder={L("הערה (למשל: הלקוח אישר הגדלה)", "Note (e.g. client approved an increase)")} disabled={disabled} />
      </>)}
    </ActionForm>
  );
}

export function LinkSupplierButton({ clientId, suppliers, month, first }: { clientId: string; suppliers: Opt[]; month: string; first?: boolean }) {
  const { L } = useI18n();
  return (
    <ModalButton label={first ? L("קישור ספק ראשון", "Link a first supplier") : L("קישור ספק", "Link supplier")} title={L("קישור ספק ללקוח", "Link a supplier to this client")} size="sm" variant={first ? "primary" : "secondary"}>
      {(close) => (
        <ActionForm action={linkSupplier} onDone={close} className="space-y-3">
          {(s) => (<>
            <input type="hidden" name="clientId" value={clientId} />
            <label className="block"><span className="lbl">{L("ספק", "Supplier")} *</span><select name="supplierId" className="sel" required defaultValue=""><option value="" disabled>{L("בחירת ספק…", "Choose a supplier…")}</option>{suppliers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><FieldErr s={s} k="supplierId" /></label>
            <label className="block"><span className="lbl">{L("פרויקט / שירות", "Project / service")} *</span><input name="project" className="inp" placeholder={L("ניהול קמפיינים", "Campaign management")} /><FieldErr s={s} k="project" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="lbl">{L("חודש", "Month")}</span><input type="month" name="month" className="inp ltr" defaultValue={month} /><FieldErr s={s} k="month" /></label>
              <label className="block"><span className="lbl">{L("עלות חודשית", "Monthly cost")} *</span><input name="cost" className="inp num ltr" inputMode="decimal" placeholder="8,000" /><FieldErr s={s} k="cost" /></label>
            </div>
            <p className="hint">{L("נפתח תקציב פרויקט לספק (הוא יוכל להגיש מולו), והעלות נכנסת מיד לחישוב הרווחיות של הלקוח.", "Opens a project budget for the supplier (they can submit against it); the cost counts immediately in the client's profitability.")}</p>
            <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton>{L("קישור", "Link")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function UnlinkButton({ budgetId }: { budgetId: string }) {
  const { L } = useI18n();
  return <ActionButton action={unlinkSupplier} fields={{ budgetId }} size="sm" variant="ghost" confirm={L("לנתק את הספק מהלקוח? התקציב הפרויקטלי ייסגר.", "Unlink this supplier? The project budget will be closed.")}>{L("ניתוק", "Unlink")}</ActionButton>;
}

export function ThreadForm({ clientId }: { clientId: string }) {
  const { L } = useI18n();
  return (
    <ActionForm action={postClientMessage} reset className="space-y-2">
      {(s) => (<>
        <input type="hidden" name="clientId" value={clientId} />
        <textarea name="text" className="txt" rows={3} placeholder={L("כתבו כאן להנהלת החשבונות או למנהל הלקוח…", "Write to accounting or the client owner…")} />
        <FieldErr s={s} k="text" />
        <div className="flex justify-end"><SubmitButton>{L("שליחה", "Send")}</SubmitButton></div>
      </>)}
    </ActionForm>
  );
}

export function ReminderButton({ clientId, kinds, me, r, first }: { clientId: string; kinds: [string, string][]; me: string; r?: { id: string; label: string; when: string; amount: number | null; kind: string; ownerName: string | null }; first?: boolean }) {
  const { L } = useI18n();
  return (
    <ModalButton label={r ? L("עריכה", "Edit") : first ? L("תזכורת ראשונה", "First reminder") : L("תזכורת חדשה", "New reminder")} title={r ? L("עריכת תזכורת", "Edit reminder") : L("תזכורת חדשה", "New reminder")} size="sm" variant={r ? "ghost" : first ? "primary" : "secondary"}>
      {(close) => (
        <ActionForm action={saveReminder} onDone={close} className="space-y-3">
          {(s) => (<>
            <input type="hidden" name="clientId" value={clientId} />
            {r && <input type="hidden" name="reminderId" value={r.id} />}
            <label className="block"><span className="lbl">{L("תיאור", "Description")} *</span><input name="label" className="inp" defaultValue={r?.label} /><FieldErr s={s} k="label" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="lbl">{L("תאריך", "Date")} *</span><input type="date" name="when" className="inp ltr" defaultValue={r?.when} /><FieldErr s={s} k="when" /></label>
              <label className="block"><span className="lbl">{L("סוג", "Kind")}</span><select name="kind" className="sel" defaultValue={r?.kind ?? "future_charge"}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="block"><span className="lbl">{L("סכום", "Amount")}</span><input name="amount" className="inp num ltr" defaultValue={r?.amount ?? ""} /><FieldErr s={s} k="amount" /></label>
              <label className="block"><span className="lbl">{L("אחראי", "Owner")}</span><input name="ownerName" className="inp" defaultValue={r?.ownerName ?? me} /></label>
            </div>
            <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function ReminderOps({ id, done }: { id: string; done: boolean }) {
  const { L } = useI18n();
  return (
    <div className="flex gap-1">
      <ActionButton action={reminderOp} fields={{ reminderId: id, op: "toggle" }} size="sm" variant={done ? "ghost" : "ok"}>{done ? L("פתיחה מחדש", "Reopen") : L("בוצע", "Done")}</ActionButton>
      <ActionButton action={reminderOp} fields={{ reminderId: id, op: "delete" }} size="sm" variant="ghost" confirm={L("למחוק את התזכורת?", "Delete this reminder?")}>{L("מחיקה", "Delete")}</ActionButton>
    </div>
  );
}
