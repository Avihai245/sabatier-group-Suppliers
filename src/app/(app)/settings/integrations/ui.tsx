"use client";
import { useState } from "react";
import { ActionForm, ModalButton, SubmitButton, ActionButton, useToast } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { FieldErr } from "../../clients/ui";
import { Switch } from "../_shared/client";
import { createApiKey, revokeApiKey, saveMapping, saveWebhook, deleteWebhook, testWebhook, retryNow, sendTestRequest } from "./actions";

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { L } = useI18n();
  const toast = useToast();
  return (
    <button type="button" className="btn btn-sm btn-ghost" onClick={async () => {
      try { await navigator.clipboard.writeText(text); toast({ tone: "ok", title: L("הועתק", "Copied") }); }
      catch { toast({ tone: "bad", title: L("ההעתקה נכשלה — סמנו והעתיקו ידנית", "Copy failed — select and copy manually") }); }
    }}>{label ?? L("העתקה", "Copy")}</button>
  );
}

export function CodeBlock({ code }: { code: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-fill">
      <div className="flex justify-end border-b border-line px-1.5 py-1"><CopyButton text={code} /></div>
      <pre className="ltr overflow-x-auto p-3 text-[12.5px] leading-relaxed">{code}</pre>
    </div>
  );
}

export function NewKeyButton() {
  const { L } = useI18n();
  return (
    <ModalButton label={L("מפתח גישה חדש", "New API key")} title={L("מפתח גישה חדש", "New API key")} variant="primary" size="sm">
      {(close) => (
        <ActionForm action={createApiKey} className="space-y-3">
          {(s) => {
            const key = (s.data as { key?: string } | undefined)?.key;
            return key ? (
              <div className="space-y-3">
                <div className="notice notice-warn">{L("זו הפעם היחידה שהמפתח מוצג. שמרו אותו במקום מאובטח — המערכת לא שומרת עותק שלו.", "This is the only time the key is shown. Store it securely — the system keeps no copy of it.")}</div>
                <div className="flex items-center gap-2"><code className="ltr min-w-0 flex-1 break-all rounded-lg bg-fill p-3 text-[13px]" data-testid="new-api-key">{key}</code><CopyButton text={key} /></div>
                <div className="flex justify-end"><button type="button" className="btn" onClick={close}>{L("סגירה", "Close")}</button></div>
              </div>
            ) : (
              <>
                <label className="block"><span className="lbl">{L("שם המפתח", "Key name")}</span><input name="name" className="inp" placeholder="HubSpot CRM" autoFocus /><FieldErr s={s} k="name" /></label>
                <div className="flex justify-end border-t border-line pt-3"><SubmitButton>{L("יצירה", "Create")}</SubmitButton></div>
              </>
            );
          }}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function RevokeKey({ id }: { id: string }) {
  const { L } = useI18n();
  return <ActionButton action={revokeApiKey} fields={{ id }} size="sm" variant="ghost" confirm={L("לבטל את המפתח? מערכות שמשתמשות בו יקבלו 401.", "Revoke this key? Systems using it will get 401.")}>{L("ביטול", "Revoke")}</ActionButton>;
}

export function MappingForm({ map, targets, options, cardcomField, fields, disabled }: { map: { ext: string; sys: string }[]; targets: [string, string][]; options: { autoCreate: boolean; updateExisting: boolean; notify: boolean }; cardcomField: string; fields: [string, string][]; disabled?: boolean }) {
  const { L } = useI18n();
  const [rows, setRows] = useState(map);
  const [o, setO] = useState(options);
  return (
    <ActionForm action={saveMapping} className="space-y-4">
      {(s) => (<>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
              <input name="ext" className="inp ltr" value={r.ext} disabled={disabled} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, ext: e.target.value } : x)))} />
              <span className="text-ink-3">←</span>
              <select name="sys" className="sel" value={r.sys} disabled={disabled} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, sys: e.target.value } : x)))}>
                {targets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              {disabled ? <span /> : <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={L("הסרה", "Remove")}>✕</button>}
            </div>
          ))}
          {!disabled && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRows([...rows, { ext: "", sys: targets[0]?.[0] ?? "name" }])}>+ {L("הוספת מיפוי", "Add mapping")}</button>}
          <FieldErr s={s} k="map" />
        </div>
        <div className="space-y-2.5 border-t border-line pt-3">
          {([["autoCreate", L("יצירת לקוח אוטומטית", "Create clients automatically"), L("לקוח חדש ב־CRM נפתח כתיק לקוח", "A new CRM client opens a client file")], ["updateExisting", L("עדכון לקוח קיים", "Update existing clients"), L("זיהוי לפי ח.פ — שדות שהגיעו מתעדכנים", "Matched by company id — incoming fields are updated")], ["notify", L("התראה למנהלי לקוחות", "Notify client managers"), L("על כל לקוח חדש שנקלט", "On every new client received")]] as const).map(([k, l, n]) => (
            <div key={k} className="flex items-center gap-3">
              <Switch name={k} on={o[k]} onChange={(v) => setO({ ...o, [k]: v })} disabled={disabled} label={l} />
              <div><div className="text-[13.5px]">{l}</div><div className="text-[12px] text-ink-3">{n}</div></div>
            </div>
          ))}
          <label className="block pt-1"><span className="lbl">{L("שדה מזהה קארדקום (בנוסף למזהה בתיק)", "Cardcom id custom field (in addition to the file's Cardcom id)")}</span>
            <select name="cardcomField" className="sel max-w-sm" defaultValue={cardcomField} disabled={disabled}><option value="">—</option>{fields.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </div>
        {!disabled && <div className="flex justify-end"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>}
      </>)}
    </ActionForm>
  );
}

export function WebhookButton({ events, h }: { events: string[]; h?: { id: string; event: string; url: string; active: boolean } }) {
  const { L } = useI18n();
  const [active, setActive] = useState(h?.active ?? true);
  return (
    <ModalButton label={h ? L("עריכה", "Edit") : L("כתובת חדשה", "New webhook")} title={h ? L("עריכת כתובת עדכונים", "Edit webhook") : L("כתובת חדשה לעדכונים יוצאים", "New outbound webhook")} size="sm" variant={h ? "ghost" : "secondary"}>
      {(close) => (
        <ActionForm action={saveWebhook} onDone={close} className="space-y-3">
          {(s) => (<>
            {h && <input type="hidden" name="id" value={h.id} />}
            <label className="block"><span className="lbl">{L("אירוע", "Event")}</span><select name="event" className="sel ltr" defaultValue={h?.event ?? events[0]}>{events.map((e) => <option key={e} value={e}>{e === "*" ? L("כל האירועים (*)", "All events (*)") : e}</option>)}</select><FieldErr s={s} k="event" /></label>
            <label className="block"><span className="lbl">{L("כתובת", "URL")}</span><input name="url" className="inp ltr" defaultValue={h?.url} placeholder="https://example.com/hooks/payrail" /><FieldErr s={s} k="url" /></label>
            <label className="block"><span className="lbl">{L("סוד חתימה", "Signing secret")}</span><input name="secret" className="inp ltr" placeholder={h ? L("השאירו ריק כדי לא לשנות", "Leave blank to keep") : L("ריק = ייווצר אוטומטית", "Blank = generated")} /></label>
            {h && <div className="flex items-center gap-2"><Switch name="active" on={active} onChange={setActive} label={L("פעיל", "Active")} /><span className="text-[13px]">{L("פעיל", "Active")}</span></div>}
            <div className="flex justify-end border-t border-line pt-3"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function WebhookOps({ id }: { id: string }) {
  const { L } = useI18n();
  return (
    <div className="flex gap-1">
      <ActionButton action={testWebhook} fields={{ id }} size="sm">{L("שליחת בדיקה", "Send test")}</ActionButton>
      <ActionButton action={deleteWebhook} fields={{ id }} size="sm" variant="ghost" confirm={L("למחוק את כתובת העדכונים?", "Delete this webhook?")}>{L("מחיקה", "Delete")}</ActionButton>
    </div>
  );
}

export function RetryButton() {
  const { L } = useI18n();
  return <ActionButton action={retryNow} size="sm" variant="ghost">{L("ניסיון חוזר עכשיו", "Retry due now")}</ActionButton>;
}

export function TestRequestButton() {
  const { L } = useI18n();
  return <ActionButton action={sendTestRequest} size="sm">{L("שליחת בקשת בדיקה", "Send test request")}</ActionButton>;
}

export function RevealSecret({ secret }: { secret: string }) {
  const { L } = useI18n();
  const [show, setShow] = useState(false);
  return (
    <span className="inline-flex items-center gap-1">
      <code className="ltr text-[12px] text-ink-3">{show ? secret : `${secret.slice(0, 10)}••••••`}</code>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShow(!show)}>{show ? L("הסתרה", "Hide") : L("הצגה", "Show")}</button>
      {show && <CopyButton text={secret} />}
    </span>
  );
}
