import { db } from "@/lib/db";
import { date } from "@/lib/format";
import { PageHeader, Card, StatusPill, Notice, Empty, KV } from "@/components/ui";
import { BANK_STATUS } from "@/lib/status";
import { portalCtx, mask, hasBankGrant } from "../../_lib/ctx";
import { BankChange } from "./BankChange";

export default async function PortalBank() {
  const { sup, L, locale, actorEmail } = await portalCtx();
  const accounts = await db.bankAccount.findMany({ where: { supplierId: sup.id }, orderBy: { createdAt: "desc" } });
  const active = accounts.find((a) => a.status === "active");
  const pending = accounts.find((a) => a.status === "pending");
  const history = accounts.filter((a) => a !== active && a !== pending);
  const grant = await hasBankGrant(sup.id);
  const emailMasked = actorEmail ? actorEmail.replace(/^(.{2})[^@]*/, "$1•••") : "";
  const row = (a: (typeof accounts)[number]) => `${a.bankName}${a.bankCode ? ` (${a.bankCode})` : ""}${a.branch ? ` · ${L("סניף", "branch")} ${a.branch}` : ""}`;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader kicker={L("פורטל ספקים", "Supplier portal")} title={L("פרטי בנק", "Bank details")} subtitle={L("התשלומים מועברים לחשבון המאומת בלבד. שינוי מחייב אימות זהות ואימות של החברה — עד לאימות לא יבוצעו תשלומים.", "Payments go to the verified account only. A change needs identity re-verification and company verification. No payments are made until it is verified.")} />
      {pending && (
        <Notice tone="warn" title={L("שינוי פרטי בנק ממתין לאימות — עד לאימות לא יבוצעו תשלומים", "Bank change pending verification. No payments until it is verified")}>
          {L("החשבון החדש", "The new account")} (<span className="ltr inline-block num">{mask(pending.accountNumber)}</span>) {L("נבדק על ידי צוות הכספים, כולל אימות טלפוני. עד לאימות לא יבוצעו תשלומים.", "is being verified by the finance team, including a phone check. No payments are made until then.")}
        </Notice>
      )}
      <Card title={L("החשבון הפעיל", "Active account")}>
        {active ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2"><span className="text-[15px] font-medium">{row(active)}</span><StatusPill map={BANK_STATUS} value="active" locale={locale} /></div>
            <KV rows={[
              [L("מספר חשבון", "Account number"), <span key="a" className="ltr num">{mask(active.accountNumber)}</span>],
              ...(active.iban ? [[L("IBAN", "IBAN"), <span key="i" className="ltr num">{mask(active.iban)}</span>] as [string, React.ReactNode]] : []),
              [L("בעל החשבון", "Account holder"), active.holderName],
              [L("אומת", "Verified"), <span key="v"><span className="num">{date(active.verifiedAt)}</span>{active.verifiedByName ? ` · ${active.verifiedByName}` : ""}</span>],
            ]} />
          </div>
        ) : <Empty title={L("אין חשבון מאומת", "No verified account")} body={L("עד שיאומת חשבון בנק לא ניתן לבצע תשלומים.", "Payments can't be made until a bank account is verified.")} />}
      </Card>
      {pending ? (
        <Card title={L("בקשת שינוי ממתינה", "Pending change request")}>
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{row(pending)}</span><span className="ltr num">{mask(pending.accountNumber)}</span><StatusPill map={BANK_STATUS} value="pending" locale={locale} /></div>
          <div className="mt-1 text-[12.5px] text-ink-3">{L("הוגשה", "Submitted")} <span className="num">{date(pending.createdAt)}</span>{pending.enteredByName ? ` · ${pending.enteredByName}` : ""} · <span className="ltr">{pending.code}</span></div>
        </Card>
      ) : (
        <Card title={L("שינוי פרטי בנק", "Change bank details")} subtitle={L("לאבטחתכם: קוד אימות חדש נשלח למייל לפני כל שינוי", "For your security: a fresh code is emailed before every change")}>
          <BankChange initialStep={grant ? "form" : "start"} emailMasked={emailMasked} foreign={sup.entityType === "foreign" || sup.currency === "USD"} supplierName={sup.name} />
        </Card>
      )}
      {history.length > 0 && (
        <Card title={L("היסטוריה", "History")} pad={false}>
          <ul className="divide-y divide-[var(--line)]">
            {history.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[13px]">
                <span className="min-w-0 flex-1">{row(a)} · <span className="ltr num">{mask(a.accountNumber)}</span></span>
                <span className="num text-ink-3">{date(a.createdAt)}</span>
                <StatusPill map={BANK_STATUS} value={a.status} locale={locale} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
