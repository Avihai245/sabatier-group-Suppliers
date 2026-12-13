"use client";
import { Check } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { DOC_TYPES } from "@/lib/status";
import {
  effectiveForm, stepErrors, fieldError, visible, optValue, optLabel, fieldLabel, stepTitle, answerText, SPECIAL_STEPS, DATED_DOCS,
  type Answers, type FormField, type AltForm, type FormStep,
} from "@/app/(app)/suppliers/_lib/form";
import { saveProgress, checkLegalId, uploadOnboardingDoc, signAgreement, submitOnboarding } from "./actions";
import { BankPicker } from "../../portal/_components/BankPicker";

type FC = { steps: FormStep[]; entity: string | null; docs: string[]; foreign: AltForm; domestic: AltForm; hasContract: boolean };
type Doc = { id: string; name: string; validUntil: string | null; version: number };
const LTR_TYPES = ["email", "phone", "number", "israeli_id", "date"];

/**
 * Steps as the supplier walks them: field steps that have no fields are skipped, and the agreement is signed last —
 * after the supplier has reviewed everything (documents → review → agreement).
 */
// Withholding rate / tax-file number are no longer asked (the withholding certificate is asked for in the documents
// step). Forms saved before that change still carry them in their snapshot, so they are dropped here too.
const RETIRED_FIELDS = ["withholdingRate", "taxFileNo"];
function signLast(all: FormStep[]) {
  const steps = all.map((s) => (s.fields ? { ...s, fields: s.fields.filter((f) => !RETIRED_FIELDS.includes(f.key)) } : s));
  const shown = steps.filter((s) => SPECIAL_STEPS.includes(s.key) || (s.fields ?? []).length > 0);
  const ag = shown.find((s) => s.key === "agreement");
  return ag ? [...shown.filter((s) => s !== ag), ag] : shown;
}

export function OnboardWizard({ token, org, fc, initial, returned, docs: initialDocs, agreement, signed: initialSigned }: {
  token: string; org: { name: string; brand: string; welcome: string }; fc: FC; initial: { answers: Answers; step: number; updatedAt: string };
  returned: string; docs: Record<string, Doc>; agreement: { title: string; body: string; vars: Record<string, string>; terms: string } | null; signed: { name: string; at: string } | null;
}) {
  const { L, locale } = useI18n();
  const LS = `payrail.onb.${token}`;
  const [a, setA] = useState<Answers>(initial.answers);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveFail, setSaveFail] = useState(false);
  const [, tick] = useState(0);
  const [docs, setDocs] = useState<Record<string, Doc>>(initialDocs);
  const [signed, setSigned] = useState(initialSigned);
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | string>(null);
  const ready = useRef(false);

  const form = useMemo(() => effectiveForm({ ...fc, answers: a }), [fc, a]);
  const steps = useMemo(() => signLast(form.steps), [form.steps]);
  const foreign = a.entityType ? a.entityType === "foreign" : fc.entity === "foreign";
  // optional for Israeli suppliers: the withholding certificate (without one, 30% is withheld)
  const optionalDocs = !foreign && !form.docs.includes("withholding") ? ["withholding"] : [];
  const st = steps[Math.min(step, steps.length - 1)];

  // resume: server state, overridden by a newer local copy (offline edits)
  useEffect(() => {
    let ans = initial.answers, stp = initial.step;
    try {
      const loc = JSON.parse(localStorage.getItem(LS) || "null") as { answers: Answers; step: number; at: number } | null;
      if (loc && loc.at > new Date(initial.updatedAt).getTime()) { ans = { ...initial.answers, ...loc.answers }; stp = loc.step; }
    } catch { /* ignore */ }
    setA(ans);
    const walk = signLast(effectiveForm({ ...fc, answers: ans }).steps);
    // sent back for missing documents: open straight on the documents step
    const docsAt = walk.findIndex((x) => x.key === "documents");
    setStep(returned && docsAt >= 0 ? docsAt : Math.max(0, Math.min(stp, walk.length - 1)));
    setSavedAt(new Date(initial.updatedAt).getTime());
    ready.current = true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // autosave: localStorage immediately, server debounced
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persist = useCallback((ans: Answers, s: number) => {
    try { localStorage.setItem(LS, JSON.stringify({ answers: ans, step: s, at: Date.now() })); } catch { /* quota */ }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await saveProgress(token, ans, s).catch(() => ({ ok: false } as { ok: boolean; data?: { savedAt: string } }));
      if (r.ok) { setSavedAt(Date.now()); setSaveFail(false); } else setSaveFail(true);
    }, 700);
  }, [LS, token]);
  useEffect(() => { if (ready.current) persist(a, step); }, [a, step, persist]);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const set = (k: string, v: string) => { setA((x) => ({ ...x, [k]: v })); setErr(""); if (errs[k]) setErrs((e) => { const n = { ...e }; delete n[k]; return n; }); };
  const savedLabel = (() => {
    if (saveFail) return L("נשמר במכשיר · ממתין לחיבור", "Saved on this device · waiting for connection");
    if (!savedAt) return "";
    const s = Math.max(0, Math.round((Date.now() - savedAt) / 1000));
    if (s < 5) return L("נשמר עכשיו", "Saved just now");
    if (s < 60) return L(`נשמר לפני ${s} שניות`, `Saved ${s} seconds ago`);
    const m = Math.round(s / 60);
    return L(`נשמר לפני ${m} דקות`, `Saved ${m} minutes ago`);
  })();

  const missingDocs = form.docs.filter((t) => !docs[t]);

  const next = async () => {
    setErr("");
    if (!SPECIAL_STEPS.includes(st.key)) {
      const e = stepErrors(st, a, L);
      setTouched((t) => ({ ...t, ...Object.fromEntries((st.fields ?? []).map((f) => [f.key, true])) }));
      if (Object.keys(e).length) { setErrs(e); setErr(L("יש להשלים: ", "Please complete: ") + (st.fields ?? []).filter((f) => e[f.key]).map((f) => fieldLabel(f, locale)).join(", ")); return; }
      if ((st.fields ?? []).some((f) => f.key === "legalId") && a.legalId) {
        setBusy(true);
        const r = await checkLegalId(token, a.legalId).finally(() => setBusy(false));
        if (!r.ok) { setErrs(r.fieldErrors ?? {}); setErr(r.fieldErrors?.legalId ?? r.error ?? ""); return; }
      }
    }
    if (st.key === "documents" && missingDocs.length && !later) { setErr(L("יש להעלות את כל מסמכי החובה, או לסמן שתשלימו אותם בהמשך", "Upload all required documents, or tick that you'll send them later")); return; }
    if (st.key === "agreement") { if (!signed) { setErr(L("יש לחתום על ההסכם כדי לשלוח", "Please sign the agreement to submit")); return; } return submit(); }
    if (st.key === "review" && !steps.some((x) => x.key === "agreement")) return submit();
    setStep((s) => Math.min(steps.length - 1, s + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    setBusy(true);
    const r = await submitOnboarding(token, a).catch((e) => ({ ok: false, error: String(e) } as { ok: boolean; error?: string; fieldErrors?: Record<string, string>; data?: { status: string } }));
    setBusy(false);
    if (!r.ok) {
      setErrs(r.fieldErrors ?? {});
      const bad = r.fieldErrors ? steps.findIndex((s) => (s.fields ?? []).some((f) => r.fieldErrors![f.key])) : -1;
      if (bad >= 0) { setStep(bad); setTouched((t) => ({ ...t, ...Object.fromEntries(Object.keys(r.fieldErrors!).map((k) => [k, true])) })); }
      setErr(r.error ?? Object.values(r.fieldErrors ?? {})[0] ?? L("השליחה נכשלה", "Submission failed"));
      return;
    }
    try { localStorage.removeItem(LS); } catch { /* ignore */ }
    setDone(r.data?.status ?? "review");
    window.scrollTo({ top: 0 });
  };

  if (done) {
    return (
      <div className="card card-pad">
        <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-ok-bg text-ok-ink"><Check size={20} strokeWidth={2} /></div>
        <h1 className="text-[22px]">{L("הפרטים נשלחו לאישור", "Your details were submitted")}</h1>
        <p className="mt-2 text-ink-2">{L(`${org.name} תבדוק את הפרטים. כשהחשבון יאושר תקבלו מייל עם כניסה לאזור האישי, שם תראו את הפרויקטים, הסכומים והתשלומים שלכם.`, `${org.name} will review your details. Once approved you'll get an email with access to your personal area, where you'll see your projects, amounts and payments.`)}</p>
        {done === "missing" && <div className="notice notice-warn mt-3">{L(`${missingDocs.length === 1 ? "חסר עדיין מסמך אחד" : `חסרים עדיין ${missingDocs.length} מסמכים`}. אפשר לחזור לאותו קישור ולהעלות אותם בכל עת.`, `${missingDocs.length === 1 ? "1 document is" : `${missingDocs.length} documents are`} still missing. You can return to the same link and upload them any time.`)}</div>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {step === 0 && org.welcome && <p className="text-[14px] text-ink-2">{org.welcome}</p>}
      {returned && <div className="notice notice-warn"><div><div className="font-medium">{L("נדרשת השלמה", "Completion needed")}</div><div className="mt-0.5 whitespace-pre-wrap">{returned}</div></div></div>}

      <div>
        <div className="mb-2 flex items-center justify-between text-[12.5px] text-ink-3">
          <span>{L(`שלב ${step + 1} מתוך ${steps.length}`, `Step ${step + 1} of ${steps.length}`)}</span>
          <span aria-live="polite">{savedLabel}</span>
        </div>
        <ol className="flex gap-1.5" aria-label="progress">
          {steps.map((s, i) => (
            <li key={s.key} className="min-w-0 flex-1">
              <button type="button" disabled={i > step} onClick={() => { setStep(i); setErr(""); }} className="block w-full truncate border-t-2 pt-1.5 text-center text-[11px] disabled:cursor-default"
                style={{ borderColor: i <= step ? org.brand : "var(--line)", color: i === step ? "var(--ink)" : "var(--ink-3)" }}>{stepTitle(s, locale)}</button>
            </li>
          ))}
        </ol>
      </div>

      <div className="card card-pad">
        <h1 className="mb-4 text-[20px]">{stepTitle(st, locale)}</h1>

        {!SPECIAL_STEPS.includes(st.key) && (
          <div className="space-y-3.5">
            {(st.fields ?? []).filter((f) => visible(f, a)).map((f) => (
              <FieldInput key={f.key} f={f} value={a[f.key] ?? ""} foreign={foreign} onChange={(v) => set(f.key, v)} onBlur={() => setTouched((t) => ({ ...t, [f.key]: true }))}
                error={errs[f.key] ?? (touched[f.key] ? fieldError(f, a[f.key], a, L) : null) ?? undefined} />
            ))}
            {st.key === "business" && a.entityType === "foreign" && fc.entity !== "foreign" && <p className="hint">{L("ספק חו״ל: מוצגים שדות רישום זר, SWIFT/IBAN ומסמך W-8 / W-9 במקום ח.פ ישראלי.", "Foreign supplier: foreign registration, SWIFT/IBAN and a W-8 / W-9 form replace the Israeli company ID.")}</p>}
          </div>
        )}

        {st.key === "documents" && (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-2">{L("PDF או צילום ברור. הקובץ עולה מיד כשבוחרים אותו. נזכיר לכם לפני שאישור פג.", "PDF or a clear photo. The file uploads as soon as you pick it. We'll remind you before a certificate expires.")}</p>
            {form.docs.map((t) => <DocRow key={t} token={token} type={t} required doc={docs[t]} onDone={(d) => { setDocs((x) => ({ ...x, [t]: d })); setErr(""); }} />)}
            {optionalDocs.map((t) => <DocRow key={t} token={token} type={t} required={false} doc={docs[t]} onDone={(d) => { setDocs((x) => ({ ...x, [t]: d })); setErr(""); }}
              title={L("יש לכם אישור ניכוי במקור?", "Do you have a tax-withholding certificate?")} note={L("העלו אותו — ללא אישור ינוכה 30% מכל תשלום", "Upload it. Without a certificate, 30% is withheld from every payment")} />)}
            {missingDocs.length > 0 && (
              <label className="flex items-start gap-2 pt-1 text-[13px] text-ink-2">
                <input type="checkbox" className="chk mt-0.5" checked={later} onChange={(e) => { setLater(e.target.checked); setErr(""); }} />
                {L(`${missingDocs.length === 1 ? "אשלים את המסמך החסר בהמשך" : `אשלים את ${missingDocs.length} המסמכים החסרים בהמשך`} (הבקשה תסומן כ״חסרים פרטים״ עד להשלמה)`, `I'll send the ${missingDocs.length === 1 ? "missing document" : `${missingDocs.length} missing documents`} later (the application stays “missing information” until then)`)}
              </label>
            )}
          </div>
        )}

        {st.key === "agreement" && agreement && (
          <Agreement token={token} agreement={agreement} supplier={a.legalName || ""} legalId={a.legalId || ""} defaultName={a.contactName || ""} signed={signed} onSigned={(s) => { setSigned(s); setErr(""); void submit(); }} />
        )}

        {st.key === "review" && (
          <div className="space-y-4">
            {steps.filter((s) => !SPECIAL_STEPS.includes(s.key)).map((s) => (
              <div key={s.key}>
                <div className="mb-1 flex items-center justify-between"><span className="kicker">{stepTitle(s, locale)}</span><button type="button" className="text-[12px] text-accent hover:underline" onClick={() => setStep(steps.indexOf(s))}>{L("עריכה", "Edit")}</button></div>
                <dl className="kv">
                  {(s.fields ?? []).filter((f) => visible(f, a)).map((f) => (
                    <div key={f.key} className="contents"><dt>{fieldLabel(f, locale)}</dt><dd className={LTR_TYPES.includes(f.type ?? "") ? "ltr text-start" : ""}>{f.key === "accountNumber" || f.key === "iban" ? (a[f.key] ? "••••" + a[f.key].slice(-4) : "—") : <bdi>{answerText(f, a[f.key], locale)}</bdi>}</dd></div>
                  ))}
                </dl>
              </div>
            ))}
            <dl className="kv border-t border-line pt-3">
              {form.docs.length > 0 && <><dt>{L("מסמכים", "Documents")}</dt><dd>{L(`${form.docs.length - missingDocs.length} מתוך ${form.docs.length} הועלו`, `${form.docs.length - missingDocs.length} of ${form.docs.length} uploaded`)}</dd></>}
              {optionalDocs.length > 0 && <><dt>{L("אישור ניכוי במקור", "Withholding certificate")}</dt><dd>{docs.withholding ? L("הועלה", "Uploaded") : L("לא הועלה — ינוכה 30%", "Not uploaded: 30% will be withheld")}</dd></>}
              {agreement && <><dt>{L("הסכם", "Agreement")}</dt><dd>{signed ? L(`נחתם ע״י ${signed.name}`, `Signed by ${signed.name}`) : L("ייחתם בשלב הבא", "Signed in the next step")}</dd></>}
            </dl>
            <p className="text-[13px] text-ink-2">{agreement && !signed
              ? L("בדקו שהכל נכון. בשלב הבא תחתמו על ההסכם והפרטים יישלחו לאישור.", "Check that everything is right. Next you'll sign the agreement and the details will be sent for approval.")
              : L(`לאחר השליחה הפרטים ייבדקו על ידי ${org.name}. תקבלו מייל כשהחשבון יאושר.`, `After submitting, ${org.name} will review the details. You'll get an email once the account is approved.`)}</p>
          </div>
        )}

        {err && <div className="notice notice-bad mt-4" role="alert">{err}</div>}

        <div className="mt-5 flex items-center gap-2">
          {step > 0 && <button type="button" className="btn btn-ghost" onClick={() => { setStep((s) => s - 1); setErr(""); }}>{L("חזרה", "Back")}</button>}
          <span className="flex-1" />
          {!(st.key === "agreement" && !signed) && (
            <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={next}>
              {busy && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
              {st.key === "agreement" ? L("שליחה לאישור", "Submit for approval") : st.key === "review" ? (steps.some((x) => x.key === "agreement") ? L("המשך לחתימה", "Continue to signing") : L("שליחה לאישור", "Submit for approval")) : L("המשך", "Continue")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function FieldInput({ f, value, onChange, onBlur, error, foreign }: { f: FormField; value: string; onChange: (v: string) => void; onBlur: () => void; error?: string; foreign?: boolean }) {
  const { L, locale } = useI18n();
  const ltr = LTR_TYPES.includes(f.type ?? "");
  const common = { id: `f-${f.key}`, value, onBlur, "aria-invalid": !!error, required: f.required };
  let input: React.ReactNode;
  // Israeli bank: the full list of banks with codes + "another bank" (stored as "בנק לאומי (10)")
  if (f.key === "bankName" && f.type !== "select" && !foreign) {
    return (
      <div>
        <label htmlFor={`f-${f.key}`} className="lbl">{fieldLabel(f, locale)}{f.required && " *"}</label>
        <BankPicker id={`f-${f.key}`} value={value} onChange={(v) => { onChange(v); onBlur(); }} invalid={!!error} error={error} />
      </div>
    );
  }
  if (f.type === "select") {
    input = (
      <select {...common} className="sel" onChange={(e) => onChange(e.target.value)}>
        <option value="">{L("בחירה", "Choose")}</option>
        {(f.options ?? []).map((o) => <option key={optValue(o)} value={optValue(o)}>{optLabel(f, o, locale)}</option>)}
      </select>
    );
  } else if (f.type === "textarea") {
    input = <textarea {...common} className="txt" rows={3} onChange={(e) => onChange(e.target.value)} />;
  } else if (f.type === "checkbox" || f.type === "bool") {
    return (
      <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="chk" checked={value === "true"} onChange={(e) => onChange(e.target.checked ? "true" : "")} />{fieldLabel(f, locale)}{f.required && " *"}{error && <span className="err">{error}</span>}</label>
    );
  } else {
    const type = f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "date" ? "date" : "text";
    const mode = f.type === "number" || f.type === "israeli_id" ? "numeric" : f.type === "phone" ? "tel" : f.type === "email" ? "email" : undefined;
    const digitsOnly = !foreign && (f.key === "accountNumber" || f.key === "branch");
    input = <input {...common} type={type} inputMode={digitsOnly ? "numeric" : mode} autoComplete={f.key === "email" ? "email" : f.key === "phone" ? "tel" : f.key === "contactName" ? "name" : "off"} className={`inp ${ltr ? "ltr" : ""}`} placeholder={f.placeholder} onChange={(e) => onChange(digitsOnly ? e.target.value.replace(/\D/g, "") : e.target.value)} />;
  }
  return (
    <div>
      <label htmlFor={`f-${f.key}`} className="lbl">{fieldLabel(f, locale)}{f.required && " *"}</label>
      {input}
      {error ? <div className="err">{error}</div> : (locale === "en" ? f.hintEn : f.hint) ? <div className="hint">{locale === "en" ? f.hintEn : f.hint}</div> : null}
    </div>
  );
}

function DocRow({ token, type, doc, onDone, required, title, note }: { token: string; type: string; doc?: Doc; onDone: (d: Doc) => void; required: boolean; title?: string; note?: string }) {
  const { L, locale } = useI18n();
  const [until, setUntil] = useState(doc?.validUntil ?? "");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const label = DOC_TYPES[type] ? (locale === "en" ? DOC_TYPES[type][1] : DOC_TYPES[type][0]) : type;
  // only certificates that expire ask for a date (incorporation papers or a bank letter have none)
  const dated = DATED_DOCS.includes(type);
  const today = new Date().toISOString().slice(0, 10);

  const upload = async (file: File, date: string) => {
    setErr("");
    if (dated && !date) { setPendingFile(file); setErr(L("הזינו עד מתי האישור בתוקף — ההעלאה תסתיים מיד", "Enter the date the certificate is valid until. The upload finishes right away")); return; }
    setBusy(true);
    const fd = new FormData();
    fd.set("token", token); fd.set("type", type); fd.set("validUntil", dated ? date : ""); fd.set("file", file);
    const r = await uploadOnboardingDoc(fd).catch((e) => ({ ok: false, error: String(e) } as { ok: boolean; error?: string; data?: Doc & { type: string } }));
    setBusy(false);
    if (!r.ok || !r.data) { setPendingFile(file); setErr(r.error ?? L("ההעלאה נכשלה", "Upload failed")); return; }
    setPendingFile(null);
    onDone({ id: r.data.id, name: r.data.name, validUntil: r.data.validUntil, version: r.data.version });
    if (ref.current) ref.current.value = "";
  };

  return (
    <div className={`rounded-xl border p-3 ${doc ? "border-line bg-fill/40" : "border-line-2"}`} data-doc={type}>
      <div className="flex flex-wrap items-center gap-2">
        <i className={`dot ${doc ? "dot-solid text-ok" : "dot-hollow text-ink-3"}`} />
        <span className="min-w-0 flex-1 font-medium">{title ?? label}</span>
        <span className={`pill ${required ? "pill-warn" : "pill-neutral"}`}>{required ? L("חובה", "Required") : L("רשות", "Optional")}</span>
      </div>
      {note && <div className="mt-1 text-[12.5px] text-ink-2">{note}</div>}
      {doc && <div className="mt-1.5 text-[12.5px] text-ok-ink">✓ {L("הועלה", "Uploaded")}: <bdi>{doc.name}</bdi>{doc.validUntil ? ` · ${L("בתוקף עד", "valid until")} ${doc.validUntil.split("-").reverse().join(".")}` : ""}</div>}
      <div className="mt-2.5 flex flex-wrap items-end gap-2">
        {dated && (
          <label className="block w-[170px]">
            <span className="mb-1 block text-[11.5px] text-ink-3">{L("בתוקף עד", "Valid until")} *</span>
            <input type="date" min={today} value={until} className="inp ltr h-11"
              onChange={(e) => { setUntil(e.target.value); if (pendingFile && e.target.value) void upload(pendingFile, e.target.value); }} />
          </label>
        )}
        <input ref={ref} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, until); }} />
        <button type="button" className="btn h-11" disabled={busy} onClick={() => ref.current?.click()}>
          {busy && <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
          {busy ? L("מעלה…", "Uploading…") : doc ? L("החלפת קובץ", "Replace file") : L("בחירת קובץ", "Choose a file")}
        </button>
        {pendingFile && !busy && <span className="min-w-0 truncate text-[12.5px] text-ink-3"><bdi>{pendingFile.name}</bdi></span>}
      </div>
      {err && <div className="err">{err}</div>}
    </div>
  );
}

function Agreement({ token, agreement, supplier, legalId, defaultName, signed, onSigned }: { token: string; agreement: { title: string; body: string; vars: Record<string, string>; terms: string }; supplier: string; legalId: string; defaultName: string; signed: { name: string; at: string } | null; onSigned: (s: { name: string; at: string }) => void }) {
  const { L } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [has, setHas] = useState(false);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const body = useMemo(() => {
    const v: Record<string, string> = { ...agreement.vars, supplier: supplier || "—", legalId: legalId || "—" };
    return agreement.body.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? "");
  }, [agreement, supplier, legalId]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || signed) return;
    const r = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * r; c.height = h * r;
    const g = c.getContext("2d")!;
    g.scale(r, r); g.fillStyle = "white"; g.fillRect(0, 0, w, h);
    g.lineWidth = 2.2; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "black";
  }, [signed]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => { const b = e.currentTarget.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; const g = e.currentTarget.getContext("2d")!; const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y + 0.1); g.stroke(); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!drawing.current) return; const g = e.currentTarget.getContext("2d")!; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); setHas(true); };
  const up = () => { drawing.current = false; };
  const clear = () => { const c = canvas.current!; const g = c.getContext("2d")!; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "white"; g.fillRect(0, 0, c.width, c.height); g.restore(); setHas(false); };
  const sign = async () => {
    setErr("");
    if (!has) { setErr(L("יש לחתום בתיבת החתימה", "Please sign in the box")); return; }
    if (name.trim().length < 2) { setErr(L("יש להקליד שם מלא", "Type your full name")); return; }
    setBusy(true);
    const r = await signAgreement(token, canvas.current!.toDataURL("image/png"), name).catch((e) => ({ ok: false, error: String(e) } as { ok: boolean; error?: string; fieldErrors?: Record<string, string>; data?: { at: string } }));
    setBusy(false);
    if (!r.ok) { setErr(r.fieldErrors?.signName ?? r.error ?? ""); return; }
    onSigned({ name: name.trim(), at: r.data?.at ?? new Date().toISOString() });
  };

  return (
    <div className="space-y-3">
      <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-fill/40 p-4 text-[13.5px] leading-relaxed">{body}</div>
      {signed ? (
        <div className="notice notice-ok">{L(`ההסכם נחתם על ידי ${signed.name} · עותק חתום יישמר בפורטל הספקים (מסמכים וחוזים)`, `Agreement signed by ${signed.name} · a signed copy is kept in the supplier portal (Documents & contracts)`)}</div>
      ) : (
        <>
          <div>
            <div className="mb-1 flex items-center justify-between"><span className="lbl !mb-0">{L("חתימה דיגיטלית על ההסכם", "Digital signature")} *</span><button type="button" className="text-[12px] text-accent hover:underline" onClick={clear}>{L("ניקוי", "Clear")}</button></div>
            <canvas ref={canvas} data-testid="sigpad" className="h-36 w-full touch-none rounded-xl border border-line-2" style={{ background: "white" }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
            <div className="hint">{L("חתמו עם האצבע או העכבר בתוך התיבה", "Sign with your finger or mouse inside the box")}</div>
          </div>
          <label className="block"><span className="lbl">{L("שם מלא של החותם", "Signer's full name")} *</span><input value={name} onChange={(e) => setName(e.target.value)} className="inp" autoComplete="name" /></label>
          <p className="text-[12px] text-ink-3">{L("החתימה מתועדת עם תאריך, שעה, כתובת הרשת וטביעת אצבע דיגיטלית של המסמך. זהותך מאומתת באמצעות הקישור האישי שנשלח לאימייל שלך.", "The signature is recorded with date, time, network address and a digital fingerprint of the document. Your identity is verified by the personal link sent to your email.")}</p>
          {err && <div className="err">{err}</div>}
          <button type="button" className="btn btn-primary" disabled={busy} onClick={sign}>{busy && <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}{L("חתימה ושליחה לאישור", "Sign and submit for approval")}</button>
        </>
      )}
    </div>
  );
}
