"use client";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, FileDrop } from "@/components/ui/client";
import { monthNames } from "@/lib/format";
import { supplierUploadAction } from "./actions";

type P = { id: string; label: string; received: boolean; amount: number; month: string };

export function UploadForm({ token, open, supplierName, orgName, docType, intro, payments, preselect, month, year }: { token: string; open: boolean; supplierName: string; orgName: string; docType: string; intro: string; payments: P[]; preselect: string; month: string; year: string }) {
  const { L, locale } = useI18n();
  const [done, setDone] = useState<{ docNo: string; payment: string; period: string } | null>(null);
  const [round, setRound] = useState(0);
  const [pay, setPay] = useState(preselect);
  const sel = payments.find((p) => p.id === pay);
  const [m, setM] = useState(month);
  const [y, setY] = useState(year);
  const years = [new Date().getFullYear(), new Date().getFullYear() - 1].map(String);
  const names = monthNames(locale);

  if (done) {
    const [dy, dm] = done.period.split("-");
    return (
      <div className="card card-pad text-center">
        <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-ok-bg text-ok-ink">✓</div>
        <h1 className="text-[20px]">{L("המסמך התקבל", "Document received")}</h1>
        <p className="mt-2 text-[14px] text-ink-2">{L(`${docType} ${done.docNo} נרשמה${done.payment ? ` עבור התשלום ${done.payment}` : ""}, חודש ${names[Number(dm) - 1]} ${dy}. הנהלת החשבונות רואה אותה כבר עכשיו.`, `${docType} ${done.docNo} was recorded${done.payment ? ` for payment ${done.payment}` : ""}, ${names[Number(dm) - 1]} ${dy}. Accounting can see it right now.`)}</p>
        {open && <button type="button" className="btn mt-4" onClick={() => { setDone(null); setRound((r) => r + 1); setPay(payments.find((p) => !p.received && p.id !== pay)?.id ?? ""); }}>{L("העלאת מסמך נוסף", "Upload another document")}</button>}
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
              <label className="block"><span className="lbl">{L("מספר ספק", "Supplier number")} *</span><input name="supplierNo" className="inp ltr" autoComplete="off" placeholder="SUP-000000" aria-invalid={!!fe.supplierNo} />{fe.supplierNo ? <div className="err">{fe.supplierNo}</div> : <div className="hint">{L("המספר מופיע בראש מייל התשלום", "The number appears at the top of the payment email")}</div>}</label>
              {payments.length > 0 && (
                <label className="block"><span className="lbl">{L("עבור איזה תשלום", "For which payment")} *</span>
                  <select name="paymentId" className="sel" value={pay} onChange={(e) => { setPay(e.target.value); const p = payments.find((x) => x.id === e.target.value); if (p) { setY(p.month.slice(0, 4)); setM(p.month.slice(5)); } }} aria-invalid={!!fe.paymentId}>
                    <option value="">{L("בחירה…", "Choose…")}</option>
                    {payments.map((p) => <option key={p.id} value={p.id} disabled={p.received}>{p.label}</option>)}
                  </select>
                  {fe.paymentId && <div className="err">{fe.paymentId}</div>}
                </label>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("עבור חודש", "For month")}</span><select name="month" className="sel" value={m} onChange={(e) => setM(e.target.value)}>{names.map((n, i) => <option key={i} value={String(i + 1).padStart(2, "0")}>{n}</option>)}</select></label>
                <label className="block"><span className="lbl">{L("שנה", "Year")}</span><select name="year" className="sel" value={y} onChange={(e) => setY(e.target.value)}>{(years.includes(y) ? years : [y, ...years]).map((x) => <option key={x}>{x}</option>)}</select></label>
                {fe.month && <div className="err col-span-2">{fe.month}</div>}
              </div>
              <label className="block"><span className="lbl">{L(`מספר ${docType}`, `${docType} number`)} *</span><input name="docNo" className="inp ltr" inputMode="text" aria-invalid={!!fe.docNo} />{fe.docNo && <div className="err">{fe.docNo}</div>}</label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("תאריך הפקה", "Issue date")} *</span><input type="date" name="docDate" className="inp ltr" defaultValue={new Date().toISOString().slice(0, 10)} aria-invalid={!!fe.docDate} />{fe.docDate && <div className="err">{fe.docDate}</div>}</label>
                <label className="block"><span className="lbl">{L("סכום המסמך", "Document amount")} *</span><input name="amount" inputMode="decimal" className="inp num ltr" key={pay} defaultValue={sel ? String(sel.amount) : ""} aria-invalid={!!fe.amount} />{fe.amount && <div className="err">{fe.amount}</div>}</label>
              </div>
              <div><span className="lbl">{L(`צילום או קובץ של ${docType}`, `Photo or file of the ${docType.toLowerCase()}`)} *</span><FileDrop name="file" accept="application/pdf,image/png,image/jpeg" />{fe.file && <div className="err">{fe.file}</div>}</div>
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
