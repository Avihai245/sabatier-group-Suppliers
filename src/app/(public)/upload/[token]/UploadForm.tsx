"use client";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, FileDrop } from "@/components/ui/client";
import { monthNames } from "@/lib/format";
import { AmountGap } from "../../portal/_components/AmountGap";
import { supplierUploadAction, readUploadFile } from "./actions";

type P = { id: string; label: string; received: boolean; amount: number; month: string; currency: string };

export function UploadForm({ token, open, supplierName, orgName, docType, intro, payments, preselect, month, year }: { token: string; open: boolean; supplierName: string; orgName: string; docType: string; intro: string; payments: P[]; preselect: string; month: string; year: string }) {
  // month / year are shown, not chosen: they come from the payment (or the request) on the server
  const { L, locale } = useI18n();
  const [done, setDone] = useState<{ docNo: string; payment: string; period: string } | null>(null);
  const [round, setRound] = useState(0);
  const [pay, setPay] = useState(preselect);
  const sel = payments.find((p) => p.id === pay);
  const names = monthNames(locale);
  const [py, pm] = sel ? sel.month.split("-") : [year, month];
  // number, date and amount: typed, or read from the chosen file (as in the portal); the amount defaults to the payment's gross
  const today = new Date().toISOString().slice(0, 10);
  const blank = (pid: string) => ({ docNo: "", docDate: today, amount: payments.find((p) => p.id === pid)?.amount.toString() ?? "" });
  const [v, setV] = useState(() => blank(preselect));
  const [auto, setAuto] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const set = (k: keyof typeof v, x: string) => { setV((p) => ({ ...p, [k]: x })); setAuto((a) => a.filter((y) => y !== k)); };
  const choosePay = (id: string) => {
    setPay(id);
    // a new payment brings its own amount, unless the amount was read from the file
    if (!auto.includes("amount")) setV((p) => ({ ...p, amount: payments.find((x) => x.id === id)?.amount.toString() ?? p.amount }));
  };

  async function onFile(f: File | null) {
    setReadNote(null);
    if (!f) return;
    setReading(true);
    const fd = new FormData(); fd.set("token", token); fd.set("file", f);
    const r = await readUploadFile(fd).catch(() => null);
    setReading(false);
    const d = r?.ok ? r.data : null;
    if (!d?.read) { setReadNote(L("לא זוהו פרטים מהקובץ — יש למלא ידנית", "No details could be read from the file. Please fill them in")); return; }
    const got: string[] = [];
    setV((p) => {
      const n = { ...p };
      if (d.docNo) { n.docNo = d.docNo; got.push("docNo"); }
      if (d.docDate) { n.docDate = d.docDate; got.push("docDate"); }
      if (d.amount) { n.amount = d.amount.toFixed(2); got.push("amount"); }
      return n;
    });
    setAuto(got);
    setReadNote(L("הפרטים זוהו מהקובץ — יש לוודא", "Details were read from the file. Please check them"));
  }
  const Tag = ({ k }: { k: string }) => (auto.includes(k) ? <span className="ms-1.5 inline-flex items-center gap-0.5 rounded bg-accent-100 px-1 text-[10.5px] font-normal text-accent"><Sparkles size={10} />{L("זוהה", "read")}</span> : null);

  if (done) {
    const [dy, dm] = done.period.split("-");
    return (
      <div className="card card-pad text-center">
        <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-ok-bg text-ok-ink">✓</div>
        <h1 className="text-[20px]">{L("המסמך התקבל", "Document received")}</h1>
        <p className="mt-2 text-[14px] text-ink-2">{L(`${docType} ${done.docNo} נרשמה${done.payment ? ` עבור התשלום ${done.payment}` : ""}, חודש ${names[Number(dm) - 1]} ${dy}. הנהלת החשבונות רואה אותה כבר עכשיו.`, `${docType} ${done.docNo} was recorded${done.payment ? ` for payment ${done.payment}` : ""}, ${names[Number(dm) - 1]} ${dy}. Accounting can see it right now.`)}</p>
        {open && <button type="button" className="btn mt-4" onClick={() => { const next = payments.find((p) => !p.received && p.id !== pay)?.id ?? ""; setDone(null); setRound((r) => r + 1); setPay(next); setV(blank(next)); setAuto([]); setReadNote(null); }}>{L("העלאת מסמך נוסף", "Upload another document")}</button>}
      </div>
    );
  }
  if (!open) {
    return (
      <div className="card card-pad text-center">
        <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-ok-bg text-ok-ink">✓</div>
        <h1 className="text-[20px]">{L("כל המסמכים התקבלו", "All documents received")}</h1>
        <p className="mt-2 text-ink-2">{L(`אין מסמכים פתוחים עבור ${supplierName}. תודה!`, `No open documents for ${supplierName}. Thank you!`)}</p>
      </div>
    );
  }
  return (
    <div className="card card-pad">
      <h1 className="text-[20px]">{L(`העלאת ${docType}`, `Upload ${docType.toLowerCase()}`)}</h1>
      <p className="mt-1.5 text-[13.5px] text-ink-2">{intro}</p>
      <ActionForm key={round} action={supplierUploadAction} onDone={(r) => r.data && setDone(r.data as { docNo: string; payment: string; period: string })} className="mt-5 space-y-4" successToast={false}>
        {(st) => {
          const fe = st.fieldErrors ?? {};
          return (
            <>
              <input type="hidden" name="token" value={token} />
              {payments.length > 0 && (
                <label className="block"><span className="lbl">{L("עבור איזה תשלום", "For which payment")} *</span>
                  <select name="paymentId" className="sel h-11" value={pay} onChange={(e) => choosePay(e.target.value)} aria-invalid={!!fe.paymentId}>
                    <option value="">{L("בחירה…", "Choose…")}</option>
                    {payments.map((p) => <option key={p.id} value={p.id} disabled={p.received}>{p.label}</option>)}
                  </select>
                  {fe.paymentId && <div className="err">{fe.paymentId}</div>}
                </label>
              )}
              <div className="text-[13px] text-ink-2">{L("עבור חודש החיוב", "For billing month")}: <span className="font-medium text-ink">{names[Number(pm) - 1]} {py}</span></div>
              <div><span className="lbl">{L(`צילום או קובץ של ${docType}`, `Photo or file of the ${docType.toLowerCase()}`)} *</span><FileDrop name="file" accept="application/pdf,image/png,image/jpeg" onFile={onFile} label={L("PDF מתוכנת החשבוניות ימולא אוטומטית · בצילום ממלאים ידנית", "A PDF from your invoicing software fills in automatically · for a photo, fill in by hand")} />{fe.file && <div className="err">{fe.file}</div>}
                {reading && <div className="mt-1.5 flex items-center gap-2 text-[13px] text-ink-2"><span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />{L("קורא את הקובץ…", "Reading the file…")}</div>}
                {readNote && <div className="hint">{readNote}</div>}
              </div>
              <label className="block"><span className="lbl">{L(`מספר ${docType}`, `${docType} number`)} *<Tag k="docNo" /></span><input name="docNo" className="inp ltr h-11" inputMode="text" maxLength={40} value={v.docNo} onChange={(e) => set("docNo", e.target.value)} aria-invalid={!!fe.docNo} />{fe.docNo && <div className="err">{fe.docNo}</div>}</label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("תאריך הפקה", "Issue date")} *<Tag k="docDate" /></span><input type="date" name="docDate" className="inp ltr h-11" value={v.docDate} onChange={(e) => set("docDate", e.target.value)} aria-invalid={!!fe.docDate} />{fe.docDate && <div className="err">{fe.docDate}</div>}</label>
                <label className="block"><span className="lbl">{L("סכום המסמך", "Document amount")} *<Tag k="amount" /></span><input name="amount" inputMode="decimal" className="inp num ltr h-11" value={v.amount} onChange={(e) => set("amount", e.target.value)} aria-invalid={!!fe.amount} />{fe.amount && <div className="err">{fe.amount}</div>}</label>
              </div>
              {sel && !fe.amount && <AmountGap amount={v.amount} gross={sel.amount} currency={sel.currency} />}
              {!st.ok && st.error && <div className="notice notice-bad">{st.error}</div>}
              <SubmitButton size="lg" className="w-full">{L("שליחת המסמך", "Send document")}</SubmitButton>
              <div className="text-center text-[12px] text-ink-3">{L(`נשלח אל ${orgName} · הקובץ מאוחסן מאובטח`, `Sent to ${orgName} · stored securely`)}</div>
            </>
          );
        }}
      </ActionForm>
    </div>
  );
}
