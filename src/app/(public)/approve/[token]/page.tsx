import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, date, ago } from "@/lib/format";
import { deptLabel } from "@/lib/status";
import { parseFlags } from "@/lib/engine/validation";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { resolveToken } from "./lib";
import { EmailDecision } from "./EmailDecision";

export const metadata = { title: "Payrail · אישור מהיר" };

export default async function ApproveFromEmail({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string; n?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const { L, locale } = await getI18n();
  const t = await resolveToken(token);
  const org = t.state !== "invalid" ? t.r.organization : await db.organization.findFirst();

  const shell = (body: React.ReactNode) => (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col px-4 py-8">
      <header className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-[10px] font-[family-name:var(--font-display)] text-[15px] font-semibold text-white" style={{ background: org?.brandColor ?? "var(--accent-solid)" }}>{(org?.name ?? "P").slice(0, 1)}</div>
        <div className="min-w-0 flex-1"><div className="font-medium">{locale === "en" ? org?.nameEn || org?.name : org?.name}</div><div className="text-[12px] text-ink-3">Payrail · {L("אישור מהיר מהמייל", "Quick approval from email")}</div></div>
        <LangSwitch />
      </header>
      {body}
      <div className="mt-6 text-center text-[12px] text-ink-3">{L("קישור חד־פעמי ואישי. ההחלטה נרשמת ביומן הביקורת בשמך.", "Personal one-time link. Your decision is recorded in the audit log under your name.")}</div>
    </div>
  );

  if (sp.done) {
    const msg = { approved: L("הדרישה אושרה לתשלום", "Request approved for payment"), next: L("אושר · הועבר לשלב הבא", "Approved · forwarded to the next step"), rejected: L("הדרישה נדחתה", "Request rejected"), changes: L("הדרישה הוחזרה לתיקון", "Request returned for changes") }[sp.done] ?? L("ההחלטה נרשמה", "Decision recorded");
    return shell(
      <div className="card card-pad text-center">
        <div className={`mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full ${sp.done === "rejected" ? "bg-bad-bg text-bad-ink" : "bg-ok-bg text-ok-ink"}`}>{sp.done === "rejected" ? "✕" : "✓"}</div>
        <h1 className="text-[20px]">{msg}</h1>
        <p className="mt-2 text-ink-2"><span className="ltr">{sp.n}</span> · {L("הקישור נוצל ואינו תקף עוד.", "The link has been used and is no longer valid.")}</p>
        <a className="btn mt-4" href="/login">{L("כניסה למערכת", "Sign in")}</a>
      </div>,
    );
  }
  if (t.state !== "ok") {
    const m = {
      invalid: [L("הקישור אינו תקף", "This link is not valid"), L("ייתכן שכבר נעשה בו שימוש, או שהשרשרת חושבה מחדש. היכנסו למערכת כדי לראות את התור.", "It may have been used already, or the chain was recomputed. Sign in to see your queue.")],
      used: [L("הקישור כבר נוצל", "This link was already used"), L(`ההחלטה על ${t.state === "used" ? t.r.number : ""} כבר התקבלה.`, `A decision on ${t.state === "used" ? t.r.number : ""} was already made.`)],
      expired: [L("פג תוקף הקישור", "This link has expired"), L("קישורי אישור תקפים 30 יום. היכנסו למערכת כדי לאשר.", "Approval links are valid for 30 days. Sign in to approve.")],
      notyet: [L("עוד לא תורך", "Not your turn yet"), L("שלב קודם בשרשרת עדיין ממתין. תקבלו הודעה כשהדרישה תגיע אליכם.", "An earlier step is still pending. You'll be notified when it reaches you.")],
    }[t.state];
    return shell(
      <div className="card card-pad text-center">
        <h1 className="text-[20px]">{m[0]}</h1>
        <p className="mt-2 text-ink-2">{m[1]}</p>
        <a className="btn mt-4" href="/login">{L("כניסה למערכת", "Sign in")}</a>
      </div>,
    );
  }

  const r = t.r;
  const flags = parseFlags(r.flags);
  const hasInvoice = await db.document.count({ where: { paymentRequestId: r.id, type: "invoice" } });
  return shell(
    <div className="space-y-4">
      <div className="card card-pad">
        <div className="text-[12.5px] text-ink-3">{L("ממתין לאישורך", "Awaiting your approval")} · {t.step.approverName}</div>
        <div className="num mt-1 text-[30px] font-semibold font-[family-name:var(--font-display)]">{money(r.total, r.currency)}</div>
        <div className="mt-1 font-medium">{r.supplier.name}</div>
        <dl className="kv mt-4">
          <div className="contents"><dt>{L("דרישה", "Request")}</dt><dd className="ltr">{r.number}</dd></div>
          <div className="contents"><dt>{L("חשבונית", "Invoice")}</dt><dd className="ltr">{r.invoiceNumber}</dd></div>
          <div className="contents"><dt>{L("חודש חיוב", "Billing month")}</dt><dd>{monthLabel(r.billingMonth, locale)}</dd></div>
          <div className="contents"><dt>{L("מחלקה", "Department")}</dt><dd>{deptLabel(r.department, locale)}</dd></div>
          <div className="contents"><dt>{L("תיאור", "Description")}</dt><dd>{r.description ?? "—"}</dd></div>
          <div className="contents"><dt>{L("הוגשה", "Submitted")}</dt><dd>{ago(r.submittedAt, locale)}</dd></div>
          <div className="contents"><dt>{L("מועד תשלום", "Due date")}</dt><dd className="num">{date(r.dueDate)}</dd></div>
        </dl>
        {flags.length > 0 && (
          <ul className="mt-4 space-y-1">{flags.map((f, i) => <li key={i} className={`flex items-center gap-2 text-[13px] ${f.severity === "block" ? "text-bad-ink" : "text-warn-ink"}`}><span className={`dot ${f.severity === "block" ? "dot-cross" : "dot-hollow"}`} />{locale === "en" ? f.en : f.he}</li>)}</ul>
        )}
        {hasInvoice > 0 && <a className="btn btn-sm mt-4" href={`/approve/${token}/invoice`} target="_blank" rel="noreferrer">{L("צפייה בחשבונית", "View invoice")}</a>}
      </div>
      <EmailDecision token={token} blocked={flags.some((f) => f.severity === "block")} />
    </div>,
  );
}
