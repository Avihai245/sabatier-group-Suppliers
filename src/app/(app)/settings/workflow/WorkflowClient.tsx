"use client";
import { useState, useTransition } from "react";
import clsx from "clsx";
import { ActionForm, SubmitButton, Modal, ActionButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { money } from "@/lib/format";
import { REQUEST_STATUS } from "@/lib/status";
import { FIELDS, OPS, APPROVER_ROLES, STEPS, POSITIONS, ACTION_TYPES, DOC_OPTIONS, NOTIFY_ROLES, condText, actText, type Cond, type Act } from "./fields";
import { simulateRuleAction, saveRuleAction, toggleRuleAction, deleteRuleAction, testChainAction } from "./actions";

import { lbl, type Opt } from "./fields";

export type RuleRow = { id: string; code: string; name: string; nameEn: string | null; priority: number; active: boolean; version: number; conditions: Cond[]; actions: Act[]; updatedAt: string; simulated: boolean };
type Sim = { hash: string; considered: number; matched: number; totalAll: number; totalHit: number; examples: { id: string; number: string; supplier: string; total: number; currency: string; status: string; submittedAt: string | null }[] };

export function RulesTable({ rules, editable }: { rules: RuleRow[]; editable: boolean }) {
  const { L, locale } = useI18n();
  const [edit, setEdit] = useState<RuleRow | "new" | null>(null);
  return (
    <>
      <div className="flex items-center gap-2 px-5 py-3">
        <div className="flex-1 text-[12.5px] text-ink-3">{L("החוקים רצים לפי הסדר שבטבלה, כשדרישת תשלום מוגשת. כל דרישה שומרת את השרשרת שחושבה ברגע ההגשה.", "Rules run in the order shown when a payment request is submitted. Each request keeps the chain computed at submission.")}</div>
        {editable && <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit("new")}>+ {L("חוק חדש", "New rule")}</button>}
      </div>
      <div className="scroll-x">
        <table className="tbl">
          <thead><tr><th>{L("חוק", "Rule")}</th><th>{L("אם", "If")}</th><th>{L("אז", "Then")}</th><th>{L("פעיל", "Active")}</th><th /></tr></thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <td><div className="font-medium">{locale === "en" ? r.nameEn || r.name : r.name}</div><div className="text-[12px] text-ink-3">{L(`גרסה ${r.version}`, `Version ${r.version}`)}</div></td>
                <td className="text-[12.5px]">{r.conditions.map((c, i) => <div key={i}>{i > 0 && <span className="text-ink-3">{L("וגם ", "and ")}</span>}{condText(c, locale)}</div>)}</td>
                <td className="text-[12.5px]">{r.actions.map((a, i) => <div key={i}>{actText(a, locale)}</div>)}</td>
                <td>
                  {editable ? (
                    <ActionForm action={toggleRuleAction} className="inline-flex">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="on" value={r.active ? "off" : "on"} />
                      <button type="submit" role="switch" aria-checked={r.active} aria-label={L("פעיל", "Active")} className={clsx("relative inline-block h-[22px] w-[38px] rounded-full border border-line", r.active ? "bg-accent" : "bg-fill-2")}>
                        <span className={clsx("absolute top-[2px] h-4 w-4 rounded-full bg-surface shadow transition-all", r.active ? "start-[18px]" : "start-[2px]")} />
                      </button>
                    </ActionForm>
                  ) : <span className={clsx("pill", r.active ? "pill-ok" : "pill-neutral")}>{r.active ? L("פעיל", "Active") : L("כבוי", "Off")}</span>}
                  {!r.active && !r.simulated && <div className="mt-1 text-[11px] text-warn-ink">{L("נדרשת בדיקה לפני הפעלה", "Needs a check before activation")}</div>}
                </td>
                <td className="text-end">
                  <div className="flex justify-end gap-1.5">
                    <button type="button" className="btn btn-sm" onClick={() => setEdit(r)}>{editable ? L("עריכה", "Edit") : L("צפייה", "View")}</button>
                    {editable && <ActionButton action={deleteRuleAction} fields={{ id: r.id }} size="sm" variant="ghost" confirm={L(`למחוק את החוק ״${r.name}״? דרישות קיימות לא ישתנו.`, `Delete the rule “${r.nameEn || r.name}”? Existing requests are not affected.`)}>{L("מחיקה", "Delete")}</ActionButton>}
                  </div>
                </td>
              </tr>
            ))}
            {!rules.length && <tr><td colSpan={5} className="py-8 text-center text-ink-3">{L("אין חוקים — השרשרת הבסיסית: מנהל מחלקה ← כספים", "No rules — base chain: department manager → finance")}</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <RuleEditor rule={edit === "new" ? null : edit} editable={editable} onClose={() => setEdit(null)} />}
    </>
  );
}

const blankCond = (): Cond => ({ field: "total_amount", op: "gt", value: 50000 });

function RuleEditor({ rule, editable, onClose }: { rule: RuleRow | null; editable: boolean; onClose: () => void }) {
  const { L, locale } = useI18n();
  const [name, setName] = useState(rule?.name ?? "");
  const [nameEn, setNameEn] = useState(rule?.nameEn ?? "");
  const [priority, setPriority] = useState(String(rule?.priority ?? 50));
  const [active, setActive] = useState(rule?.active ?? false);
  const [conds, setConds] = useState<Cond[]>(rule?.conditions.length ? rule.conditions : [blankCond()]);
  const [acts, setActs] = useState<Act[]>(rule?.actions.length ? rule.actions : [{ type: "add_approver", role: "cfo", position: "after_finance" }]);
  const [sim, setSim] = useState<Sim | null>(null);
  const [simErr, setSimErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const condKey = JSON.stringify(conds);
  const [simKey, setSimKey] = useState<string | null>(null);
  const simFresh = sim && simKey === condKey;
  const needsSim = active && (!rule || !rule.active || JSON.stringify(rule.conditions) !== condKey) && !simFresh;

  const setC = (i: number, c: Partial<Cond>) => setConds((xs) => xs.map((x, k) => (k === i ? { ...x, ...c } : x)));
  const setA = (i: number, a: Partial<Act>) => setActs((xs) => xs.map((x, k) => (k === i ? { ...x, ...a } : x)));
  const runSim = () => start(async () => {
    const fd = new FormData();
    fd.set("conditions", condKey);
    if (rule) fd.set("ruleId", rule.id);
    const r = await simulateRuleAction({ ok: true }, fd);
    if (r.ok && r.data) { setSim(r.data as Sim); setSimKey(condKey); setSimErr(null); } else setSimErr(r.error ?? "error");
  });
  const pctHit = sim && sim.considered ? Math.round((sim.matched / sim.considered) * 100) : 0;
  const blocks = acts.some((a) => a.type === "block");

  return (
    <Modal open onClose={onClose} wide="xl" title={rule ? `${L("עריכת חוק", "Edit rule")} · ${locale === "en" ? rule.nameEn || rule.name : rule.name} · ${L(`גרסה ${rule.version}`, `version ${rule.version}`)}` : L("חוק אוטומציה חדש", "New automation rule")}>
      <ActionForm action={saveRuleAction} onDone={onClose} className="space-y-5">
        {(s) => (
          <>
            {rule && <input type="hidden" name="id" value={rule.id} />}
            <input type="hidden" name="conditions" value={condKey} />
            <input type="hidden" name="actions" value={JSON.stringify(acts)} />
            <input type="hidden" name="simulated" value={simFresh ? sim!.hash : ""} />
            <input type="hidden" name="active" value={active ? "on" : "off"} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="lbl">{L("שם החוק (עברית)", "Rule name (Hebrew)")}</span><input name="name" dir="rtl" value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} className="inp" />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
              <label className="block"><span className="lbl">{L("שם באנגלית", "Name (English)")}</span><input name="nameEn" dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} disabled={!editable} className="inp" /></label>
            </div>

            <div>
              <div className="mb-3 rounded-lg bg-fill/60 px-3 py-2 text-[13.5px]"><span className="font-medium">{L("מתי:", "When:")}</span> {L("כשדרישת תשלום מוגשת", "When a payment request is submitted")}</div>
              <div className="lbl">{L("אם (כל התנאים מתקיימים)", "If (all conditions hold)")}</div>
              <div className="space-y-2">
                {conds.map((c, i) => {
                  const f = FIELDS.find((x) => x.key === c.field) ?? FIELDS[0];
                  const multi = f.type === "enum" && (c.op === "in" || c.op === "not_in");
                  const arr = Array.isArray(c.value) ? (c.value as string[]) : [];
                  return (
                    <div key={i} className="flex flex-wrap items-start gap-2 rounded-lg border border-line p-2">
                      <select className="sel inp-sm" value={c.field} disabled={!editable} aria-label={L("שדה", "Field")}
                        onChange={(e) => { const nf = FIELDS.find((x) => x.key === e.target.value)!; setC(i, { field: nf.key, op: OPS[nf.type][0].value, value: nf.type === "number" ? 0 : nf.type === "bool" ? true : nf.options?.[0]?.value ?? "" }); }}>
                        {FIELDS.map((x) => <option key={x.key} value={x.key}>{locale === "en" ? x.en : x.he}</option>)}
                      </select>
                      <select className="sel inp-sm" value={c.op} disabled={!editable} aria-label={L("תנאי", "Operator")}
                        onChange={(e) => { const op = e.target.value; const m = op === "in" || op === "not_in"; setC(i, { op, value: f.type === "enum" ? (m ? (Array.isArray(c.value) ? c.value : c.value ? [String(c.value)] : []) : Array.isArray(c.value) ? (c.value[0] ?? f.options?.[0]?.value) : c.value) : c.value }); }}>
                        {OPS[f.type].map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}
                      </select>
                      {f.type === "number" && <input className="inp inp-sm ltr w-36" inputMode="decimal" value={String(c.value ?? "")} disabled={!editable} aria-label={L("ערך", "Value")} onChange={(e) => setC(i, { value: e.target.value === "" ? "" : Number(e.target.value.replace(/[^\d.-]/g, "")) })} />}
                      {f.type === "bool" && <select className="sel inp-sm" value={String(c.value)} disabled={!editable} onChange={(e) => setC(i, { value: e.target.value === "true" })} aria-label={L("ערך", "Value")}><option value="true">{L("כן", "Yes")}</option><option value="false">{L("לא", "No")}</option></select>}
                      {f.type === "enum" && !multi && <select className="sel inp-sm" value={String(c.value ?? "")} disabled={!editable} onChange={(e) => setC(i, { value: e.target.value })} aria-label={L("ערך", "Value")}>{f.options!.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select>}
                      {multi && (
                        <div className="flex max-w-[520px] flex-wrap gap-1.5">
                          {f.options!.map((o) => (
                            <label key={o.value} className="chip" aria-pressed={arr.includes(o.value)}>
                              <input type="checkbox" className="sr-only" disabled={!editable} checked={arr.includes(o.value)} onChange={(e) => setC(i, { value: e.target.checked ? [...arr, o.value] : arr.filter((x) => x !== o.value) })} />{lbl(o, locale)}
                            </label>
                          ))}
                        </div>
                      )}
                      <div className="flex-1" />
                      {editable && conds.length > 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConds((xs) => xs.filter((_, k) => k !== i))}>{L("הסרה", "Remove")}</button>}
                    </div>
                  );
                })}
              </div>
              {s.fieldErrors?.conditions && <div className="err">{s.fieldErrors.conditions}</div>}
              {editable && <button type="button" className="btn btn-sm mt-2" onClick={() => setConds((x) => [...x, blankCond()])}>+ {L("תנאי", "Condition")}</button>}
            </div>

            <div>
              <div className="lbl">{L("אז", "Then")}</div>
              <div className="space-y-2">
                {acts.map((a, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
                    <select className="sel inp-sm" value={a.type} disabled={!editable} aria-label={L("פעולה", "Action")}
                      onChange={(e) => { const t = e.target.value; setActs((xs) => xs.map((x, k) => (k === i ? (t === "add_approver" ? { type: t, role: "cfo", position: "after_finance" } : t === "skip_step" ? { type: t, step: "manager" } : t === "notify" ? { type: t, channel: "email", role: "finmgr" } : t === "require_doc" ? { type: t, doc: "w8" } : { type: t, message: "" }) : x))); }}>
                      {ACTION_TYPES.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}
                    </select>
                    {a.type === "add_approver" && <>
                      <select className="sel inp-sm" value={a.role} disabled={!editable} onChange={(e) => setA(i, { role: e.target.value })} aria-label={L("מאשר", "Approver")}>{APPROVER_ROLES.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select>
                      <select className="sel inp-sm" value={a.position} disabled={!editable} onChange={(e) => setA(i, { position: e.target.value })} aria-label={L("מיקום", "Position")}>{POSITIONS.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select>
                    </>}
                    {a.type === "skip_step" && <select className="sel inp-sm" value={a.step} disabled={!editable} onChange={(e) => setA(i, { step: e.target.value })} aria-label={L("שלב", "Step")}>{STEPS.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select>}
                    {a.type === "notify" && <>
                      <select className="sel inp-sm" value={a.channel} disabled={!editable} onChange={(e) => setA(i, { channel: e.target.value })} aria-label={L("ערוץ", "Channel")}><option value="email">{L("אימייל", "Email")}</option><option value="app">{L("באפליקציה", "In-app")}</option></select>
                      <select className="sel inp-sm" value={a.role ?? ""} disabled={!editable} onChange={(e) => setA(i, { role: e.target.value })} aria-label={L("למי", "Recipient")}>{NOTIFY_ROLES.map((r) => <option key={r.value} value={r.value}>{lbl(r, locale)}</option>)}</select>
                    </>}
                    {a.type === "block" && <input className="inp inp-sm min-w-[260px] flex-1" value={a.message ?? ""} disabled={!editable} placeholder={L("הסיבה שתוצג ליד הכפתור", "Reason shown next to the button")} onChange={(e) => setA(i, { message: e.target.value })} />}
                    {a.type === "require_doc" && <select className="sel inp-sm" value={a.doc} disabled={!editable} onChange={(e) => setA(i, { doc: e.target.value })} aria-label={L("מסמך", "Document")}>{DOC_OPTIONS.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select>}
                    <div className="flex-1" />
                    {editable && acts.length > 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActs((xs) => xs.filter((_, k) => k !== i))}>{L("הסרה", "Remove")}</button>}
                  </div>
                ))}
              </div>
              {s.fieldErrors?.actions && <div className="err">{s.fieldErrors.actions}</div>}
              {editable && <button type="button" className="btn btn-sm mt-2" onClick={() => setActs((x) => [...x, { type: "notify", channel: "email", role: "finmgr" }])}>+ {L("פעולה", "Action")}</button>}
            </div>

            <details className="rounded-lg border border-line px-3 py-2" open={!!s.fieldErrors?.priority}>
              <summary className="cursor-pointer text-[13.5px] font-medium">{L("מתקדם", "Advanced")}</summary>
              <label className="mt-2 block max-w-[260px]"><span className="lbl">{L("סדר הפעלה (עדיפות)", "Run order (priority)")}</span><input name="priority" inputMode="numeric" value={priority} onChange={(e) => setPriority(e.target.value)} disabled={!editable} className="inp ltr" />
                {s.fieldErrors?.priority ? <div className="err">{s.fieldErrors.priority}</div> : <div className="hint">{L("מספר נמוך רץ קודם. רוב החוקים לא צריכים שינוי כאן.", "Lower numbers run first. Most rules never need a change here.")}</div>}
              </label>
            </details>

            <div className="rounded-lg border border-line bg-fill/40 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1">
                  <div className="font-medium">{L("בדיקה על 90 הימים האחרונים", "Check against the last 90 days")}</div>
                  <div className="text-[12.5px] text-ink-3">{L("כמה דרישות היו נתפסות בחוק — חובה לפני הפעלת חוק חדש או שינוי תנאים", "How many requests the rule would have caught — required before activating a new rule or changed conditions")}</div>
                </div>
                <button type="button" className="btn btn-sm" onClick={runSim} disabled={pending}>{pending && <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}{L("הרצת בדיקה", "Run check")}</button>
              </div>
              {simErr && <div className="err mt-2">{simErr}</div>}
              {sim && (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13.5px]">
                    <div><span className="num text-[20px] font-semibold">{sim.matched}</span> <span className="text-ink-3">/ {sim.considered} {L("דרישות", "requests")} ({pctHit}%)</span></div>
                    <div><span className="num text-[20px] font-semibold">{money(sim.totalHit)}</span> <span className="text-ink-3">{L("מתוך", "of")} {money(sim.totalAll)}</span></div>
                    {!simFresh && <span className="pill pill-warn">{L("התנאים השתנו מאז הבדיקה", "Conditions changed since the check")}</span>}
                  </div>
                  {blocks && pctHit >= 50 && <div className="notice notice-bad">{L(`החוק חוסם ויתפוס ${pctHit}% מהדרישות — בדקו את התנאים לפני הפעלה.`, `This blocking rule would catch ${pctHit}% of requests — review the conditions before activating.`)}</div>}
                  {sim.examples.length > 0 && (
                    <table className="tbl text-[12.5px]"><tbody>
                      {sim.examples.map((x) => <tr key={x.id}><td><a href={`/payments/${x.id}`} className="ltr hover:text-accent" target="_blank" rel="noreferrer">{x.number}</a></td><td>{x.supplier}</td><td className="num">{money(x.total, x.currency)}</td><td className="text-ink-3">{REQUEST_STATUS[x.status] ? (locale === "en" ? REQUEST_STATUS[x.status].en : REQUEST_STATUS[x.status].he) : x.status}</td><td className="text-ink-3">{x.submittedAt?.slice(0, 10)}</td></tr>)}
                    </tbody></table>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
              <label className="me-auto flex items-center gap-2 text-[13.5px]">
                <input type="checkbox" className="chk" checked={active} disabled={!editable} onChange={(e) => setActive(e.target.checked)} />{L("חוק פעיל", "Rule is active")}
              </label>
              {(needsSim || s.fieldErrors?.simulate) && <span className="text-[12.5px] text-warn-ink">{L("הפעלה דורשת בדיקה עדכנית", "Activation requires an up-to-date check")}</span>}
              <button type="button" className="btn btn-ghost" onClick={onClose}>{L("סגירה", "Close")}</button>
              {editable && <SubmitButton disabled={needsSim}>{rule ? L(`שמירה כגרסה ${rule.version + 1}`, `Save as version ${rule.version + 1}`) : L("שמירת חוק", "Save rule")}</SubmitButton>}
            </div>
          </>
        )}
      </ActionForm>
    </Modal>
  );
}

type ChainData = { steps: { kind: string; role: string; approver: string | null; reason: string; delegateFor: string | null }[]; matched: { code: string; name: string; nameEn: string | null }[]; blocks: string[]; notices: { rule: string; ruleEn: string | null; role: string | null; channel: string }[]; docs: string[] };

export function ChainTester({ categories, departments, kinds }: { categories: Opt[]; departments: Opt[]; kinds: Record<string, [string, string]> }) {
  const { L, locale } = useI18n();
  return (
    <ActionForm action={testChainAction} successToast={false} className="space-y-4">
      {(s) => {
        const d = s.ok ? (s.data as ChainData | undefined) : undefined;
        return (
          <>
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <label className="block"><span className="lbl">{L("סכום כולל", "Total amount")}</span><input name="amount" inputMode="decimal" defaultValue="62000" className="inp ltr" />{s.fieldErrors?.amount && <div className="err">{s.fieldErrors.amount}</div>}</label>
              <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span><select name="currency" className="sel inp"><option value="ILS">{L("₪ שקל", "₪ ILS")}</option><option value="USD">{L("$ דולר", "$ USD")}</option></select></label>
              <label className="block"><span className="lbl">{L("קטגוריה", "Category")}</span><select name="category" className="sel inp" defaultValue="marketing">{categories.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select></label>
              <label className="block"><span className="lbl">{L("מחלקה", "Department")}</span><select name="department" className="sel inp" defaultValue="marketing">{departments.map((o) => <option key={o.value} value={o.value}>{lbl(o, locale)}</option>)}</select></label>
              <label className="block"><span className="lbl">{L("סוג ישות", "Entity type")}</span><select name="entityType" className="sel inp"><option value="company">{L("חברה", "Company")}</option><option value="licensed">{L("עוסק מורשה", "Licensed")}</option><option value="exempt">{L("עוסק פטור", "Exempt")}</option><option value="foreign">{L("חו״ל", "Foreign")}</option></select></label>
              <label className="block"><span className="lbl">{L("ותק ספק (ימים)", "Supplier age (days)")}</span><input name="ageDays" inputMode="numeric" defaultValue="400" className="inp ltr" /></label>
            </div>
            <div className="flex justify-end"><SubmitButton size="sm">{L("חישוב שרשרת", "Compute chain")}</SubmitButton></div>
            {d && (
              <div className="space-y-3">
                <ol className="flex flex-wrap items-center gap-2">
                  <li className="rounded-lg border border-line px-3 py-2 text-[12.5px] text-ink-3">{L("הגשה", "Submitted")}</li>
                  {d.steps.map((st, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span className="text-ink-3">{locale === "en" ? "→" : "←"}</span>
                      <div className="rounded-lg border border-line bg-raised px-3 py-2">
                        <div className="text-[13px] font-medium">{locale === "en" ? kinds[st.kind]?.[1] ?? st.kind : kinds[st.kind]?.[0] ?? st.kind}</div>
                        <div className="text-[12px] text-ink-2">{st.approver ?? L("לא נמצא מאשר", "No approver found")}</div>
                        {st.delegateFor && <div className="text-[11.5px] text-warn-ink">{L(`ממלא מקום של ${st.delegateFor} (בחופשה)`, `Delegate for ${st.delegateFor} (away)`)}</div>}
                        <div className="text-[11px] text-ink-3">{st.reason === "base" ? L("שלב קבוע", "base step") : st.reason === "approval_limit" ? L("מעל תקרת המנהל", "above the manager's limit") : `${L("לפי החוק", "by rule")} ${st.reason}`}</div>
                      </div>
                    </li>
                  ))}
                  {!d.steps.length && <li className="text-[13px] text-ink-2">{L("ללא שלבי אישור — מאושר אוטומטית", "No approval steps — auto-approved")}</li>}
                </ol>
                {d.blocks.length > 0 && <div className="notice notice-bad">{L("נחסם:", "Blocked:")} {d.blocks.join(" · ")}</div>}
                <div className="text-[12.5px] text-ink-3">{L("חוקים שהתאימו:", "Matched rules:")} {d.matched.length ? d.matched.map((m) => (locale === "en" ? m.nameEn || m.name : m.name)).join(" · ") : "—"}{d.notices.length > 0 && <> · {L("התראות:", "Notifications:")} {d.notices.map((n) => actText({ type: "notify", channel: n.channel, role: n.role ?? undefined }, locale)).join(" · ")}</>}{d.docs.length > 0 && <> · {L("מסמכים נדרשים:", "Required docs:")} {d.docs.map((x) => lbl(DOC_OPTIONS.find((o) => o.value === x), locale) || x).join(", ")}</>}</div>
              </div>
            )}
          </>
        );
      }}
    </ActionForm>
  );
}
