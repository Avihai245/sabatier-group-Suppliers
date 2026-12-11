"use client";
import { useState } from "react";
import Link from "next/link";
import { ActionForm, ModalButton, SubmitButton, ActionButton, FileDrop, useSelection } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { FieldErr } from "../clients/ui";
import { openMonth, closeMonth, bulkFill, editRow, resetToAuto, importMediaFile, setAuthorized } from "./actions";

const fmt = (n: number) => (n < 0 ? "-" : "") + "₪" + Math.round(Math.abs(n)).toLocaleString("en-US");

export type MRow = {
  id: string; clientId: string; name: string; number: string; owner: string; defined: number; approved: number; approvedSource: string;
  spent: number; spentSource: string; feePct: number; note?: string;
};

export function statusOf(r: MRow) {
  if (r.spentSource === "pending") return "pending";
  if (r.spent > r.approved) return "over";
  if (r.approved > 0 && r.spent / r.approved < 0.9) return "partial";
  return "ok";
}

export function OpenMonthButton({ month, label, variant = "primary" }: { month: string; label?: string; variant?: "primary" | "secondary" }) {
  const { L } = useI18n();
  return <ActionButton action={openMonth} fields={{ month }} variant={variant}>{label ?? L("פתיחת החודש", "Open month")}</ActionButton>;
}

export function CloseMonthButton({ month, pending }: { month: string; pending: number }) {
  const { L } = useI18n();
  return (
    <ActionButton action={closeMonth} fields={{ month, force: pending ? "1" : "0" }} variant="primary"
      confirm={pending ? L(`${pending} שורות עדיין ממתינות להזנה. לסגור בכל זאת? אחרי הסגירה החודש נעול לשינויים.`, `${pending} rows are still pending. Close anyway? After closing the month is locked.`) : L("לאשר ולסגור את החודש? אחרי הסגירה הנתונים נעולים.", "Approve and close the month? Data will be locked.")}>
      {L("אישור וסגירת חודש", "Approve & close month")}
    </ActionButton>
  );
}

export function ImportFileButton({ month }: { month: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("קליטת קובץ פלטפורמות", "Import platform file")} title={L("קליטת קובץ פלטפורמות", "Import platform file")}>
      {(close) => (
        <ActionForm action={importMediaFile} onDone={close} className="space-y-3">
          {(s) => (<>
            <input type="hidden" name="month" value={month} />
            <FileDrop name="file" accept=".csv,text/csv" label={L("גררו קובץ CSV או לחצו לבחירה", "Drop a CSV or click to choose")} hint="platform,account,campaign,spend · client,spent" />
            <FieldErr s={s} k="file" />
            <pre className="ltr overflow-x-auto rounded-lg bg-fill p-3 text-[12px]">{`# campaign export (assigned by prefix rules)\nplatform,account,campaign,spend\nmeta,PharmaTech IL · Main,PHARMA_Launch_HCP,121300\n\n# or spend per client\nclient,spent\nCL-1042,112400`}</pre>
            <div className="flex justify-end border-t border-line pt-3"><SubmitButton>{L("קליטה", "Import")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

function RowEdit({ r, field, locked }: { r: MRow; field: "spent" | "approved"; locked: boolean }) {
  const { L } = useI18n();
  if (locked) return null;
  return (
    <ModalButton label="✎" title={`${r.name} · ${field === "spent" ? L("ניצול בפועל", "Actual spend") : L("תקציב מאושר לחודש", "Approved for month")}`} size="sm" variant="ghost" className="btn-icon">
      {(close) => (
        <ActionForm action={editRow} onDone={close} className="space-y-3">
          {(s) => (<>
            <input type="hidden" name="id" value={r.id} />
            <input type="hidden" name="field" value={field} />
            <label className="block"><span className="lbl">{field === "spent" ? L("נוצל בפועל", "Actually spent") : L("מאושר לחודש", "Approved for month")}</span><input name="value" className="inp num ltr" defaultValue={field === "spent" ? r.spent : r.approved} autoFocus /><FieldErr s={s} k="value" /></label>
            <label className="block"><span className="lbl">{L("הערה", "Note")}</span><input name="note" className="inp" /></label>
            {field === "spent" && r.spentSource === "auto" && <p className="hint">{L("השורה מסונכרנת מהפלטפורמות. הזנה ידנית תנעל את הערך מול סנכרונים הבאים.", "This row is synced from the platforms. A manual value will override future syncs.")}</p>}
            {field === "approved" && <p className="hint">{L("משנה רק את החודש הזה. התקציב בתיק הלקוח לא משתנה.", "Changes this month only. The client file budget is unchanged.")}</p>}
            <div className="flex justify-end border-t border-line pt-3"><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function BudgetTable({ rows, month, closed }: { rows: MRow[]; month: string; closed: boolean }) {
  const { L } = useI18n();
  const sel = useSelection(rows.map((r) => r.id));
  const [mode, setMode] = useState<"pct" | "fixed">("pct");
  const srcLabel: Record<string, string> = { auto: L("מסונכרן", "Synced"), manual: L("ידני", "Manual"), pending: L("ממתין להזנה", "Pending input") };
  const stLabel: Record<string, [string, string, string]> = {
    over: [L("חריגה", "Over budget"), "pill-bad", "dot-cross"], partial: [L("ניצול חלקי", "Partial"), "pill-warn", "dot-hollow"],
    ok: [L("תקין", "On budget"), "pill-ok", "dot-solid"], pending: [L("ממתין", "Pending"), "pill-neutral", "dot-hollow"],
  };
  return (
    <div className="card">
      {!closed && (
        <ActionForm action={bulkFill} className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          {(s) => (<>
            <input type="hidden" name="month" value={month} />
            <input type="hidden" name="ids" value={sel.sel.join(",")} />
            <input type="hidden" name="mode" value={mode} />
            <span className="text-[13px] font-medium">{L("מילוי מרובה", "Bulk fill")}</span>
            <div className="seg" role="group">
              <button type="button" aria-pressed={mode === "pct"} onClick={() => setMode("pct")}>{L("אחוז מהתקציב", "% of budget")}</button>
              <button type="button" aria-pressed={mode === "fixed"} onClick={() => setMode("fixed")}>{L("סכום אחיד", "Fixed amount")}</button>
            </div>
            <input name="value" className="inp num ltr" style={{ width: 120 }} defaultValue="100" />
            <SubmitButton variant="secondary" size="sm">{L("מילוי", "Fill")}</SubmitButton>
            <span className="text-[12.5px] text-ink-3">{sel.sel.length ? `${sel.sel.length} ${L("נבחרו", "selected")}` : L("בלי בחירה — המילוי חל על כל השורות שממתינות להזנה", "No selection — fills every row pending input")}</span>
            <FieldErr s={s} k="value" />
          </>)}
        </ActionForm>
      )}
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              {!closed && <th className="w-8"><input type="checkbox" className="chk" checked={sel.all} onChange={sel.toggleAll} aria-label={L("בחירת הכל", "Select all")} /></th>}
              <th>{L("לקוח", "Client")}</th><th className="text-end">{L("תקציב בתיק", "Budget in file")}</th><th className="text-end">{L("מאושר לחודש", "Approved")}</th>
              <th className="text-end">{L("נוצל בפועל", "Spent")}</th><th className="text-end">{L("ניצול", "Use")}</th><th className="text-end">{L("יתרה", "Remainder")}</th>
              <th className="text-end">{L("עמלת ניהול", "Mgmt fee")}</th><th>{L("מצב", "Status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const st = statusOf(r);
              const use = r.approved > 0 ? (r.spent / r.approved) * 100 : 0;
              return (
                <tr key={r.id} className={sel.sel.includes(r.id) ? "sel-row" : undefined}>
                  {!closed && <td><input type="checkbox" className="chk" checked={sel.sel.includes(r.id)} onChange={() => sel.toggle(r.id)} aria-label={r.name} /></td>}
                  <td><Link href={`/clients/${r.clientId}`} className="font-medium hover:text-accent">{r.name}</Link><div className="text-[12px] text-ink-3"><span className="ltr">{r.number}</span> · {r.owner}</div></td>
                  <td className="text-end"><span className="num text-ink-2">{fmt(r.defined)}</span></td>
                  <td className="text-end">
                    <span className="inline-flex items-center gap-1"><span className="num">{fmt(r.approved)}</span><RowEdit r={r} field="approved" locked={closed} /></span>
                    {r.approvedSource === "pm" && <div className="text-[11.5px] text-ink-3">{L("עודכן ע״י מנהלת מוצר", "Updated by PM")}</div>}
                  </td>
                  <td className="text-end">
                    <span className="inline-flex items-center gap-1"><span className="num">{fmt(r.spent)}</span><RowEdit r={r} field="spent" locked={closed} /></span>
                    <div className="text-[11.5px] text-ink-3">{srcLabel[r.spentSource] ?? r.spentSource}{!closed && r.spentSource === "manual" && <> · <ActionButton action={resetToAuto} fields={{ id: r.id }} size="sm" variant="ghost" className="h-auto px-1 py-0 text-[11.5px]">{L("חזרה לסנכרון", "Back to sync")}</ActionButton></>}</div>
                  </td>
                  <td className={`text-end ${st === "over" ? "text-bad-ink" : st === "partial" ? "text-warn-ink" : ""}`}><span className="num">{r.spentSource === "pending" ? "—" : `${use.toFixed(0)}%`}</span></td>
                  <td className="text-end"><span className="num">{r.spentSource === "pending" ? "—" : fmt(Math.max(0, r.approved - r.spent))}</span></td>
                  <td className="text-end"><span className="num">{fmt((r.spent * r.feePct) / 100)}</span><div className="text-[11.5px] text-ink-3">{r.feePct}%</div></td>
                  <td><span className={`pill ${stLabel[st][1]}`}><i className={`dot ${stLabel[st][2]}`} />{stLabel[st][0]}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AccessSlot({ slot, current, users }: { slot: number; current: string; users: { id: string; name: string }[] }) {
  const { L } = useI18n();
  return (
    <ActionForm action={setAuthorized} className="flex items-center gap-2">
      <input type="hidden" name="slot" value={slot} />
      <select name="userId" className="sel inp-sm" defaultValue={current}>
        <option value="">{L("מקום פנוי", "Empty slot")}</option>
        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
      <SubmitButton size="sm" variant="secondary">{L("החלפת מורשה", "Replace")}</SubmitButton>
    </ActionForm>
  );
}
