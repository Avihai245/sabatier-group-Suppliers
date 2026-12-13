"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { CATEGORIES, DEPARTMENTS, DOC_TYPES } from "@/lib/status";
import { initials } from "@/lib/format";
import { emailValid, fieldLabel, stepTitle, optLabel, type FormStep } from "../_lib/form";
import { DupList } from "../new/NewSupplierForm";
import type { DupHit } from "../_lib/server";
import { sendInvitationsAction } from "../actions";
import { termsLabel } from "@/lib/format";

type Form = { id: string; code: string; name: string; note: string; entityType: string; fields: number; docs: string[]; steps: FormStep[] };
type Sent = { supplierId: string; number: string; invitationId: string; code: string; email: string; path: string };
const ONB_DOCS = ["books", "withholding", "incorporation", "bank_ownership", "insurance", "w8", "other"];

/** "Name, email" | "Name <email>" | "email" per line → recipients. */
function parseRecipients(text: string) {
  return text.split(/\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.match(/[^\s<>,;]+@[^\s<>,;]+/);
    const email = m ? m[0].toLowerCase() : line;
    const name = m ? line.replace(m[0], "").replace(/[<>,;]/g, " ").replace(/\s+/g, " ").trim() : "";
    return { email, name };
  });
}

const RECIP = 0, FORM = 1, DOCS = 2, REVIEW = 3;

export function InviteWizard({ forms, contracts, owners, me, org }: { forms: Form[]; contracts: { id: string; code: string; name: string }[]; owners: { id: string; name: string }[]; me: string; org: { name: string; brand: string; welcome: string; terms: number; currency: string } }) {
  const { L, locale } = useI18n();
  const [step, setStep] = useState(0);
  const [tpl, setTpl] = useState(forms[0]?.id ?? "");
  const [v, setV] = useState({ emails: "", name: "", legalId: "", phone: "", category: "", department: "", ownerId: me, currency: org.currency, terms: String(org.terms) });
  const [docs, setDocs] = useState<string[]>(forms[0]?.docs ?? []);
  const [attach, setAttach] = useState(contracts.length > 0);
  const [contract, setContract] = useState(contracts[0]?.id ?? "");
  const [expiry, setExpiry] = useState(14);
  const [tried, setTried] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const form = forms.find((f) => f.id === tpl);
  const recips = useMemo(() => parseRecipients(v.emails), [v.emails]);
  const bad = recips.filter((r) => !emailValid(r.email));
  const emailOk = recips.length > 0 && bad.length === 0;
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const steps = [L("נמען", "Recipient"), L("שאלון", "Form"), L("מסמכים והסכם", "Documents & agreement"), L("בדיקה ושליחה", "Review & send")];
  const catL = (k: string) => { const c = CATEGORIES.find((x) => x[0] === k); return c ? (locale === "en" ? c[2] : c[1]) : "—"; };
  const deptL = (k: string) => { const c = DEPARTMENTS.find((x) => x[0] === k); return c ? (locale === "en" ? c[2] : c[1]) : "—"; };
  const docL = (k: string) => (DOC_TYPES[k] ? (locale === "en" ? DOC_TYPES[k][1] : DOC_TYPES[k][0]) : k);
  const expL = (d: number) => (d ? L(`${d} יום`, `${d} days`) : L("ללא הגבלה", "Unlimited"));
  const termsL = (n: string) => termsLabel(Number(n), locale);
  const next = () => {
    if (step === RECIP) { setTried(true); if (!emailOk) return; }
    setStep((s) => Math.min(REVIEW, s + 1));
  };

  if (sent) {
    return (
      <div className="card card-pad space-y-4">
        <div className="notice notice-ok">
          <div>
            <div className="font-medium">{sent.length === 1 ? L(`ההזמנה נשלחה ל־${sent[0].email} · ${sent[0].code}`, `Invitation sent to ${sent[0].email} · ${sent[0].code}`) : L(`${sent.length} הזמנות נשלחו`, `${sent.length} invitations sent`)}</div>
            <div className="mt-0.5 opacity-90">{L(`הקישור אישי ${expiry ? `ותקף ${expiry} יום` : "וללא הגבלת זמן"}. כשהספק ישלים את השאלון הוא יופיע ב״ממתינים לאישור״.`, `The link is personal${expiry ? ` and valid for ${expiry} days` : " with no expiry"}. Once the supplier completes the form they appear under “Pending review”.`)}</div>
          </div>
        </div>
        <div className="card"><table className="tbl">
          <thead><tr><th>{L("הזמנה", "Invitation")}</th><th>{L("ספק", "Supplier")}</th><th>{L("אימייל", "Email")}</th><th /></tr></thead>
          <tbody>{sent.map((x) => (
            <tr key={x.invitationId}>
              <td><span className="ltr font-medium">{x.code}</span></td>
              <td><Link href={`/suppliers/${x.supplierId}`} className="ltr hover:text-accent">{x.number}</Link></td>
              <td><span className="ltr">{x.email}</span></td>
              <td className="text-end"><a href={x.path} target="_blank" rel="noreferrer" className="btn btn-sm">{L("פתיחת הקישור כספק", "Open the link as the supplier")}</a></td>
            </tr>
          ))}</tbody>
        </table></div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => { setSent(null); setStep(RECIP); setV((x) => ({ ...x, emails: "", name: "", legalId: "", phone: "" })); setTried(false); setBulk(false); }}>{L("הזמנה נוספת", "Another invitation")}</button>
          <Link href="/suppliers?view=onboarding" className="btn btn-primary">{L("לרשימת הספקים בקליטה", "Go to onboarding suppliers")}</Link>
        </div>
      </div>
    );
  }

  const payload = JSON.stringify({
    recipients: recips.map((r) => ({ email: r.email, name: r.name || (recips.length === 1 ? v.name : ""), legalId: recips.length === 1 ? v.legalId : "" })),
    phone: v.phone, category: v.category, department: v.department, ownerId: v.ownerId, currency: v.currency, paymentTerms: Number(v.terms),
    formTemplateId: tpl, contractTemplateId: attach ? contract : null, requiredDocs: docs, expiryDays: expiry,
  });
  const first = form?.steps[0];

  return (
    <div className="space-y-4">
      <ol className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4" data-testid="invite-steps">
        {steps.map((s, i) => (
          <li key={s}>
            <button type="button" disabled={i > step} onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined}
              className={`flex w-full items-center gap-2.5 border-t-2 pt-2.5 text-start text-[13px] ${i <= step ? "border-[var(--accent)]" : "border-line"} ${i === step ? "font-medium text-ink" : "text-ink-3"}`}>
              <span className={`num grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[12px] ${i < step ? "border-[var(--accent)] bg-[var(--accent)] text-canvas" : i === step ? "border-[var(--accent)] text-accent" : "border-line-2"}`}>
                {i < step ? <Check size={13} strokeWidth={2} /> : i + 1}
              </span>
              <span className="min-w-0">{s}</span>
            </button>
          </li>
        ))}
      </ol>

      {step === FORM && (
        <div className="card card-pad space-y-3">
          <p className="text-[13.5px] text-ink-2">{L("איזה שאלון הספק ימלא? התבנית קובעת אילו שדות ומסמכים יידרשו ממנו.", "Which form will the supplier fill? The template sets the fields and documents required.")}</p>
          {forms.length === 0 && <div className="notice notice-warn">{L("אין תבניות שאלון פעילות. צרו תבנית בהגדרות ← טפסים ותבניות.", "No active form templates. Create one in Settings → Forms & templates.")}</div>}
          <div className="grid gap-3 sm:grid-cols-3">
            {forms.map((f) => (
              <button key={f.id} type="button" onClick={() => { setTpl(f.id); setDocs(f.docs); }} aria-pressed={tpl === f.id}
                className={`card card-pad text-start transition-colors ${tpl === f.id ? "!border-[var(--accent)] bg-accent-50" : "hover:border-line-2"}`}>
                <div className="flex items-center gap-2"><span className="font-medium">{f.name}</span>{tpl === f.id && <Check size={15} strokeWidth={1.6} className="text-accent" />}</div>
                <div className="mt-0.5 text-[12px] text-ink-3"><span className="ltr">{f.code}</span> · {f.note}</div>
                <div className="mt-2 text-[12.5px] text-ink-2">{L(`${f.fields} שדות · ${f.docs.length} מסמכי חובה`, `${f.fields} fields · ${f.docs.length} required documents`)}</div>
              </button>
            ))}
          </div>
          <p className="hint">{L("את השדות עורכים ב־הגדרות ← טפסים ותבניות, בלי פיתוח. שינוי בתבנית אינו משפיע על שאלונים שכבר נשלחו.", "Fields are edited in Settings → Forms & templates. Changing a template doesn't affect forms already sent.")}</p>
        </div>
      )}

      {step === RECIP && (
        <div className="card card-pad space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex-1 text-[15px]">{bulk ? L("נמענים", "Recipients") : L("למי לשלוח את ההזמנה?", "Who should get the invitation?")}</h3>
            <button type="button" className="btn btn-ghost btn-sm" data-testid="bulk-toggle"
              onClick={() => { setBulk((b) => !b); setTried(false); if (bulk) setV((x) => ({ ...x, emails: x.emails.split(/\n/).map((l) => l.trim()).find(Boolean) ?? "" })); }}>
              {bulk ? L("הזמנת ספק אחד", "Invite one supplier") : L("הזמנת כמה ספקים יחד", "Invite several suppliers at once")}
            </button>
          </div>
          {bulk ? (
            <label className="block">
              <span className="lbl">{L("אימיילים · שורה לכל ספק", "Emails · one supplier per line")}</span>
              <textarea value={v.emails} onChange={set("emails")} rows={Math.min(8, Math.max(4, recips.length + 1))} className="txt ltr" placeholder={"billing@supplier.co.il\nStudio Name, hello@studio.com"} aria-invalid={tried && !emailOk} autoFocus />
              {tried && !emailOk ? <div className="err">{recips.length === 0 ? L("נדרש לפחות אימייל תקין אחד", "At least one valid email is required") : L(`אימייל לא תקין: ${bad.map((b) => b.email).join(", ")}`, `Invalid email: ${bad.map((b) => b.email).join(", ")}`)}</div>
                : <div className="hint">{L("שורה לכל נמען, בפורמט ״שם, אימייל״ או אימייל בלבד. כל ספק מקבל קישור אישי משלו.", "One recipient per line, as “Name, email” or just the email. Each supplier gets a personal link.")}{recips.length > 1 && ` · ${recips.length} ${L("נמענים", "recipients")}`}</div>}
            </label>
          ) : (
            <label className="block sm:max-w-md">
              <span className="lbl">{L("אימייל הספק · חובה", "Supplier email · required")}</span>
              <input type="email" value={v.emails} onChange={set("emails")} className="inp ltr" placeholder="billing@supplier.co.il" aria-invalid={tried && !emailOk} autoFocus data-testid="invite-email" />
              {tried && !emailOk && <div className="err">{L("נדרש אימייל תקין כדי לשלוח", "A valid email is required to send")}</div>}
            </label>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {recips.length <= 1 && <label className="block"><span className="lbl">{L("שם הספק או איש הקשר", "Supplier or contact name")}</span><input value={v.name} onChange={set("name")} className="inp" /></label>}
            {recips.length <= 1 && <label className="block"><span className="lbl">{L("ח.פ / ע.מ (לבדיקת כפילות)", "Company ID (duplicate check)")}</span><input value={v.legalId} onChange={set("legalId")} className="inp ltr" /></label>}
            <label className="block"><span className="lbl">{L("טלפון", "Phone")}</span><input value={v.phone} onChange={set("phone")} className="inp ltr" /></label>
            <label className="block"><span className="lbl">{L("קטגוריה", "Category")}</span><select value={v.category} onChange={set("category")} className="sel"><option value="">—</option>{CATEGORIES.map((c) => <option key={c[0]} value={c[0]}>{locale === "en" ? c[2] : c[1]}</option>)}</select></label>
            <label className="block"><span className="lbl">{L("מחלקה", "Department")}</span><select value={v.department} onChange={set("department")} className="sel"><option value="">—</option>{DEPARTMENTS.map((c) => <option key={c[0]} value={c[0]}>{locale === "en" ? c[2] : c[1]}</option>)}</select></label>
            <label className="block"><span className="lbl">{L("אחראי פנימי", "Internal owner")}</span><select value={v.ownerId} onChange={set("ownerId")} className="sel">{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span><select value={v.currency} onChange={set("currency")} className="sel"><option>ILS</option><option>USD</option><option>EUR</option></select></label>
            <label className="block"><span className="lbl">{L("תנאי תשלום", "Payment terms")}</span><select value={v.terms} onChange={set("terms")} className="sel">{["0", "15", "30", "45", "60", "90"].map((n) => <option key={n} value={n}>{termsL(n)}</option>)}</select></label>
          </div>
        </div>
      )}

      {step === DOCS && (
        <div className="card card-pad space-y-4">
          <div>
            <div className="mb-2 flex items-center gap-2"><h3 className="text-[15px]">{L("מסמכים נדרשים", "Required documents")}</h3><span className="pill pill-neutral">{L(`${docs.length} נבחרו`, `${docs.length} selected`)}</span></div>
            <div className="grid gap-2 sm:grid-cols-2">
              {ONB_DOCS.map((d) => (
                <label key={d} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[13.5px]">
                  <input type="checkbox" className="chk" checked={docs.includes(d)} onChange={(e) => setDocs((x) => (e.target.checked ? [...x, d] : x.filter((y) => y !== d)))} />{docL(d)}
                </label>
              ))}
            </div>
          </div>
          <div className="border-t border-line pt-4">
            <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" className="chk" checked={attach} disabled={!contracts.length} onChange={(e) => setAttach(e.target.checked)} /><span className="font-medium">{L("לצרף הסכם ספק לחתימה", "Attach a supplier agreement for signature")}</span></label>
            {attach && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <select value={contract} onChange={(e) => setContract(e.target.value)} className="sel w-auto min-w-[260px]">{contracts.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.code}</option>)}</select>
                <span className="text-[12.5px] text-ink-3">{L("הספק חותם דיגיטלית בסוף השאלון", "The supplier signs digitally at the end of the form")}</span>
              </div>
            )}
          </div>
          <div className="border-t border-line pt-4">
            <span className="lbl">{L("תוקף הקישור", "Link expiry")}</span>
            <div className="seg">{[7, 14, 30, 0].map((d) => <button key={d} type="button" aria-pressed={expiry === d} onClick={() => setExpiry(d)}>{expL(d)}</button>)}</div>
            <p className="hint mt-2">{L("תזכורות אוטומטיות יישלחו לספק ביום ה־3 וה־7 אם השאלון לא הושלם.", "Automatic reminders are sent on day 3 and day 7 if the form isn't completed.")}</p>
          </div>
        </div>
      )}

      {step === REVIEW && (
        <ActionForm action={sendInvitationsAction} onDone={(r) => setSent(((r.data as { sent?: Sent[] })?.sent) ?? [])}>
          {(st) => (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <input type="hidden" name="payload" value={payload} />
              <div className="card card-pad space-y-3">
                <h3 className="text-[15px]">{L("בדיקה לפני שליחה", "Review before sending")}</h3>
                {!st.ok && (st.data as { duplicates?: DupHit[] } | undefined)?.duplicates && <DupList dups={(st.data as { duplicates: DupHit[] }).duplicates} />}
                <dl className="kv">
                  <dt>{L("נמען", "Recipient")}</dt><dd>{recips.length > 1 ? L(`${recips.length} נמענים`, `${recips.length} recipients`) : v.name || recips[0]?.name || "—"}</dd>
                  <dt>{L("אימייל", "Email")}</dt><dd className="ltr">{recips.map((r) => r.email).join(", ") || "—"}</dd>
                  <dt>{L("שאלון", "Form")}</dt><dd>{form?.name ?? "—"}</dd>
                  <dt>{L("קטגוריה", "Category")}</dt><dd>{[v.category && catL(v.category), v.department && deptL(v.department)].filter(Boolean).join(" · ") || "—"}</dd>
                  <dt>{L("אחראי", "Owner")}</dt><dd>{owners.find((o) => o.id === v.ownerId)?.name ?? "—"}</dd>
                  <dt>{L("מטבע ותנאים", "Currency & terms")}</dt><dd>{v.currency} · {termsL(v.terms)}</dd>
                  <dt>{L("מסמכים", "Documents")}</dt><dd>{docs.length ? docs.map(docL).join(" · ") : "—"}</dd>
                  <dt>{L("הסכם לחתימה", "Agreement to sign")}</dt><dd>{attach ? contracts.find((c) => c.id === contract)?.name : L("ללא", "None")}</dd>
                  <dt>{L("תוקף קישור", "Link expiry")}</dt><dd>{expL(expiry)}</dd>
                </dl>
                {!emailOk && <div className="err">{L("חסר אימייל תקין — חזרו לשלב 1 כדי להשלים.", "No valid email — go back to step 1 to complete.")}</div>}
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" className="btn btn-ghost" onClick={() => setStep(DOCS)}>{L("חזרה", "Back")}</button>
                  <SubmitButton disabled={!emailOk || !tpl}>{recips.length > 1 ? L(`שליחת ${recips.length} הזמנות`, `Send ${recips.length} invitations`) : L("שליחת ההזמנה", "Send invitation")}</SubmitButton>
                </div>
              </div>
              <div className="card card-pad">
                <div className="kicker mb-3">{L("מה הספק יראה", "What the supplier will see")}</div>
                <div className="mx-auto max-w-sm overflow-hidden rounded-2xl border border-line bg-canvas">
                  <div className="h-1.5" style={{ background: org.brand }} />
                  <div className="p-4">
                    <div className="mb-3 flex items-center gap-2.5">
                      <span className="grid h-9 w-9 place-items-center rounded-lg text-[13px] font-semibold text-canvas" style={{ background: org.brand }}>{initials(org.name)}</span>
                      <span className="font-medium">{org.name}</span>
                    </div>
                    <p className="text-[13px] text-ink-2">{org.welcome || L("שמחים לעבוד איתכם. מילוי הפרטים לוקח כ־6 דקות, ואפשר לצאת ולחזור.", "We're glad to work with you. It takes about 6 minutes and you can come back later.")}</p>
                    {first && (
                      <>
                        <div className="mt-3 text-[12px] text-ink-3">{L(`שלב 1 מתוך ${form!.steps.length} · ${stepTitle(first, "he")}`, `Step 1 of ${form!.steps.length} · ${stepTitle(first, "en")}`)}</div>
                        <div className="mt-2 space-y-2">
                          {(first.fields ?? []).slice(0, 4).map((f) => (
                            <div key={f.key}>
                              <div className="mb-1 text-[12px] text-ink-2">{fieldLabel(f, locale)}{f.required && " *"}</div>
                              {f.options?.length ? <div className="inp flex items-center text-ink-3">{optLabel(f, f.options[0], locale)}</div> : <div className="inp" />}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                    <div className="mt-3 flex justify-end"><span className="btn btn-sm btn-primary pointer-events-none" style={{ background: org.brand, color: "var(--canvas)" }}>{L("המשך", "Continue")}</span></div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </ActionForm>
      )}

      {step < REVIEW && (
        <div className="flex justify-end gap-2">
          {step === 0 ? <Link href="/suppliers" className="btn btn-ghost">{L("ביטול", "Cancel")}</Link> : <button type="button" className="btn btn-ghost" onClick={() => setStep((s) => s - 1)}>{L("חזרה", "Back")}</button>}
          <button type="button" className="btn btn-primary" disabled={step === FORM && !tpl} onClick={next}>{L("המשך", "Continue")}</button>
        </div>
      )}
    </div>
  );
}
