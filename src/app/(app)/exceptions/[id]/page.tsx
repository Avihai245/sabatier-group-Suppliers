import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, can, sees, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, ago, dateTime, date, monthLabel } from "@/lib/format";
import { PageHeader, Card, StatusPill, Pill, KV, Notice, ButtonLink, Denied } from "@/components/ui";
import { EXCEPTION_TYPES, SEVERITY, REQUEST_STATUS, SUPPLIER_STATUS, pair } from "@/lib/status";
import { maskAccount, canMove } from "@/lib/payops";
import { ExceptionDecision, BankDecision, ReauthForm } from "../ExceptionsClient";

export default async function ExceptionPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "exceptions")) return <Denied screen={L("חריגות", "Exceptions")} locale={locale} />;
  const { id } = await params;
  const O = ctx.org.id;
  const ex = await db.exception.findFirst({ where: { id, organizationId: O }, include: { supplier: { include: { bankAccounts: { orderBy: { createdAt: "desc" } }, contacts: true } } } });
  if (!ex) notFound();
  const [req, client, users, related] = await Promise.all([
    ex.requestId ? db.paymentRequest.findFirst({ where: { id: ex.requestId, organizationId: O } }) : Promise.resolve(null),
    ex.clientId ? db.client.findFirst({ where: { id: ex.clientId, organizationId: O } }) : Promise.resolve(null),
    db.user.findMany({ where: { organizationId: O }, select: { id: true, name: true } }),
    ex.supplierId ? db.exception.findMany({ where: { organizationId: O, supplierId: ex.supplierId, id: { not: ex.id } }, orderBy: { createdAt: "desc" }, take: 6 }) : Promise.resolve([]),
  ]);
  const uname = (x: string | null) => users.find((u) => u.id === x)?.name ?? "—";
  const editable = canEdit(ctx, "exceptions") && ex.status === "open";
  const s = ex.supplier;
  const isBank = ex.type === "bank_change" && !!ex.bankAccountId;
  const decisionLabel: Record<string, string> = { approve_exception: L("אושר חריג", "Approved as exception"), return_to_supplier: L("הוחזר לספק", "Returned to supplier"), cancel_request: L("הדרישה בוטלה", "Request cancelled"), verified: L("החשבון אומת", "Account verified"), rejected: L("השינוי נדחה", "Change rejected"), resolved: L("טופל", "Resolved") };

  const header = (
    <PageHeader back={{ href: "/exceptions", label: L("מרכז חריגות", "Exception center") }}
      kicker={<span className="flex flex-wrap items-center gap-2"><span className="ltr">{ex.number}</span><StatusPill map={SEVERITY} value={ex.severity} locale={locale} /><Pill tone="neutral">{pair(EXCEPTION_TYPES, ex.type, locale)}</Pill>{ex.status === "closed" && <Pill tone="ok" shape="solid">{L("סגורה", "Closed")}</Pill>}</span>}
      title={ex.title}
      subtitle={<>{L("זוהה", "Detected")} {dateTime(ex.createdAt)} · {L("פתוח", "open")} {ago(ex.createdAt, locale)} · {L("מטפל", "owner")} {uname(ex.ownerId)}{ex.amount != null && <> · {L("חשיפה", "exposure")} <span className="num">{money(ex.amount, ex.currency)}</span></>}</>} />
  );
  const closedCard = ex.status === "closed" && (
    <Notice tone="ok" title={`${decisionLabel[ex.decision ?? ""] ?? ex.decision} · ${uname(ex.closedById)} · ${dateTime(ex.closedAt)}`}>{ex.decisionNote}</Notice>
  );
  const links = (
    <Card title={L("ישויות מקושרות", "Linked records")}>
      <KV rows={[
        ...(s ? [[L("ספק", "Supplier"), <span key="s"><Link href={`/suppliers/${s.id}`} className="hover:text-accent">{s.name}</Link> · <span className="ltr text-ink-3">{s.number}</span> · <StatusPill map={SUPPLIER_STATUS} value={s.status} locale={locale} /></span>] as [string, React.ReactNode]] : []),
        ...(req ? [[L("דרישה", "Request"), <span key="r"><Link href={`/payments/${req.id}`} className="ltr hover:text-accent">{req.number}</Link> · <span className="num">{money(req.total, req.currency)}</span> · <StatusPill map={REQUEST_STATUS} value={req.status} locale={locale} /></span>] as [string, React.ReactNode]] : []),
        ...(client ? [[L("לקוח", "Client"), <Link key="c" href={`/clients/${client.id}`} className="hover:text-accent">{client.name} · <span className="ltr">{client.number}</span></Link>] as [string, React.ReactNode]] : []),
      ]} />
      {related.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-1.5 text-[12.5px] text-ink-3">{L("חריגות נוספות לספק", "Other exceptions for this supplier")}</div>
          <ul className="space-y-1">{related.map((r) => <li key={r.id} className="text-[13px]"><Link href={`/exceptions/${r.id}`} className="hover:text-accent">{r.title}</Link> <span className="text-ink-3">· {r.status === "open" ? L("פתוחה", "open") : L("סגורה", "closed")}</span></li>)}</ul>
        </div>
      )}
    </Card>
  );

  if (isBank && s) {
    const nb = s.bankAccounts.find((b) => b.id === ex.bankAccountId);
    const cur = s.bankAccounts.find((b) => b.status === "active" && b.id !== ex.bankAccountId) ?? s.bankAccounts.find((b) => b.status === "history" && b.id !== ex.bankAccountId);
    const showBank = sees(ctx, "bank");
    const acc = (b: { accountNumber: string; iban: string | null }) => (showBank ? b.iban || b.accountNumber : maskAccount(b.iban || b.accountNumber));
    const blockedOpen = await db.paymentRequest.findMany({ where: { supplierId: s.id, organizationId: O, status: { in: ["submitted", "manager", "finance", "approved", "scheduled", "hold", "exception"] } }, select: { total: true, currency: true, number: true } });
    const exposure = blockedOpen.reduce((a, r) => a + (r.currency === "USD" ? r.total * ctx.org.usdRate : r.total), 0);
    const contacts = [
      ...(s.phone ? [`${s.contactName ?? s.name} · ${s.phone}`] : []),
      ...s.contacts.filter((c) => c.phone).map((c) => `${c.name}${c.role ? ` (${c.role})` : ""} · ${c.phone}`),
    ];
    const enteredByMe = nb?.enteredBy === ctx.user.id;
    const mayVerify = can(ctx, "verifyBank");
    const authed = recentlyAuthed(ctx);
    const holderMismatch = nb && !nb.holderName.replace(/[״"׳'\s]|בע.?מ|ltd|inc/gi, "").includes(s.name.replace(/[״"׳'\s]|בע.?מ|ltd|inc/gi, "").slice(0, 6));
    const method = nb?.verifyMethod ? j<{ docOk?: boolean; phoneOk?: boolean; contact?: string }>(nb.verifyMethod, {}) : null;
    const Side = ({ b, title, tone }: { b: NonNullable<typeof nb>; title: string; tone: "cur" | "new" }) => (
      <div className={`rounded-xl border p-4 ${tone === "new" ? "border-accent-200 bg-accent-50" : "border-line"}`}>
        <div className="kicker mb-2">{title}</div>
        <div className="font-[family-name:var(--font-display)] text-[18px] font-medium">{b.bankName}{b.bankCode && <span className="ltr ms-1.5 text-ink-3">({b.bankCode})</span>}</div>
        <dl className="kv mt-2">
          <div className="contents"><dt>{L("סניף", "Branch")}</dt><dd className="ltr num">{b.branch ?? "—"}</dd></div>
          <div className="contents"><dt>{L("חשבון", "Account")}</dt><dd className="ltr num" dir="ltr">{acc(b)}</dd></div>
          {b.swift && <div className="contents"><dt>SWIFT</dt><dd className="ltr">{b.swift}</dd></div>}
          <div className="contents"><dt>{L("בעל החשבון", "Holder")}</dt><dd>{b.holderName}</dd></div>
          <div className="contents"><dt>{tone === "new" ? L("הוזן ע״י", "Entered by") : L("אומת", "Verified")}</dt><dd>{tone === "new" ? `${b.enteredByName ?? (b.enteredBy === "supplier" ? L("הספק", "Supplier") : uname(b.enteredBy))} · ${dateTime(b.createdAt)}` : b.verifiedAt ? `${b.verifiedByName ?? "—"} · ${date(b.verifiedAt)}` : "—"}</dd></div>
          {tone === "new" && <div className="contents"><dt>{L("אישור בעלות", "Ownership doc")}</dt><dd>{b.documentId ? (showBank ? <a href={`/api/files/${b.documentId}`} target="_blank" rel="noreferrer" className="text-accent">{L("פתיחת המסמך", "Open document")}</a> : L("גלוי לכספים בלבד", "Finance only")) : <span className="text-bad-ink">{L("לא הועלה", "Not uploaded")}</span>}</dd></div>}
        </dl>
      </div>
    );
    return (
      <div className="space-y-5">
        {header}
        {closedCard}
        {!showBank && <Notice tone="info">{L("פרטי בנק מלאים גלויים ל־Finance בלבד.", "Full bank details are visible to finance only.")}</Notice>}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
          <div className="min-w-0 space-y-5">
            <Card title={L("השוואת חשבונות", "Account comparison")} subtitle={ex.detail ?? undefined}>
              <div className="grid gap-3 md:grid-cols-2">
                {cur ? <Side b={cur} title={L("חשבון נוכחי", "Current account")} tone="cur" /> : <div className="rounded-xl border border-dashed border-line p-4 text-[13px] text-ink-3">{L("אין חשבון קודם מאומת", "No previous verified account")}</div>}
                {nb && <Side b={nb} title={L("חשבון חדש", "New account")} tone="new" />}
              </div>
              {nb && holderMismatch && <div className="mt-3 notice notice-warn">{L(`שם בעל החשבון (${nb.holderName}) שונה משם הספק (${s.name}) — נדרש אישור בעלות חשבון.`, `Account holder (${nb.holderName}) differs from the supplier name (${s.name}) — ownership document required.`)}</div>}
              {nb && nb.status !== "pending" && <div className="mt-3"><Pill tone={nb.status === "active" ? "ok" : "bad"} shape={nb.status === "active" ? "solid" : "cross"}>{nb.status === "active" ? L("אומת והופעל", "Verified & active") : nb.status === "rejected" ? L("נדחה", "Rejected") : nb.status}</Pill>{method && <span className="ms-2 text-[12.5px] text-ink-3">{method.contact}</span>}</div>}
            </Card>
            {blockedOpen.length > 0 && ex.status === "open" && <Notice tone="warn">{L(`${money(exposure)} ב־${blockedOpen.length} דרישות פתוחות לספק — התשלום חסום עד להשלמת האימות.`, `${money(exposure)} in ${blockedOpen.length} open requests — payment is blocked until verified.`)} <span className="ltr text-ink-3">{blockedOpen.map((r) => r.number).join(", ")}</span></Notice>}
            {links}
          </div>
          <div className="min-w-0 space-y-5">
            <Card title={L("אימות נדרש", "Verification required")} subtitle={L("בקרה כפולה: הזנה ואימות על ידי שני אנשים שונים", "Dual control: entry and verification by two different people")}>
              {ex.status !== "open" ? <div className="text-[13px] text-ink-2">{L("ההחלטה התקבלה ותועדה.", "The decision was made and recorded.")}</div>
                : !editable || !mayVerify ? <Notice tone="info">{L("אימות שינוי בנק דורש הרשאת ״אימות בנק״ (מנהל/ת כספים).", "Verifying a bank change requires the \"verify bank\" permission (finance manager).")}</Notice>
                  : enteredByMe ? <Notice tone="bad">{L("הזנת את פרטי החשבון בעצמך — אימות חייב להתבצע על ידי אדם אחר.", "You entered these account details — verification must be done by someone else.")}</Notice>
                    : !authed ? <ReauthForm />
                      : <BankDecision id={ex.id} contacts={contacts} blockedReason={null} />}
            </Card>
          </div>
        </div>
      </div>
    );
  }

  const options: { v: string; l: string; hint: string }[] = [];
  if (req) {
    options.push({ v: "approve_exception", l: L("אישור חריג", "Approve as exception"), hint: req.status === "exception" ? L("הדרישה חוזרת לשלב האישור שבו נעצרה", "The request returns to the approval stage where it stopped") : L("החריגה מתועדת והדרישה ממשיכה כרגיל", "The exception is documented and the request continues") });
    if (canMove(req.status, "changes")) options.push({ v: "return_to_supplier", l: L("החזרה לספק", "Return to supplier"), hint: L("הדרישה עוברת ל״הוחזר לתיקון״, האישורים מתבטלים והספק מקבל הודעה", "Request moves to \"changes requested\", approvals are cancelled and the supplier notified") });
    if (canMove(req.status, "cancelled")) options.push({ v: "cancel_request", l: L("ביטול הדרישה", "Cancel the request"), hint: L("הדרישה מבוטלת, התקציב משתחרר והספק מקבל הודעה", "The request is cancelled, budget released and the supplier notified") });
  } else if (s?.email) options.push({ v: "return_to_supplier", l: L("פנייה לספק", "Ask the supplier"), hint: L("הודעה במייל ובפורטל עם הנימוק", "Email and portal message with the reason") });
  options.push({ v: "resolved", l: L("טופל — סגירה", "Resolved — close"), hint: L("הבעיה טופלה מחוץ למערכת או אינה רלוונטית עוד", "Handled outside the system or no longer relevant") });

  return (
    <div className="space-y-5">
      {header}
      {closedCard}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
        <div className="min-w-0 space-y-5">
          <Card title={L("פרטי החריגה", "Details")}>
            <p className="text-[14px] leading-relaxed text-ink-2">{ex.detail ?? "—"}</p>
            {req && (
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 text-[13px] sm:grid-cols-4">
                <div><div className="text-ink-3">{L("חשבונית", "Invoice")}</div><div className="ltr mt-0.5">{req.invoiceNumber}</div></div>
                <div><div className="text-ink-3">{L("חודש", "Month")}</div><div className="mt-0.5">{monthLabel(req.billingMonth, locale)}</div></div>
                <div><div className="text-ink-3">{L("סכום", "Amount")}</div><div className="num mt-0.5">{money(req.total, req.currency)}</div></div>
                <div><div className="text-ink-3">{L("מועד תשלום", "Due")}</div><div className="num mt-0.5">{date(req.dueDate)}</div></div>
              </div>
            )}
            {req && <div className="mt-3"><ButtonLink href={`/payments/${req.id}`} size="sm">{L("פתיחת הדרישה במסך ההחלטה", "Open the request decision screen")}</ButtonLink></div>}
          </Card>
          {links}
        </div>
        <div className="min-w-0 space-y-5">
          <Card title={L("החלטה", "Decision")}>
            {ex.status !== "open" ? <div className="text-[13px] text-ink-2">{L("ההחלטה התקבלה ותועדה.", "The decision was made and recorded.")}</div>
              : editable ? <ExceptionDecision id={ex.id} options={options} /> : <Notice tone="info">{L("צפייה בלבד — אין הרשאת עריכה לחריגות.", "View only — no edit access to exceptions.")}</Notice>}
          </Card>
        </div>
      </div>
    </div>
  );
}
