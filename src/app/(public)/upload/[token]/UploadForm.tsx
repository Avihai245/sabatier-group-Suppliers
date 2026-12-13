"use client";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, FileDrop } from "@/components/ui/client";
import { monthNames } from "@/lib/format";
import { supplierUploadAction } from "./actions";

type P = { id: string; label: string; received: boolean; amount: number; month: string };

export function UploadForm({ token, open, supplierName, orgName, docType, intro, payments, preselect, month, year }: { token: string; open: boolean; supplierName: string; orgName: string; docType: string; intro: string; payments: P[]; preselect: string; month: string; year: string }) {
  // month / year are shown, not chosen: they come from the payment (or the request) on the server
  const { L, locale } = useI18n();
  const [done, setDone] = useState<{ docNo: string; payment: string; period: string } | null>(null);
  const [round, setRound] = useState(0);
  const [pay, setPay] = useState(preselect);
  const sel = payments.find((p) => p.id === pay);
  const names = monthNames(locale);
  const [py, pm] = sel ? sel.month.split("-") : [year, month];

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
              {payments.length > 0 && (
                <label className="block"><span className="lbl">{L("עבור איזה תשלום", "For which payment")} *</span>
                  <select name="paymentId" className="sel h-11" value={pay} onChange={(e) => setPay(e.target.value)} aria-invalid={!!fe.paymentId}>
                    <option value="">{L("בחירה…", "Choose…")}</option>
                    {payments.map((p) => <option key={p.id} value={p.id} disabled={p.received}>{p.label}</option>)}
                  </select>
                  {fe.paymentId && <div className="err">{fe.paymentId}</div>}
                </label>
              )}
              <div className="text-[13px] text-ink-2">{L("עבור חודש החיוב", "For billing month")}: <span className="font-medium text-ink">{names[Number(pm) - 1]} {py}</span></div>
              <label className="block"><span className="lbl">{L(`מספר ${docType}`, `${docType} number`)} *</span><input name="docNo" className="inp ltr h-11" inputMode="text" aria-invalid={!!fe.docNo} />{fe.docNo && <div className="err">{fe.docNo}</div>}</label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("תאריך הפקה", "Issue date")} *</span><input type="date" name="docDate" className="inp ltr h-11" defaultValue={new Date().toISOString().slice(0, 10)} aria-invalid={!!fe.docDate} />{fe.docDate && <div className="err">{fe.docDate}</div>}</label>
                <label className="block"><span className="lbl">{L("סכום המסמך", "Document amount")} *</span><input name="amount" inputMode="decimal" className="inp num ltr h-11" key={pay} defaultValue={sel ? String(sel.amount) : ""} aria-invalid={!!fe.amount} />{fe.amount && <div className="err">{fe.amount}</div>}</label>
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
