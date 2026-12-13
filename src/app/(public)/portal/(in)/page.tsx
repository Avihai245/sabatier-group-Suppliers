import Link from "next/link";
import { ChevronLeft, ChevronRight, FilePlus2 } from "lucide-react";
import { db } from "@/lib/db";
import { money, date, termsLabel, monthLabel, daysBetween } from "@/lib/format";
import { Card, Kpi, StatusPill, Empty, Bar, ButtonLink, Notice } from "@/components/ui";
import { SUPPLIER_STATUS, OPEN_REQUEST, DOC_TYPES } from "@/lib/status";
import { portalCtx, budgetControlOn, ownerOf, orgName, docState, CERT_EXCLUDE, RECEIPT_TYPES } from "../_lib/ctx";
import { supplierCanFix } from "../_lib/pstatus";

export default async function PortalHome() {
  const { sup, org, L, locale, actor } = await portalCtx();
  const [payments, reqs, budgets, owner, sigs, docReqs, docs, pendingBank] = await Promise.all([
    db.payment.findMany({ where: { request: { supplierId: sup.id } }, include: { request: { select: { number: true, currency: true } } }, orderBy: { paidAt: "desc" } }),
    db.paymentRequest.findMany({ where: { supplierId: sup.id, status: { in: OPEN_REQUEST } }, orderBy: { createdAt: "desc" } }),
    db.supplierBudget.findMany({ where: { supplierId: sup.id, status: "open" }, orderBy: [{ month: "desc" }, { project: "asc" }] }),
    ownerOf(sup),
    db.signature.findMany({ where: { signerRole: "supplier", status: "pending", contract: { supplierId: sup.id, status: "pending_supplier" } }, include: { contract: true } }),
    db.documentRequest.findMany({ where: { supplierId: sup.id, status: "pending" }, orderBy: { createdAt: "desc" } }),
    db.document.findMany({ where: { supplierId: sup.id, type: { notIn: CERT_EXCLUDE } }, orderBy: { version: "desc" } }),
    db.bankAccount.findFirst({ where: { supplierId: sup.id, status: "pending" } }),
  ]);

  const paid = payments.filter((p) => p.status === "paid");
  const totalPaid = paid.reduce((s, p) => s + (p.currency === sup.currency ? p.amount : 0), 0);
  const last = paid[0];
  const openTotal = reqs.reduce((s, r) => s + (r.currency === sup.currency ? r.total : 0), 0);
  const changes = reqs.filter((r) => supplierCanFix(r)); // staff-entered requests go back to staff, not to the supplier
  // approved and not yet transferred: what is coming in, and the nearest expected date
  const coming = reqs.filter((r) => ["approved", "scheduled"].includes(r.status) && r.currency === sup.currency);
  const comingNet = coming.reduce((s, r) => s + Math.max(0, r.netAmount - r.paidAmount), 0);
  const nextDue = coming.map((r) => r.dueDate).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
  const missingReceipts = paid.filter((p) => p.receiptStatus === "missing");
  // the current version of each certificate type
  const latest = Object.values(docs.reduce<Record<string, (typeof docs)[number]>>((m, d) => { if (!m[d.type]) m[d.type] = d; return m; }, {}));
  const certIssues = latest.map((d) => ({ d, st: docState(d) })).filter((x) => x.st === "expired" || x.st === "expiring");
  const budgetOn = budgetControlOn(sup, org);
  const openBudgets = budgets.filter((b) => b.budget - b.used > 0); // a fully used budget is not open for submission
  const canSubmit = sup.status === "active" && (!budgetOn || openBudgets.length > 0);
  const ownerName = owner?.name ?? L("מנהל הספקים", "your vendor manager");
  const hour = new Date().getHours();
  const greet = hour < 12 ? L("בוקר טוב", "Good morning") : hour < 18 ? L("צהריים טובים", "Good afternoon") : L("ערב טוב", "Good evening");
  const Chevron = locale === "en" ? ChevronRight : ChevronLeft;

  // signed in: receipts go through the portal payment form, certificates through the documents page
  const docReqHref = (d: (typeof docReqs)[number]) => d.paymentId ? `/portal/payments#p-${d.paymentId}` : RECEIPT_TYPES.includes(d.type) && d.type !== "tax_invoice" ? "/portal/payments" : !CERT_EXCLUDE.includes(d.type) ? "/portal/documents" : `/upload/${d.token}`;
  type Item = { tone: "bad" | "warn" | "info"; text: string; href: string; cta: string };
  const items: Item[] = [
    ...changes.map((r) => ({ tone: "bad" as const, text: L(`נדרש תיקון בדרישה ${r.number} (חשבונית ${r.invoiceNumber})`, `Changes requested on ${r.number} (invoice ${r.invoiceNumber})`), href: `/portal/requests/${r.id}`, cta: L("לתיקון", "Fix") })),
    ...sigs.map((s) => ({ tone: "warn" as const, text: L(`חוזה ממתין לחתימתך: ${s.contract.title}`, `Contract awaiting your signature: ${s.contract.title}`), href: `/sign/${s.token}`, cta: L("לחתימה", "Sign") })),
    ...docReqs.map((d) => ({ tone: "info" as const, text: L(`החברה ביקשה ממך: ${DOC_TYPES[d.type]?.[0] ?? d.type}${d.period ? ` עבור ${monthLabel(d.period, locale)}` : ""}`, `The company requested: ${DOC_TYPES[d.type]?.[1] ?? d.type}${d.period ? ` for ${monthLabel(d.period, locale)}` : ""}`), href: docReqHref(d), cta: L("העלאה", "Upload") })),
    ...certIssues.map(({ d, st }) => ({ tone: st === "expired" ? ("bad" as const) : ("warn" as const), text: st === "expired" ? L(`${d.name} פג תוקף ב־${date(d.validUntil)}`, `${DOC_TYPES[d.type]?.[1] ?? d.name} expired on ${date(d.validUntil)}`) : L(`${d.name} יפוג בעוד ${daysBetween(new Date(), d.validUntil!)} ימים`, `${DOC_TYPES[d.type]?.[1] ?? d.name} expires in ${daysBetween(new Date(), d.validUntil!)} days`), href: "/portal/documents", cta: L("חידוש", "Renew") })),
    ...missingReceipts.map((p) => ({ tone: "warn" as const, text: L(`חסרה חשבונית מס / קבלה עבור תשלום ${p.number} (${money(p.amount, p.currency)})`, `Tax invoice / receipt missing for payment ${p.number} (${money(p.amount, p.currency)})`), href: `/portal/payments#p-${p.id}`, cta: L("העלאה", "Upload") })),
    ...(pendingBank ? [{ tone: "warn" as const, text: L("שינוי פרטי הבנק ממתין לאימות — התשלומים מושהים עד לאימות", "Bank change pending verification — payments are paused until verified"), href: "/portal/bank", cta: L("פרטים", "Details") }] : []),
  ];
  const toneCls = { bad: "bg-bad-bg text-bad-ink", warn: "bg-warn-bg text-warn-ink", info: "bg-accent-50 text-ink" };

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="kicker mb-1.5 flex flex-wrap items-center gap-2"><span className="ltr">{sup.number}</span><StatusPill map={SUPPLIER_STATUS} value={sup.status} locale={locale} /></div>
          <h1 className="text-[24px] leading-tight md:text-[28px]">{greet}, {actor.split(" ")[0]}</h1>
          <div className="mt-1 text-[13.5px] text-ink-2">{sup.name} · {L("ספק של", "Supplier of")} {orgName(org, locale)}</div>
        </div>
        {canSubmit && <div className="hidden md:block"><ButtonLink href="/portal/new" variant="primary" size="lg"><FilePlus2 size={16} strokeWidth={1.7} />{L("הגשת דרישת תשלום", "New payment request")}</ButtonLink></div>}
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={L("צפוי להיכנס", "Coming in")} value={money(comingNet, sup.currency)} tone={comingNet > 0 ? "ok" : undefined} sub={comingNet > 0 ? (nextDue ? L(`הקרוב עד ${date(nextDue)}`, `Next by ${date(nextDue)}`) : L("אושר לתשלום", "Approved for payment")) : L("אין כרגע תשלום מאושר", "Nothing approved right now")} href="/portal/requests?tab=open" />
        <Kpi label={L("דרישות פתוחות", "Open requests")} value={reqs.length} sub={reqs.length ? money(openTotal, sup.currency) : L("אין דרישות פתוחות", "No open requests")} href="/portal/requests" />
        <Kpi label={L("תשלום אחרון", "Last payment")} value={last ? money(last.amount, last.currency) : "—"} sub={last ? <><span className="num">{date(last.paidAt)}</span> · <span className="ltr inline-block whitespace-nowrap">{last.request.number}</span></> : L("עוד לא בוצעו תשלומים", "No payments yet")} href="/portal/payments" />
        <Kpi label={L("סה״כ שולם", "Total paid")} value={money(totalPaid, sup.currency)} sub={paid.length === 1 ? L("תשלום אחד", "1 payment") : `${paid.length} ${L("תשלומים", "payments")}`} href="/portal/payments" />
      </div>

      {canSubmit ? (
        <div className="md:hidden"><Link href="/portal/new" className="btn btn-primary btn-lg h-12 w-full"><FilePlus2 size={17} strokeWidth={1.7} />{L("הגשת דרישת תשלום", "New payment request")}</Link></div>
      ) : (
        <Notice tone="warn" title={L("לא ניתן להגיש דרישת תשלום כרגע", "You can't submit a payment request right now")}>
          {sup.status !== "active"
            ? L(`הספק אינו פעיל מול החברה. פנו ל${ownerName}.`, `Your supplier account is not active. Please contact ${ownerName}.`)
            : L(`אין תקציב פתוח עבורך החודש, ולכן לא ניתן להגיש דרישה. פנה/י ל${ownerName}.`, `There's no open budget for you this month, so a request can't be submitted. Please contact ${ownerName}.`)}
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card title={L("דורש טיפול", "Action items")} subtitle={items.length === 1 ? L("פריט אחד", "1 item") : items.length ? L(`${items.length} פריטים`, `${items.length} items`) : undefined} pad={!items.length ? false : true}>
          {items.length === 0 ? (
            <Empty tone="positive" title={L("הכל מסודר", "All clear")} body={L("אין פעולות שממתינות לך. נעדכן כאן ובמייל כשמשהו ישתנה.", "Nothing is waiting for you. We'll let you know here and by email when something changes.")} />
          ) : (
            <ul className="space-y-2">
              {items.map((a, i) => (
                <li key={i}>
                  <Link href={a.href} className={`flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-[13.5px] ${toneCls[a.tone]}`}>
                    <span className={`dot ${a.tone === "bad" ? "dot-cross" : "dot-hollow"}`} />
                    <span className="min-w-0 flex-1">{a.text}</span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-medium">{a.cta}<Chevron size={15} strokeWidth={1.7} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={L("מול החברה", "With the company")}>
          <dl className="kv">
            <dt>{L("סטטוס מול החברה", "Status")}</dt><dd><StatusPill map={SUPPLIER_STATUS} value={sup.status} locale={locale} /></dd>
            <dt>{L("מספר ספק", "Supplier no.")}</dt><dd><span className="ltr">{sup.number}</span></dd>
            <dt>{L("איש קשר בחברה", "Company contact")}</dt><dd>{owner ? <>{owner.name}<div className="ltr text-[12px] text-ink-3"><a href={`mailto:${owner.email}`} className="hover:text-ink">{owner.email}</a></div></> : "—"}</dd>
            <dt>{L("תנאי תשלום", "Payment terms")}</dt><dd>{termsLabel(sup.paymentTerms, locale)}</dd>
            <dt>{L("מטבע", "Currency")}</dt><dd><span className="ltr">{sup.currency}</span></dd>
          </dl>
        </Card>
      </div>

      <Card title={L("תקציבים פתוחים להגשה", "Budgets open for submission")} subtitle={budgetOn ? L("הגשה אפשרית עד יתרת התקציב של כל פרויקט", "You can submit up to each project's remaining budget") : undefined} pad={false}>
        {openBudgets.length === 0 ? (
          <Empty title={L("אין תקציבים פתוחים", "No open budgets")} body={budgetOn ? L(`כשייפתח עבורך תקציב הוא יופיע כאן. לשאלות: ${ownerName}.`, `When a budget is opened for you it will show here. Questions: ${ownerName}.`) : undefined} />
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {openBudgets.map((b) => {
              const pct = b.budget > 0 ? Math.round((b.used / b.budget) * 100) : 0;
              const left = Math.max(0, b.budget - b.used);
              return (
                <li key={b.id} className="px-5 py-3.5">
                  <div className="flex items-baseline gap-3">
                    <div className="min-w-0 flex-1 truncate font-medium">{b.project}</div>
                    <div className="num text-[14px] font-medium">{money(b.budget, sup.currency)}</div>
                  </div>
                  <div className="mt-2"><Bar value={pct} tone={b.used >= b.budget ? "bad" : undefined} /></div>
                  <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-[12.5px] text-ink-3">
                    <span>{monthLabel(b.month, locale)} · {L("הוגש", "Submitted")} <span className="num">{pct}%</span></span>
                    <span>{L("נותר להגשה", "Left to submit")} <span className={`num ${left <= 0 ? "text-bad-ink" : "text-ink"}`}>{money(left, sup.currency)}</span></span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
