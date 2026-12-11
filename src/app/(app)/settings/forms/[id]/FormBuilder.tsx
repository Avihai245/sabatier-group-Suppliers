"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { saveFormAction } from "../actions";
import { FIXED_STEPS, NO_FIELD_STEPS, FIELD_TYPES, CORE_FIELDS, TYPE_LABELS, type FField, type FStep, type FieldType } from "../shape";

type Meta = { id: string; code: string; version: number; name: string; nameEn: string; entityType: string; note: string };
type Opt = { value: string; he: string; en: string };

const isFixed = (k: string) => (FIXED_STEPS as readonly string[]).includes(k);

export function FormBuilder({ meta, initialSteps, initialDocs, docTypes, entityTypes, editable, openOnOld }: { meta: Meta; initialSteps: FStep[]; initialDocs: string[]; docTypes: Opt[]; entityTypes: Opt[]; editable: boolean; openOnOld: number }) {
  const { L, locale } = useI18n();
  const [steps, setSteps] = useState<FStep[]>(initialSteps);
  const [docs, setDocs] = useState<string[]>(initialDocs);
  const [m, setM] = useState(meta);
  const [cur, setCur] = useState(0);
  const [openField, setOpenField] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<"he" | "en">(locale);
  const dirty = useMemo(() => JSON.stringify(steps) !== JSON.stringify(initialSteps) || JSON.stringify(docs) !== JSON.stringify(initialDocs) || JSON.stringify(m) !== JSON.stringify(meta), [steps, docs, m, initialSteps, initialDocs, meta]);
  const step = steps[cur] ?? steps[0];
  const canFields = !NO_FIELD_STEPS.includes(step.key);
  const allKeys = steps.flatMap((s) => s.fields.map((f) => f.key));
  const earlierFields = (si: number, fi: number) => steps.flatMap((s, i) => (i < si ? s.fields : i === si ? s.fields.slice(0, fi) : []));

  const updStep = (i: number, p: Partial<FStep>) => setSteps((xs) => xs.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const updField = (fi: number, p: Partial<FField>) => updStep(cur, { fields: step.fields.map((f, k) => (k === fi ? { ...f, ...p } : f)) });
  const moveField = (from: number, to: number) => {
    if (to < 0 || to >= step.fields.length || from === to) return;
    const fs = [...step.fields];
    const [x] = fs.splice(from, 1);
    fs.splice(to, 0, x);
    updStep(cur, { fields: fs });
    setOpenField(null);
  };
  const addField = () => {
    let n = 1;
    while (allKeys.includes(`field${n}`)) n++;
    updStep(cur, { fields: [...step.fields, { key: `field${n}`, label: L("שדה חדש", "New field"), labelEn: "New field", type: "text", required: false }] });
    setOpenField(step.fields.length);
  };
  const addStep = () => {
    const di = steps.findIndex((s) => s.key === "documents");
    let n = 1;
    while (steps.some((s) => s.key === `custom_${n}`)) n++;
    const ns: FStep = { key: `custom_${n}`, title: L("שלב נוסף", "Extra step"), titleEn: "Extra step", fields: [] };
    setSteps((xs) => [...xs.slice(0, di), ns, ...xs.slice(di)]);
    setCur(di);
    setOpenField(null);
  };
  const moveStep = (i: number, d: -1 | 1) => {
    const j2 = i + d;
    const di = steps.findIndex((s) => s.key === "documents");
    if (isFixed(steps[i].key) || j2 < 0 || j2 >= di) return; // custom steps move freely before "documents"
    const xs = [...steps];
    [xs[i], xs[j2]] = [xs[j2], xs[i]];
    setSteps(xs);
    setCur(j2);
  };
  const removeStep = (i: number) => { setSteps((xs) => xs.filter((_, k) => k !== i)); setCur(Math.max(0, i - 1)); };
  const visible = (f: FField) => !f.showIf?.field || (answers[f.showIf.field] ?? "") === f.showIf.equals;

  return (
    <ActionForm action={saveFormAction} className="space-y-5">
      <input type="hidden" name="id" value={m.id} />
      <input type="hidden" name="steps" value={JSON.stringify(steps)} />
      <input type="hidden" name="requiredDocs" value={JSON.stringify(docs)} />

      <section className="card card-pad">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="block"><span className="lbl">{L("שם התבנית", "Template name")}</span><input name="name" value={m.name} disabled={!editable} onChange={(e) => setM({ ...m, name: e.target.value })} className="inp" /></label>
          <label className="block"><span className="lbl">{L("שם באנגלית", "Name (English)")}</span><input name="nameEn" dir="ltr" value={m.nameEn} disabled={!editable} onChange={(e) => setM({ ...m, nameEn: e.target.value })} className="inp" /></label>
          <label className="block"><span className="lbl">{L("סוג ישות", "Entity type")}</span>
            <select name="entityType" value={m.entityType} disabled={!editable} onChange={(e) => setM({ ...m, entityType: e.target.value })} className="sel inp"><option value="">—</option>{entityTypes.map((o) => <option key={o.value} value={o.value}>{locale === "en" ? o.en : o.he}</option>)}</select>
          </label>
          <label className="block"><span className="lbl">{L("הערה", "Note")}</span><input name="note" value={m.note} disabled={!editable} onChange={(e) => setM({ ...m, note: e.target.value })} className="inp" /></label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-[12.5px] text-ink-3">{L(`גרסה נוכחית v${meta.version} · שמירה תיצור v${meta.version + 1}`, `Current v${meta.version} · saving creates v${meta.version + 1}`)}{openOnOld > 0 && L(` · ${openOnOld} הזמנות פתוחות ממשיכות בגרסה שנשלחה להן`, ` · ${openOnOld} open invitations keep the version they were sent`)}</span>
          <div className="flex-1" />
          {dirty && <span className="text-[12.5px] text-warn-ink">{L("יש שינויים שלא נשמרו", "Unsaved changes")}</span>}
          {dirty && editable && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setSteps(initialSteps); setDocs(initialDocs); setM(meta); }}>{L("ביטול שינויים", "Discard")}</button>}
          {editable && <SubmitButton disabled={!dirty}>{L(`שמירה כגרסה ${meta.version + 1}`, `Save as v${meta.version + 1}`)}</SubmitButton>}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[220px_minmax(0,1fr)_minmax(0,0.9fr)]">
        {/* Steps */}
        <section className="card self-start">
          <header className="border-b border-line px-4 py-3 text-[13.5px] font-medium">{L("שלבים", "Steps")}</header>
          <ol className="p-2">
            {steps.map((s, i) => (
              <li key={s.key}>
                <button type="button" onClick={() => { setCur(i); setOpenField(null); }} className={clsx("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-[13px]", i === cur ? "bg-accent-100 text-ink" : "text-ink-2 hover:bg-fill")}>
                  <span className="num w-4 text-ink-3">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{locale === "en" ? s.titleEn : s.title}</span>
                  {!isFixed(s.key) && <span className="pill pill-info">{L("מותאם", "custom")}</span>}
                  <span className="num text-[11px] text-ink-3">{s.fields.length || ""}</span>
                </button>
              </li>
            ))}
          </ol>
          {editable && <div className="border-t border-line p-2"><button type="button" className="btn btn-sm w-full" onClick={addStep}>+ {L("שלב מותאם (לפני מסמכים)", "Custom step (before documents)")}</button></div>}
        </section>

        {/* Fields of the selected step */}
        <section className="card self-start">
          <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <input className="inp inp-sm w-40" dir="rtl" value={step.title} disabled={!editable} onChange={(e) => updStep(cur, { title: e.target.value })} aria-label={L("כותרת", "Title")} />
            <input className="inp inp-sm w-40" dir="ltr" value={step.titleEn} disabled={!editable} onChange={(e) => updStep(cur, { titleEn: e.target.value })} aria-label="Title (en)" />
            <span className="ltr text-[11.5px] text-ink-3">{step.key}</span>
            <div className="flex-1" />
            {editable && !isFixed(step.key) && <>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => moveStep(cur, -1)} aria-label={L("למעלה", "Up")}>↑</button>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => moveStep(cur, 1)} aria-label={L("למטה", "Down")}>↓</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeStep(cur)}>{L("הסרת שלב", "Remove step")}</button>
            </>}
          </header>
          {step.key === "documents" ? (
            <div className="space-y-2 p-4">
              <div className="text-[13px] text-ink-2">{L("מסמכי חובה שהספק יתבקש להעלות בשלב זה:", "Documents the supplier must upload in this step:")}</div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {docTypes.map((d) => (
                  <label key={d.value} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[13px]">
                    <input type="checkbox" className="chk" disabled={!editable} checked={docs.includes(d.value)} onChange={(e) => setDocs((x) => (e.target.checked ? [...x, d.value] : x.filter((y) => y !== d.value)))} />
                    {locale === "en" ? d.en : d.he}
                  </label>
                ))}
              </div>
            </div>
          ) : !canFields ? (
            <div className="p-5 text-[13px] text-ink-3">{step.key === "agreement" ? L("שלב ההסכם מוצג אוטומטית לפי תבנית החוזה שנבחרה בהזמנה.", "The agreement step is rendered from the contract template chosen on the invitation.") : L("שלב הסקירה מציג את כל התשובות לפני שליחה.", "The review step shows all answers before submission.")}</div>
          ) : (
            <div className="p-3">
              {!step.fields.length && <div className="px-2 py-6 text-center text-[13px] text-ink-3">{L("אין שדות בשלב זה", "No fields in this step")}</div>}
              <ul className="space-y-1.5">
                {step.fields.map((f, fi) => {
                  const core = CORE_FIELDS.includes(f.key) && initialSteps.some((s) => s.fields.some((x) => x.key === f.key));
                  const prev = earlierFields(cur, fi);
                  const cond = f.showIf?.field ? prev.find((p) => p.key === f.showIf!.field) : undefined;
                  return (
                    <li key={`${f.key}-${fi}`} draggable={editable} onDragStart={() => setDrag(fi)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null) moveField(drag, fi); setDrag(null); }}
                      className={clsx("rounded-lg border border-line", drag === fi && "opacity-50", openField === fi && "bg-fill/50")}>
                      <div className="flex items-center gap-2 px-2.5 py-2">
                        {editable && <span className="cursor-grab select-none text-ink-3" aria-hidden>⋮⋮</span>}
                        <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setOpenField(openField === fi ? null : fi)}>
                          <div className="truncate text-[13.5px] font-medium">{locale === "en" ? f.labelEn || f.label : f.label}{f.required && <span className="text-bad-ink"> *</span>}</div>
                          <div className="truncate text-[11.5px] text-ink-3"><span className="ltr">{f.key}</span> · {TYPE_LABELS[f.type]?.[locale === "en" ? 1 : 0] ?? f.type}{cond && ` · ${L("מוצג אם", "shown if")} ${cond.key} = ${f.showIf!.equals}`}{core && ` · ${L("שדה ליבה", "core field")}`}</div>
                        </button>
                        {editable && <>
                          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => moveField(fi, fi - 1)} aria-label={L("למעלה", "Up")}>↑</button>
                          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => moveField(fi, fi + 1)} aria-label={L("למטה", "Down")}>↓</button>
                          {!core && <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => { updStep(cur, { fields: step.fields.filter((_, k) => k !== fi) }); setOpenField(null); }} aria-label={L("הסרה", "Remove")}>✕</button>}
                        </>}
                      </div>
                      {openField === fi && (
                        <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2">
                          <label className="block"><span className="lbl">{L("תווית (עברית)", "Label (Hebrew)")}</span><input className="inp inp-sm" dir="rtl" value={f.label} disabled={!editable} onChange={(e) => updField(fi, { label: e.target.value })} /></label>
                          <label className="block"><span className="lbl">{L("תווית (אנגלית)", "Label (English)")}</span><input className="inp inp-sm" dir="ltr" value={f.labelEn} disabled={!editable} onChange={(e) => updField(fi, { labelEn: e.target.value })} /></label>
                          <label className="block"><span className="lbl">{L("מפתח", "Key")}</span><input className="inp inp-sm ltr" value={f.key} disabled={!editable || core} onChange={(e) => updField(fi, { key: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") })} />{allKeys.filter((k) => k === f.key).length > 1 && <div className="err">{L("מפתח כפול", "Duplicate key")}</div>}</label>
                          <label className="block"><span className="lbl">{L("סוג", "Type")}</span>
                            <select className="sel inp-sm" value={f.type} disabled={!editable || core} onChange={(e) => updField(fi, { type: e.target.value as FieldType, ...(e.target.value === "select" && !f.options?.length ? { options: ["אפשרות 1", "אפשרות 2"] } : {}) })}>
                              {FIELD_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t][locale === "en" ? 1 : 0]}</option>)}
                            </select>
                          </label>
                          {f.type === "select" && (
                            <label className="block sm:col-span-2"><span className="lbl">{L("אפשרויות (שורה לכל אפשרות)", "Options (one per line)")}</span>
                              <textarea className="txt" rows={3} value={(f.options ?? []).join("\n")} disabled={!editable} onChange={(e) => updField(fi, { options: e.target.value.split("\n") })} />
                            </label>
                          )}
                          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="chk" checked={f.required} disabled={!editable || core} onChange={(e) => updField(fi, { required: e.target.checked })} />{L("שדה חובה", "Required")}</label>
                          <div className="sm:col-span-2">
                            <span className="lbl">{L("הצגה מותנית", "Conditional visibility")}</span>
                            <div className="flex flex-wrap items-center gap-2">
                              <select className="sel inp-sm" value={f.showIf?.field ?? ""} disabled={!editable} onChange={(e) => updField(fi, { showIf: e.target.value ? { field: e.target.value, equals: f.showIf?.equals ?? "" } : undefined })} aria-label={L("שדה", "Field")}>
                                <option value="">{L("תמיד מוצג", "Always shown")}</option>
                                {prev.map((p) => <option key={p.key} value={p.key}>{L("מוצג אם", "Shown if")} {locale === "en" ? p.labelEn || p.label : p.label}</option>)}
                              </select>
                              {f.showIf?.field && (cond?.type === "select" ? (
                                <select className="sel inp-sm" value={f.showIf.equals} disabled={!editable} onChange={(e) => updField(fi, { showIf: { field: f.showIf!.field, equals: e.target.value } })} aria-label={L("ערך", "Value")}><option value="">—</option>{cond.options?.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                              ) : cond?.type === "checkbox" ? (
                                <select className="sel inp-sm" value={f.showIf.equals} disabled={!editable} onChange={(e) => updField(fi, { showIf: { field: f.showIf!.field, equals: e.target.value } })} aria-label={L("ערך", "Value")}><option value="true">{L("מסומן", "checked")}</option><option value="">{L("לא מסומן", "unchecked")}</option></select>
                              ) : (
                                <input className="inp inp-sm w-40" value={f.showIf.equals} disabled={!editable} placeholder={L("שווה ל…", "equals…")} onChange={(e) => updField(fi, { showIf: { field: f.showIf!.field, equals: e.target.value } })} aria-label={L("ערך", "Value")} />
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {editable && <button type="button" className="btn btn-sm mt-3" onClick={addField}>+ {L("שדה", "Field")}</button>}
              {editable && step.fields.length > 1 && <div className="hint mt-2">{L("גררו שדה כדי לשנות סדר, או השתמשו בחצים", "Drag a field to reorder, or use the arrows")}</div>}
            </div>
          )}
        </section>

        {/* Live preview */}
        <section className="card self-start">
          <header className="flex items-center gap-2 border-b border-line px-4 py-3">
            <span className="kicker flex-1">{L("תצוגה מקדימה", "Live preview")}</span>
            <div className="seg"><button type="button" aria-pressed={lang === "he"} onClick={() => setLang("he")}>עב</button><button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>EN</button></div>
          </header>
          <div className="space-y-3 p-4" dir={lang === "en" ? "ltr" : "rtl"}>
            <div className="text-[12px] text-ink-3">{lang === "en" ? `Step ${cur + 1} of ${steps.length}` : `שלב ${cur + 1} מתוך ${steps.length}`}</div>
            <h3 className="text-[17px]">{lang === "en" ? step.titleEn : step.title}</h3>
            {step.key === "documents" ? (
              <ul className="space-y-1.5">{docs.map((d) => { const o = docTypes.find((x) => x.value === d); return <li key={d} className="drop py-3 text-[13px]">{lang === "en" ? o?.en : o?.he} <span className="text-bad-ink">*</span></li>; })}{!docs.length && <li className="text-[13px] text-ink-3">{lang === "en" ? "No required documents" : "אין מסמכי חובה"}</li>}</ul>
            ) : !canFields ? (
              <div className="text-[13px] text-ink-3">{lang === "en" ? "Rendered automatically" : "מוצג אוטומטית"}</div>
            ) : step.fields.filter(visible).map((f) => (
              <label key={f.key} className={clsx("block", f.type === "checkbox" && "flex items-center gap-2")}>
                {f.type !== "checkbox" && <span className="lbl">{lang === "en" ? f.labelEn || f.label : f.label}{f.required && <span className="text-bad-ink"> *</span>}</span>}
                {f.type === "select" ? (
                  <select className="sel inp" value={answers[f.key] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.value }))}><option value="">—</option>{f.options?.filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}</select>
                ) : f.type === "textarea" ? (
                  <textarea className="txt" rows={2} value={answers[f.key] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.value }))} />
                ) : f.type === "checkbox" ? (
                  <><input type="checkbox" className="chk" checked={answers[f.key] === "true"} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.checked ? "true" : "" }))} /><span className="text-[13.5px]">{lang === "en" ? f.labelEn || f.label : f.label}{f.required && <span className="text-bad-ink"> *</span>}</span></>
                ) : (
                  <input className={clsx("inp", ["email", "phone", "number", "israeli_id", "date"].includes(f.type) && "ltr")} type={f.type === "email" ? "email" : f.type === "date" ? "date" : f.type === "number" ? "number" : "text"} value={answers[f.key] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [f.key]: e.target.value }))} />
                )}
              </label>
            ))}
            {canFields && step.fields.some((f) => !visible(f)) && <div className="text-[11.5px] text-ink-3">{lang === "en" ? `${step.fields.filter((f) => !visible(f)).length} conditional field(s) hidden` : `${step.fields.filter((f) => !visible(f)).length} שדות מותנים מוסתרים`}</div>}
            <div className="flex justify-between pt-2">
              <button type="button" className="btn btn-ghost btn-sm" disabled={cur === 0} onClick={() => { setCur(cur - 1); setOpenField(null); }}>{lang === "en" ? "Back" : "חזרה"}</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={cur >= steps.length - 1} onClick={() => { setCur(cur + 1); setOpenField(null); }}>{lang === "en" ? "Continue" : "המשך"}</button>
            </div>
          </div>
        </section>
      </div>
    </ActionForm>
  );
}
