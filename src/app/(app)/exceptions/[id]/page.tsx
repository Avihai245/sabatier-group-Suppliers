import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, can, sees, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, ago, dateTime, date, monthLabel, daysBetween } from "@/lib/format";
import { PageHeader, Card, StatusPill, Pill, KV, Notice, ButtonLink, Denied } from "@/components/ui";
import { EXCEPTION_TYPES, SEVERITY, REQUEST_STATUS, SUPPLIER_STATUS, DOC_STATUS, DOC_TYPES, pair } from "@/lib/status";
import { maskAccount, canMove } from "@/lib/payops";
import { parseFlags } from "@/lib/engine/validation";
import { autoCloseNote, TIMING_TYPES } from "@/lib/engine/exceptions";
import { ActionButton } from "@/components/ui/client";
import { ExceptionDecision, BankDecision, ReauthForm } from "../ExceptionsClient";
import { requestTaxDocAction } from "../../payments/actions";
import { requestDocAction } from "../../suppliers/[id]/actions";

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
  const decisionLabel: Record<string, string> = { approve_exception: L("אושר חריג", "Approved as exception"), return_to_supplier: L("הוחזר לתיקון", "Returned for changes"), cancel_request: L("הדרישה בוטלה", "Request cancelled"), verified: L("החשבון אומת", "Account verified"), rejected: L("השינוי נדחה", "Change rejected"), resolved: L("טופל", "Resolved"), auto_closed: L("נסגרה אוטומטית", "Closed automatically") };

  // the stored title is Hebrew; English mode shows the type and the entity it concerns
  const title = locale === "en" ? [pair(EXCEPTION_TYPES, ex.type, "en"), s?.name ?? client?.name].filter(Boolean).join(" · ") : ex.title;
  const header = (
    <PageHeader back={{ href: "/exceptions", label: L("חריגות", "Exceptions") }}
      kicker={<span className="flex flex-wrap items-center gap-2"><span className="ltr">{ex.number}</span><StatusPill map={SEVERITY} value={ex.severity} locale={locale} /><Pill tone="neutral">{pair(EXCEPTION_TYPES, ex.type, locale)}</Pill>{ex.status === "closed" && <Pill tone="ok" shape="solid">{L("סגורה", "Closed")}</Pill>}</span>}
      title={title}
      subtitle={<>{L("זוהה", "Detected")} {dateTime(ex.createdAt)} · {L("פתוח", "open")} {ago(ex.createdAt, locale)} · {L("אחראי", "owner")} {uname(ex.ownerId)}{ex.amount != null && <> · {L("חשיפה", "exposure")} <span className="num">{money(ex.amount, ex.currency)}</span></>}</>} />
  );
  const closedCard = ex.status === "closed" && (
    <Notice tone="ok" title={`${decisionLabel[ex.decision ?? ""] ?? ex.decision} · ${ex.decision === "auto_closed" ? L("מערכת", "System") : uname(ex.closedById)} · ${dateTime(ex.closedAt)}`}>{ex.decision === "auto_closed" ? autoCloseNote(ex.decisionNote, locale) : ex.decisionNote}</Notice>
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
    // fields of the new account that differ from the current one are marked on the new side
    const norm = (x: string | null | undefined) => (x ?? "").replace(/[\s\-./]/g, "").toLowerCase();
    const differs = (b: NonNullable<typeof nb>, k: "bank" | "branch" | "account" | "swift" | "holder") => {
      if (!cur || b.id === cur.id) return false;
      if (k === "bank") return norm(b.bankCode || b.bankName) !== norm(cur.bankCode || cur.bankName);
      if (k === "branch") return norm(b.branch) !== norm(cur.branch);
      if (k === "account") return norm(b.iban || b.accountNumber) !== norm(cur.iban || cur.accountNumber);
      if (k === "swift") return norm(b.swift) !== norm(cur.swift);
      const holder = (x: string) => norm(x.replace(/[״"׳']|בע.?מ|ltd|inc/gi, ""));
      return holder(b.holderName) !== holder(cur.holderName);
    };
    const anyDiff = !!nb && (["bank", "branch", "account", "swift", "holder"] as const).some((k) => differs(nb, k));
    const Mark = ({ on, children }: { on: boolean; children: React.ReactNode }) => (on
      ? <mark className="rounded bg-warn-bg px-1 text-warn-ink">{children}<span className="sr-only"> · {L("שונה מהחשבון הנוכחי", "differs from the current account")}</span></mark>
      : <>{children}</>);
    const Side = ({ b, title, tone }: { b: NonNullable<typeof nb>; title: string; tone: "cur" | "new" }) => (
      <div className={`rounded-xl border p-4 ${tone === "new" ? "border-accent-200 bg-accent-50" : "border-line"}`}>
        <div className="kicker mb-2">{title}</div>
        <div className="font-[family-name:var(--font-display)] text-[18px] font-medium"><Mark on={tone === "new" && differs(b, "bank")}>{b.bankName}{b.bankCode && <span className="ltr ms-1.5 text-ink-3">({b.bankCode})</span>}</Mark></div>
        <dl className="kv mt-2">
          <div className="contents"><dt>{L("סניף", "Branch")}</dt><dd className="ltr num"><Mark on={tone === "new" && differs(b, "branch")}>{b.branch ?? "—"}</Mark></dd></div>
          <div className="contents"><dt>{L("חשבון", "Account")}</dt><dd className="ltr num" dir="ltr"><Mark on={tone === "new" && differs(b, "account")}>{acc(b)}</Mark></dd></div>
          {(b.swift || (tone === "new" && differs(b, "swift"))) && <div className="contents"><dt>SWIFT</dt><dd className="ltr"><Mark on={tone === "new" && differs(b, "swift")}>{b.swift || "—"}</Mark></dd></div>}
          <div className="contents"><dt>{L("בעל החשבון", "Holder")}</dt><dd><Mark on={tone === "new" && differs(b, "holder")}>{b.holderName}</Mark></dd></div>
          <div className="contents"><dt>{tone === "new" ? L("הוזן ע״י", "Entered by") : L("אומת", "Verified")}</dt><dd>{tone === "new" ? `${b.enteredByName ?? (b.enteredBy === "supplier" ? L("הספק", "Supplier") : uname(b.enteredBy))} · ${dateTime(b.createdAt)}` : b.verifiedAt ? `${b.verifiedByName ?? "—"} · ${date(b.verifiedAt)}` : "—"}</dd></div>
          {tone === "new" && <div className="contents"><dt>{L("אישור בעלות", "Ownership doc")}</dt><dd>{b.documentId ? (showBank ? <a href={`/api/files/${b.documentId}`} target="_blank" rel="noreferrer" className="text-accent">{L("פתיחת המסמך", "Open document")}</a> : L("גלוי לכספים בלבד", "Finance only")) : <span className="text-bad-ink">{L("לא הועלה", "Not uploaded")}</span>}</dd></div>}
        </dl>
      </div>
    );
    return (
      <div className="space-y-5">
        {header}
        {closedCard}
        {!showBank && <Notice tone="info">{L("פרטי בנק מלאים גלויים לצוות הכספים בלבד.", "Full bank details are visible to finance only.")}</Notice>}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
          <div className="min-w-0 space-y-5">
            <Card title={L("השוואת חשבונות", "Account comparison")} subtitle={ex.detail ?? undefined}>
              <div className="grid gap-3 md:grid-cols-2">
                {cur ? <Side b={cur} title={L("חשבון נוכחי", "Current account")} tone="cur" /> : <div className="rounded-xl border border-dashed border-line p-4 text-[13px] text-ink-3">{L("אין חשבון קודם מאומת", "No previous verified account")}</div>}
                {nb && <Side b={nb} title={L("חשבון חדש", "New account")} tone="new" />}
              </div>
              {anyDiff && <div className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-3"><mark aria-hidden className="rounded bg-warn-bg px-1 text-warn-ink">{L("מסומן", "Marked")}</mark>{L("שדות שהשתנו לעומת החשבון הנוכחי", "fields that changed from the current account")}</div>}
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

  // who fixes a returned request: an internally entered one goes back to the person who entered it
  const internal = req?.source === "internal" && !!req.createdById;
  const options: { v: string; l: string; hint: string }[] = [];
  if (req) {
    options.push({ v: "approve_exception", l: L("אישור חריג", "Approve as exception"), hint: req.status === "exception" ? L("הדרישה חוזרת לשלב האישור שבו נעצרה", "The request returns to the approval stage where it stopped") : L("החריגה מתועדת והדרישה ממשיכה כרגיל", "The exception is documented and the request continues") });
    if (canMove(req.status, "changes")) options.push({ v: "return_to_supplier", l: L("החזרה לתיקון", "Return for changes"), hint: internal ? L(`הדרישה עוברת ל״הוחזר לתיקון״, האישורים מתבטלים ו${uname(req.createdById)}, שהזין/ה אותה, מקבל/ת הודעה`, `Request moves to "returned for changes", approvals are cancelled and ${uname(req.createdById)}, who entered it, is notified`) : L("הדרישה עוברת ל״הוחזר לתיקון״, האישורים מתבטלים והספק מקבל הודעה", "Request moves to \"returned for changes\", approvals are cancelled and the supplier notified") });
    if (canMove(req.status, "cancelled")) options.push({ v: "cancel_request", l: L("ביטול הדרישה", "Cancel the request"), hint: L("הדרישה מבוטלת, התקציב משתחרר והספק מקבל הודעה", "The request is cancelled, budget released and the supplier notified") });
  } else if (s?.email) options.push({ v: "return_to_supplier", l: L("פנייה לספק", "Ask the supplier"), hint: L("הודעה במייל ובפורטל עם הנימוק", "Email and portal message with the reason") });
  options.push({ v: "resolved", l: L("טופל — סגירה", "Resolved — close"), hint: L("הבעיה טופלה מחוץ למערכת או אינה רלוונטית עוד", "Handled outside the system or no longer relevant") });
  // a suspected duplicate is most often cancelled: that option comes first
  const isDup = ["duplicate_invoice", "duplicate_file"].includes(ex.type);
  if (isDup) options.sort((a, b) => (a.v === "cancel_request" ? -1 : b.v === "cancel_request" ? 1 : 0));

  // ── duplicate: the two requests side by side, looked up as they are now ──
  type Side = { id: string; number: string; invoiceNumber: string; total: number; currency: string; billingMonth: string; status: string; createdAt: Date };
  let other: Side | null = null;
  const fileOf = new Map<string, string>();
  if (isDup && req) {
    const ref = parseFlags(req.flags).find((f) => ["twin", "duplicate_invoice", "duplicate_file"].includes(f.code) && f.ref)?.ref;
    other = ref ? await db.paymentRequest.findFirst({ where: { id: ref, organizationId: O } }) : null;
    other ??= await db.paymentRequest.findFirst({
      where: { organizationId: O, supplierId: req.supplierId, id: { not: req.id }, status: { notIn: ["cancelled", "rejected", "draft"] }, OR: [{ total: req.total, billingMonth: req.billingMonth }, { invoiceNumber: req.invoiceNumber }, ...(req.fileHash ? [{ fileHash: req.fileHash }] : [])] },
      orderBy: { createdAt: "asc" },
    });
    const files = await db.document.findMany({ where: { organizationId: O, type: "invoice", paymentRequestId: { in: [req.id, other?.id ?? ""] } }, orderBy: { createdAt: "desc" }, select: { id: true, paymentRequestId: true } });
    for (const f of files) if (!fileOf.has(f.paymentRequestId!)) fileOf.set(f.paymentRequestId!, f.id);
  }
  const DupSide = ({ r, title: t, accent }: { r: Side; title: string; accent?: boolean }) => (
    <div className={`min-w-0 rounded-xl border p-4 ${accent ? "border-accent-200 bg-accent-50" : "border-line"}`}>
      <div className="kicker mb-2">{t}</div>
      <Link href={`/payments/${r.id}`} className="ltr font-medium hover:text-accent">{r.number}</Link>
      <dl className="kv mt-2">
        <div className="contents"><dt>{L("חשבונית", "Invoice")}</dt><dd className="ltr">{r.invoiceNumber}</dd></div>
        <div className="contents"><dt>{L("סכום", "Amount")}</dt><dd className="num">{money(r.total, r.currency)}</dd></div>
        <div className="contents"><dt>{L("חודש", "Month")}</dt><dd>{monthLabel(r.billingMonth, locale)}</dd></div>
        <div className="contents"><dt>{L("סטטוס", "Status")}</dt><dd><StatusPill map={REQUEST_STATUS} value={r.status} locale={locale} /></dd></div>
        <div className="contents"><dt>{L("הוגשה", "Submitted")}</dt><dd className="num">{date(r.createdAt)}</dd></div>
        <div className="contents"><dt>{L("קובץ", "File")}</dt><dd>{fileOf.get(r.id) ? <a href={`/api/files/${fileOf.get(r.id)}`} target="_blank" rel="noreferrer" className="text-accent">{L("פתיחת החשבונית", "Open invoice")}</a> : "—"}</dd></div>
      </dl>
    </div>
  );

  // ── overdue / approval deadline: the stored text is as detected; say where the request stands now ──
  const timing = TIMING_TYPES.includes(ex.type);
  let nowLine = "";
  if (timing && req) {
    if (req.status === "paid") nowLine = L(`· שולמה${req.paidAt ? ` ב־${date(req.paidAt)}` : ""}`, `· paid${req.paidAt ? ` on ${date(req.paidAt)}` : ""}`);
    else if (["cancelled", "rejected", "credited"].includes(req.status)) nowLine = L("· אין עוד מה להחליט בחריגה זו", "· nothing is left to decide here");
    else if (["manager", "finance", "submitted", "review"].includes(req.status)) {
      const st = await db.approvalStep.findFirst({ where: { requestId: req.id, decision: "pending" }, orderBy: { order: "asc" } });
      if (st) nowLine = L(`· ממתינה ל${st.approverName ?? "—"}`, `· waiting on ${st.approverName ?? "—"}`);
    }
    if (ex.type === "overdue" && req.dueDate && !["paid", "cancelled", "rejected", "credited"].includes(req.status)) {
      const late = Math.max(0, daysBetween(req.dueDate, new Date()));
      if (late > 0) nowLine += L(` · ${late === 1 ? "יום אחד" : `${late} ימים`} אחרי מועד התשלום`, ` · ${late === 1 ? "1 day" : `${late} days`} past the due date`);
    }
  }

  // ── missing document: ask the supplier for it (the same document-request actions used elsewhere) ──
  let docAsk: React.ReactNode = null;
  let docState: { name: string; status: string; until: Date | null }[] = [];
  if (ex.type === "missing_doc" && s && ex.status === "open") {
    const receipt = /קבלה|receipt/i.test(ex.title) && !!req;
    const docs = await db.document.findMany({ where: { supplierId: s.id, required: true }, orderBy: { createdAt: "desc" } });
    docState = docs.map((d) => ({ name: d.name, status: d.validUntil && d.validUntil < new Date() ? "expired" : d.status, until: d.validUntil }));
    const now = new Date();
    const lapsed = docs.find((d) => d.status === "expired" || (d.validUntil && d.validUntil < now));
    const need = s.entityType === "foreign" ? "w8" : "books";
    const type = lapsed?.type ?? (docs.some((d) => d.type === need) ? null : need);
    const label2 = L("בקשת מסמך מהספק", "Request the document from the supplier");
    if (receipt && req && (canEdit(ctx, "payments") || canEdit(ctx, "finance") || canEdit(ctx, "receipts")))
      docAsk = <ActionButton action={requestTaxDocAction} fields={{ id: req.id }} variant="primary">{label2}</ActionButton>;
    else if (!receipt && type && (canEdit(ctx, "suppliers") || canEdit(ctx, "receipts")))
      docAsk = <ActionButton action={requestDocAction} fields={{ id: s.id, type, note: ex.number }} variant="primary">{label2} · {pair(DOC_TYPES, type, locale)}</ActionButton>;
  }

  return (
    <div className="space-y-5">
      {header}
      {closedCard}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
        <div className="min-w-0 space-y-5">
          {isDup && req && (
            <Card title={L("השוואת הדרישות", "Compare the requests")} subtitle={L("הנתונים כפי שהם עכשיו", "As they are now")}>
              <div className="grid gap-3 md:grid-cols-2">
                <DupSide r={req} title={ex.type === "duplicate_file" ? L("הדרישה המקורית", "Original request") : L("הדרישה שסומנה", "Flagged request")} accent={ex.type !== "duplicate_file"} />
                {other ? <DupSide r={other} title={ex.type === "duplicate_file" ? L("דרישה נוספת עם אותו קובץ", "Another request with the same file") : L("הדרישה הדומה", "Similar request")} accent={ex.type === "duplicate_file"} />
                  : ex.type === "duplicate_file" ? (
                    <div className="min-w-0 rounded-xl border border-accent-200 bg-accent-50 p-4 text-[13px]">
                      <div className="kicker mb-2">{L("ניסיון ההגשה החוזרת", "Repeat submission attempt")}</div>
                      <dl className="kv">
                        <div className="contents"><dt>{L("מתי", "When")}</dt><dd className="num">{dateTime(ex.createdAt)}</dd></div>
                        <div className="contents"><dt>{L("סכום", "Amount")}</dt><dd className="num">{ex.amount != null ? money(ex.amount, ex.currency) : "—"}</dd></div>
                        <div className="contents"><dt>{L("קובץ", "File")}</dt><dd>{L("זהה לקובץ של", "Identical to the file of")} <span className="ltr">{req.number}</span></dd></div>
                        <div className="contents"><dt>{L("תוצאה", "Result")}</dt><dd>{L("ההגשה נחסמה — לא נוצרה דרישה", "Blocked — no request was created")}</dd></div>
                      </dl>
                    </div>
                  ) : <div className="rounded-xl border border-dashed border-line p-4 text-[13px] text-ink-3">{L("לא נמצאה כרגע דרישה דומה פתוחה — ייתכן שבוטלה.", "No similar open request found now — it may have been cancelled.")}</div>}
              </div>
            </Card>
          )}
          <Card title={L("פרטי החריגה", "Details")}>
            {timing && <div className="mb-1 text-[12.5px] text-ink-3">{L(`בעת הזיהוי · ${date(ex.createdAt)}`, `When detected · ${date(ex.createdAt)}`)}</div>}
            {(locale !== "en" || !ex.detail || !/[\u0590-\u05FF]/.test(ex.detail)) && <p className="text-[14px] leading-relaxed text-ink-2">{ex.detail ?? "—"}</p>}
            {timing && req && (
              <div className="mt-3 rounded-lg bg-fill px-3 py-2 text-[13px]">
                <span className="text-ink-3">{L("עכשיו", "Now")}:</span> <StatusPill map={REQUEST_STATUS} value={req.status} locale={locale} />
                <span className="text-ink-2"> {nowLine}</span>
              </div>
            )}
            {docState.length > 0 && (
              <div className="mt-3 border-t border-line pt-3 first:mt-0 first:border-t-0 first:pt-0">
                <div className="mb-1.5 text-[12.5px] text-ink-3">{L("מצב מסמכי החובה עכשיו", "Required documents now")}</div>
                <ul className="space-y-1 text-[13px]">{docState.map((d, i) => <li key={i} className="flex flex-wrap items-center gap-2">{d.name}<StatusPill map={DOC_STATUS} value={d.status} locale={locale} />{d.until && <span className="num text-ink-3">{date(d.until)}</span>}</li>)}</ul>
              </div>
            )}
            {docAsk && <div className="mt-3">{docAsk}</div>}
            {req && (
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 text-[13px] first:mt-0 first:border-t-0 first:pt-0 sm:grid-cols-4">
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
