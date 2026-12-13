import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, can, sees } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, date, dateTime, ago, termsLabel, initials, num, ym, addMonths, daysBetween } from "@/lib/format";
import { PageHeader, Card, Pill, StatusPill, KV, Notice, Avatar, ButtonLink, Denied, Empty } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { REQUEST_STATUS, EXCEPTION_TYPES, SEVERITY, BANK_STATUS, deptLabel, label, pair } from "@/lib/status";
import { validateRequest, paymentBlockers, parseFlags, hasBlock, type Flag } from "@/lib/engine/validation";
import { ROLE_LABELS, type Role } from "@/lib/perms";
import { plural } from "@/lib/plural";
import { mayDecideStep, returnTarget } from "@/lib/engine/approval";
import { canMove, remainingOf, maskAccount } from "@/lib/payops";
import { ApproveForm, ReasonDecision, OverrideForm, ReasonAction, Thread, MobileDecisionBar, ResubmitInternalForm } from "./RequestClient";
import { remindAction, cancelAction, holdAction, unholdAction, requestTaxDocAction, applyCreditAction, retryAction } from "../actions";
import { PayButton, FailButton } from "../../finance/PayButtons";

const SYSTEM_AUTHOR = "מערכת · System";

const CONSUMING = ["submitted", "review", "manager", "finance", "approved", "scheduled", "paid", "hold", "exception", "failed"];
/** Closed requests: their checks are history (as they were at submission), not a live verdict. */
const CLOSED = ["paid", "rejected", "cancelled", "credited"];

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "payments") && !canView(ctx, "approvals")) return <Denied screen={L("דרישות תשלום", "Payment requests")} locale={locale} />;
  const { id } = await params;
  const O = ctx.org.id;
  const r = await db.paymentRequest.findFirst({
    where: { id, organizationId: O },
    include: { supplier: { include: { bankAccounts: true } }, steps: { orderBy: { order: "asc" } }, payments: { orderBy: { createdAt: "asc" }, include: { batch: true } } },
  });
  if (!r) notFound();
  const s = r.supplier;
  const rate = ctx.org.usdRate;
  const ilsOf = (x: { total: number; currency: string }) => (x.currency === "USD" ? x.total * rate : x.total);
  const since6 = new Date(); since6.setMonth(since6.getMonth() - 6);

  const [docs, messages, openEx, hist, budget, credits, users, docReqs] = await Promise.all([
    db.document.findMany({ where: { organizationId: O, paymentRequestId: r.id }, orderBy: { createdAt: "desc" } }),
    db.message.findMany({ where: { organizationId: O, entityType: "request", entityId: r.id }, orderBy: { createdAt: "asc" } }),
    db.exception.findMany({ where: { organizationId: O, status: "open", OR: [{ requestId: r.id }, { supplierId: s.id }] }, orderBy: { createdAt: "asc" } }),
    db.paymentRequest.findMany({ where: { organizationId: O, supplierId: s.id, id: { not: r.id }, kind: "invoice" }, select: { id: true, total: true, currency: true, status: true, createdAt: true, submittedAt: true, approvedAt: true, paidAmount: true, paidAt: true } }),
    r.budgetId ? db.supplierBudget.findUnique({ where: { id: r.budgetId } }) : Promise.resolve(null),
    r.kind === "invoice" ? db.paymentRequest.findMany({ where: { organizationId: O, supplierId: s.id, kind: "credit", status: { in: ["approved", "manager", "finance", "submitted"] } }, orderBy: { createdAt: "desc" } }) : Promise.resolve([]),
    db.user.findMany({ where: { organizationId: O }, select: { id: true, name: true, role: true } }),
    db.documentRequest.findMany({ where: { organizationId: O, supplierId: s.id, status: "pending", OR: [{ paymentId: { in: r.payments.map((p) => p.id) } }, { note: { contains: r.number } }] } }),
  ]);

  // ── live checks (re-run validation, excluding this request) ──
  let live: Flag[] = await validateRequest({ orgId: O, supplierId: s.id, invoiceNumber: r.invoiceNumber, billingMonth: r.billingMonth, amountBeforeVat: r.amountBeforeVat, vatAmount: r.vatAmount, total: r.total, currency: r.currency, fileHash: r.fileHash, budgetId: null, excludeRequestId: r.id });
  live = live.filter((f) => !f.code.startsWith("budget"));
  if (budget) {
    const rest = budget.budget - budget.used + (CONSUMING.includes(r.status) ? r.amountBeforeVat : 0);
    if (budget.status !== "open") live.push({ code: "budget_invalid", severity: "warn", he: "התקציב נסגר מאז ההגשה", en: "The budget was closed since submission" });
    else if (r.amountBeforeVat > rest + 0.5) live.push({ code: "budget_over", severity: "block", he: `הסכום עובר את יתרת התקציב (${num(rest)})`, en: `Amount exceeds the remaining budget (${num(rest)})` });
  }
  const blockers = await paymentBlockers(r.id);
  const stored = parseFlags(r.flags);
  // blocking = flags stored at submission + checks that fail now (supplier on hold, document expired, contract lapsed…)
  const liveBlocks = live.filter((f) => f.severity === "block" && !f.code.startsWith("budget") && !stored.some((x) => x.code === f.code));
  const blocked = hasBlock(stored) || liveBlocks.length > 0;
  const has = (...codes: string[]) => live.find((f) => codes.includes(f.code));
  const checks: { key: string; label: string; flag?: Flag }[] = [
    { key: "supplier", label: L("ספק פעיל", "Supplier active"), flag: has("supplier_inactive") },
    { key: "dup", label: L("מספר חשבונית ייחודי לספק", "Invoice number unique for supplier"), flag: has("duplicate_invoice") },
    { key: "file", label: L("הקובץ לא הוגש בעבר", "File not submitted before"), flag: has("duplicate_file") },
    { key: "docs", label: L("מסמכי חובה בתוקף", "Required documents valid"), flag: has("doc_expired", "doc_missing") },
    { key: "contract", label: L("חוזה חתום ובתוקף", "Signed, valid contract"), flag: has("contract") },
    { key: "bank", label: L("חשבון בנק מאומת", "Verified bank account"), flag: has("bank_missing", "bank_pending") },
    { key: "month", label: L("חודש חשבונאי פתוח", "Accounting month open"), flag: has("locked_month") },
    { key: "math", label: L("סה״כ ומע״מ תואמים", "Total and VAT consistent"), flag: has("total_mismatch", "vat_rate") },
    { key: "avg", label: L("סכום ביחס לממוצע 6 חודשים", "Amount vs 6-month average"), flag: has("above_avg") },
    { key: "bankRecent", label: L("ללא שינוי בנק ב־30 יום", "No bank change in 30 days"), flag: has("bank_recent") },
    { key: "twin", label: L("אין דרישה זהה (סכום וחודש)", "No identical request (amount & month)"), flag: has("twin") },
    ...(budget ? [{ key: "budget", label: L("בתוך התקציב המאושר", "Within the approved budget"), flag: has("budget_over", "budget_invalid") }] : []),
  ];
  const passed = checks.filter((c) => !c.flag).length;

  // ── supplier stats & narrative ──
  const live6 = hist.filter((h) => h.createdAt >= since6 && !["cancelled", "rejected", "draft"].includes(h.status));
  const avg6 = live6.length ? live6.reduce((a, h) => a + ilsOf(h), 0) / live6.length : null;
  const paidTotal = hist.filter((h) => h.status === "paid").reduce((a, h) => a + (h.currency === "USD" ? h.paidAmount * rate : h.paidAmount), 0);
  const apprTimes = hist.filter((h) => h.submittedAt && h.approvedAt).map((h) => (h.approvedAt!.getTime() - h.submittedAt!.getTime()) / 86400000);
  const avgAppr = apprTimes.length ? apprTimes.reduce((a, b) => a + b, 0) / apprTimes.length : null;
  const rejectedN = hist.filter((h) => ["rejected", "changes"].includes(h.status)).length;
  const approvedN = hist.filter((h) => ["approved", "scheduled", "paid"].includes(h.status)).length;
  const activeBank = s.bankAccounts.find((b) => b.status === "active");
  const pendingBank = s.bankAccounts.find((b) => b.status === "pending");
  const me = ilsOf(r);
  const narrative: string[] = [];
  if (avg6 == null) narrative.push(L("זו הדרישה הראשונה של הספק בחצי השנה האחרונה — אין ממוצע להשוואה.", "This is the supplier's first request in six months — no average to compare."));
  else if (live6.length < 2) narrative.push(L("לספק דרישה קודמת אחת בלבד בחצי השנה האחרונה — מעט מדי להשוואה לממוצע.", "The supplier has only one earlier request in six months — too few to compare with an average."));
  else {
    const d = Math.round((me / avg6 - 1) * 100);
    narrative.push(Math.abs(d) < 10
      ? L(`הסכום תואם לממוצע 6 החודשים (${money(avg6)}, ${live6.length} דרישות).`, `The amount is in line with the 6-month average (${money(avg6)}, ${live6.length} requests).`)
      : d > 0 ? L(`הסכום גבוה ב־${d}% מהממוצע של 6 חודשים (${money(avg6)}, ${live6.length} דרישות).`, `The amount is ${d}% above the 6-month average (${money(avg6)}, ${live6.length} requests).`)
        : L(`הסכום נמוך ב־${-d}% מהממוצע של 6 חודשים (${money(avg6)}).`, `The amount is ${-d}% below the 6-month average (${money(avg6)}).`));
  }
  narrative.push(L(`היסטוריית אישורים: ${plural(approvedN, "דרישה אחת אושרה", "{n} דרישות אושרו", "", "")[0]}${rejectedN ? `, ${rejectedN === 1 ? "אחת נדחתה או הוחזרה לתיקון" : `${rejectedN} נדחו או הוחזרו לתיקון`}` : " וללא דחיות"}.`, `Approval history: ${approvedN} approved${rejectedN ? `, ${rejectedN} rejected or returned` : ", none rejected"}.`));
  narrative.push(openEx.length ? L(`חריגות פתוחות: ${openEx.map((e) => pair(EXCEPTION_TYPES, e.type, "he")).join(", ")}.`, `Open exceptions: ${openEx.map((e) => pair(EXCEPTION_TYPES, e.type, "en")).join(", ")}.`) : L("אין חריגות פתוחות לספק או לדרישה.", "No open exceptions for the supplier or this request."));
  narrative.push(pendingBank ? L("שינוי חשבון בנק ממתין לאימות — התשלום חסום עד להשלמת האימות.", "A bank account change awaits verification — payment is blocked until verified.")
    : activeBank ? L(`חשבון הבנק מאומת${activeBank.verifiedAt ? ` מאז ${date(activeBank.verifiedAt)}` : ""}.`, `Bank account verified${activeBank.verifiedAt ? ` since ${date(activeBank.verifiedAt)}` : ""}.`)
      : L("אין חשבון בנק מאומת — התשלום ייחסם.", "No verified bank account — payment will be blocked."));
  const msgs = live.filter((f) => f.severity === "block");
  if (msgs.length) narrative.push(L(`בדיקה חוסמת: ${msgs.map((f) => f.he).join("; ")}.`, `Blocking check: ${msgs.map((f) => f.en).join("; ")}.`));

  // ── who acts now ──
  const step = r.steps.find((x) => x.decision === "pending");
  const inApproval = ["manager", "finance"].includes(r.status) && !!step;
  const isAdmin = ctx.role === "admin";
  // read-only roles (viewer) see the request but don't message the supplier or nudge approvers
  const mayNudge = canEdit(ctx, "payments") || canEdit(ctx, "approvals") || canEdit(ctx, "finance");
  const ownEntry = !!r.createdById && r.createdById === ctx.user.id;
  const eligible = inApproval && !(ownEntry && !isAdmin) && (isAdmin || mayDecideStep(step!, ctx.user, ctx.role, r.department)) && (can(ctx, "approve") || isAdmin);
  // as on the server: limit 0 means no approval rights, and a later CFO / CEO step covers the amount
  const covered = !!step && r.steps.some((x) => x.decision === "pending" && x.order > step.order && ["cfo", "ceo"].includes(x.kind));
  const limitHit = eligible && !isAdmin && ctx.approvalLimit != null && me > ctx.approvalLimit && !covered;
  const blockNote = [...stored.filter((f) => f.severity === "block"), ...liveBlocks].map((f) => (locale === "en" ? f.en : f.he)).join(" · ");
  const closed = CLOSED.includes(r.status);
  // header pills: what is true now for an open request (never a frozen submission-time figure)
  const headFlags = closed ? [] : [...live, ...stored.filter((f) => f.severity === "block" && !live.some((x) => x.code === f.code))];
  const creator = await returnTarget(r);
  const creatorName = creator?.name ?? (r.source === "internal" && r.createdById ? users.find((u) => u.id === r.createdById)?.name ?? null : null);
  const iEntered = r.source === "internal" && (r.createdById === ctx.user.id || ctx.realRole === "admin");
  const changesTo = creator ? creator.name : null;
  const changesBody = creator
    ? L(`הדרישה הוזנה בשם הספק ותחזור ל${creator.name} לתיקון ולהגשה מחדש. האישורים שניתנו עד כה יבוטלו והמאשרים יקבלו הודעה.`, `The request was entered on the supplier's behalf and goes back to ${creator.name} to fix and resubmit. Approvals given so far are cancelled and the approvers notified.`)
    : L(`הדרישה תחזור ל${s.name} לתיקון. האישורים שניתנו עד כה יבוטלו והמאשרים יקבלו הודעה.`, `The request goes back to ${s.name}. Approvals given so far are cancelled and the approvers notified.`);
  const rejectBody = L(`הדחייה סופית. ${s.name} יקבל הודעה עם הנימוק והדרישה תיסגר. להגשה מחדש הספק יידרש ליצור דרישה חדשה.`, `Rejection is final. ${s.name} is notified with the reason and the request closes. To resubmit, the supplier must create a new request.`);
  const liveWarnings = [
    ...live.filter((f) => f.severity === "warn").map((f) => ({ text: locale === "en" ? f.en : f.he })),
    ...openEx.map((e) => ({ text: `${L("חריגה פתוחה", "Open exception")}: ${pair(EXCEPTION_TYPES, e.type, locale)} · ${e.number}`, block: true, href: `/exceptions/${e.id}` })),
  ];
  const slaText = (due: Date) => {
    const late = due < new Date() ? Math.max(1, -daysBetween(new Date(), due)) : 0;
    return late ? (late === 1 ? L("באיחור של יום אחד מיעד האישור", "1 day past the approval target") : L(`באיחור של ${late} ימים מיעד האישור`, `${late} days past the approval target`)) : L(`יעד אישור: ${date(due).slice(0, 5)}`, `Approval target: ${date(due).slice(0, 5)}`);
  };
  const resubmit = r.status === "changes" && iEntered ? {
    months: Array.from({ length: 8 }, (_, i) => addMonths(ym(), 1 - i)).filter((m) => !ctx.org.lockedMonth || m > ctx.org.lockedMonth || m === r.billingMonth).map((m) => ({ v: m, l: monthLabel(m, locale) })),
    budgets: (await db.supplierBudget.findMany({ where: { supplierId: s.id, OR: [{ status: "open" }, { id: r.budgetId ?? "" }] }, orderBy: { month: "desc" } })).map((b) => ({ v: b.id, l: `${b.project} · ${monthLabel(b.month, locale)} · ${L("יתרה", "remaining")} ${money(Math.max(0, b.budget - b.used))}` })),
    budgetOn: s.budgetMode === "on" || (s.budgetMode === "system" && ctx.org.budgetControl),
  } : null;
  const canPay = canEdit(ctx, "finance") && (can(ctx, "pay") || ctx.realRole === "admin");
  const iApproved = r.steps.some((x) => x.decidedById === ctx.user.id && x.decision === "approved");
  const remaining = remainingOf(r);
  const invoiceDoc = docs.find((d) => d.type === "invoice");
  const otherDocs = docs.filter((d) => d.id !== invoiceDoc?.id);
  // system messages are stored with a two-language author and plain currency codes; show them in the reader's terms
  const sysAuthor = (a: string) => (a === SYSTEM_AUTHOR ? L("מערכת", "System") : a);
  const sysText = (a: string, t: string) => (a === SYSTEM_AUTHOR ? t.replace(/(-?\d[\d,]*(?:\.\d+)?) (ILS|USD|EUR)\b/g, (_, n: string, c: string) => `${({ ILS: "₪", USD: "$", EUR: "€" } as Record<string, string>)[c]}${n}`) : t);
  const userRole = (uid: string | null) => { const u = users.find((x) => x.id === uid); return u ? (locale === "en" ? ROLE_LABELS[u.role as Role]?.[1] : ROLE_LABELS[u.role as Role]?.[0]) ?? u.role : ""; };
  const stepTitle: Record<string, string> = { manager: L("אישור מנהל מחלקה", "Department manager approval"), finance: L("אישור כספים", "Finance approval"), cfo: L("אישור סמנכ״ל כספים", "CFO approval"), ceo: L("אישור מנכ״ל", "CEO approval"), legal: L("אישור יועץ משפטי", "Legal approval") };
  const decisionLabel: Record<string, [string, string]> = { pending: ["ממתין", "Pending"], approved: ["אישר/ה", "Approved"], rejected: ["דחה/תה", "Rejected"], changes: ["ביקש/ה תיקון", "Requested changes"], skipped: ["דולג", "Skipped"], cancelled: ["בוטל", "Cancelled"] };
  const bankLine = activeBank ? <>{activeBank.bankName}{activeBank.bankCode ? ` (${activeBank.bankCode})` : ""} · {activeBank.branch ?? "—"} · <span className="ltr num" dir="ltr">{sees(ctx, "bank") ? activeBank.accountNumber : maskAccount(activeBank.accountNumber)}</span></> : L("אין חשבון מאומת", "No verified account");
  const paidPays = r.payments.filter((p) => p.status === "paid");
  const receiptLabel = paidPays.length === 0 ? L("נדרש לאחר תשלום", "Required after payment") : paidPays.every((p) => p.receiptStatus !== "missing") ? L("התקבלה", "Received") : L("חסרה", "Missing");

  return (
    <div className={`space-y-5 ${eligible ? "pb-20 md:pb-0" : ""}`}>
      <PageHeader
        back={{ href: "/payments", label: L("דרישות תשלום", "Payment requests") }}
        kicker={<span className="flex flex-wrap items-center gap-2"><StatusPill map={REQUEST_STATUS} value={r.status} locale={locale} />{r.kind === "credit" && <Pill tone="info">{L("חשבונית זיכוי", "Credit note")}</Pill>}{headFlags.map((f, i) => <Pill key={i} tone={f.severity === "block" ? "bad" : "warn"} shape={f.severity === "block" ? "cross" : "hollow"}>{locale === "en" ? f.en : f.he}</Pill>)}</span>}
        title={<span className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="hidden sm:inline-flex"><Avatar name={s.name} size="lg" /></span><span className="min-w-0"><Link href={`/suppliers/${s.id}`} className="hover:text-accent">{s.name}</Link> · <span className="num whitespace-nowrap">{money(r.total, r.currency, { decimals: r.total % 1 !== 0 })}</span></span></span>}
        subtitle={<><span className="ltr">{r.number}</span> · {L("חשבונית", "Invoice")} <span className="ltr">{r.invoiceNumber}</span> · {monthLabel(r.billingMonth, locale)} · {L("הוגשה", "submitted")} {ago(r.submittedAt ?? r.createdAt, locale)}{r.source === "internal" && creatorName && <> · {L(`הוזנה ע״י ${creatorName}`, `entered by ${creatorName}`)}</>}</>}
        actions={<>
          {canMove(r.status, "cancelled") && canEdit(ctx, "payments") && <ReasonAction action={cancelAction} id={r.id} label={L("ביטול דרישה", "Cancel request")} title={`${L("ביטול", "Cancel")} ${r.number}`} body={L("הדרישה תבוטל, התקציב ישוחרר והספק יקבל הודעה עם הנימוק.", "The request is cancelled, its budget released and the supplier notified with the reason.")} confirm={L("ביטול הדרישה", "Cancel request")} variant="ghost" danger />}
          {canMove(r.status, "hold") && canEdit(ctx, "finance") && <ReasonAction action={holdAction} id={r.id} label={L("הקפאה", "Hold")} title={`${L("הקפאת", "Hold")} ${r.number}`} body={L("הדרישה תוקפא ולא תשולם עד לשחרור. אם היא באצוות תשלום — תוצא ממנה.", "The request is frozen and won't be paid until released. If in a batch, it's removed.")} confirm={L("הקפאה", "Put on hold")} />}
          {r.status === "hold" && canEdit(ctx, "finance") && <ActionButton action={unholdAction} fields={{ id: r.id }} variant="primary">{L("שחרור מהקפאה", "Release hold")}</ActionButton>}
        </>}
      />

      {blocked && inApproval && (
        <Notice tone="bad" title={L("בדיקה חוסמת מונעת אישור", "A blocking check prevents approval")}>
          {blockNote} — {L("אישור אפשרי רק לאחר טיפול, או באישור חריג מתועד של מנהל המערכת.", "approval is possible only after it is resolved, or via a documented admin override.")}
        </Notice>
      )}
      {r.status === "hold" && r.holdReason && <Notice tone="warn" title={L("הדרישה מוקפאת", "Request on hold")}>{r.holdReason}</Notice>}
      {r.status === "failed" && <Notice tone="bad" title={L("התשלום נכשל", "Payment failed")}>{r.holdReason}</Notice>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
        <div className="min-w-0 space-y-5">
          {/* invoice preview */}
          <Card title={invoiceDoc ? invoiceDoc.name : L("חשבונית", "Invoice")} subtitle={invoiceDoc ? `${invoiceDoc.size ? Math.round(invoiceDoc.size / 1024) + "KB · " : ""}${L("הועלה ע״י", "uploaded by")} ${invoiceDoc.uploadedBy ?? "—"} · ${dateTime(invoiceDoc.createdAt)}` : undefined} pad={false}
            actions={invoiceDoc && <><a className="btn btn-sm" href={`/api/files/${invoiceDoc.id}`} target="_blank" rel="noreferrer">{L("פתיחה במלואה", "Open full")}</a><a className="btn btn-sm btn-ghost" href={`/api/files/${invoiceDoc.id}?download`}>{L("הורדה", "Download")}</a></>}>
            {invoiceDoc ? (
              invoiceDoc.mime?.startsWith("image/")
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`/api/files/${invoiceDoc.id}`} alt={invoiceDoc.name} className="max-h-[620px] w-full object-contain bg-fill" />
                : <iframe src={`/api/files/${invoiceDoc.id}#view=FitH`} title={invoiceDoc.name} className="h-[560px] w-full bg-fill" />
            ) : <Empty title={L("לא צורף קובץ חשבונית", "No invoice file attached")} />}
            {otherDocs.length > 0 && (
              <div className="border-t border-line px-5 py-3 text-[13px]">
                <span className="text-ink-3">{L("מסמכים תומכים", "Supporting documents")} · {otherDocs.length}: </span>
                {otherDocs.map((d) => <a key={d.id} href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="me-3 hover:text-accent">{d.name}</a>)}
              </div>
            )}
          </Card>

          {closed ? (<>
          <Card pad={false}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-[14px] font-medium">
                <span aria-hidden="true" className="text-ink-3 transition-transform group-open:rotate-90 rtl:group-open:-rotate-90">›</span>
                {L("בדיקות בזמן ההגשה", "Checks at submission")}
                <span className="text-[12.5px] font-normal text-ink-3">· {stored.length === 0 ? L("כל הבדיקות עברו", "all checks passed") : stored.length === 1 ? L("הערה אחת", "1 note") : L(`${stored.length} הערות`, `${stored.length} notes`)}</span>
              </summary>
              <div className="space-y-3 border-t border-line px-5 py-3">
                <p className="text-[12.5px] text-ink-3">{L("הבדיקות כפי שנרשמו בעת ההגשה. הדרישה סגורה ולכן אינן מורצות מחדש.", "The checks as recorded at submission. The request is closed, so they are not re-run.")}</p>
                {stored.length === 0 ? <div className="flex items-center gap-2 text-[13px] text-ink-2"><span className="dot dot-solid text-ok" />{L("לא נרשמו אזהרות בעת ההגשה", "No warnings were recorded at submission")}</div> : (
                  <ul className="space-y-1.5">{stored.map((f, i) => <li key={i} className="flex items-start gap-2 text-[13px] text-ink-2"><span className="mt-[7px] dot dot-hollow text-ink-3" />{L("בעת ההגשה", "At submission")}: {locale === "en" ? f.en : f.he}</li>)}</ul>
                )}
                <ul className="space-y-1.5 border-t border-line pt-3 text-[13px] leading-relaxed text-ink-2">{narrative.slice(0, 2).map((t, i) => <li key={i} className="flex gap-2"><span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-ink-3" />{t}</li>)}</ul>
              </div>
            </details>
          </Card>

          </>) : (<>
          <Card title={L("סיכום לפני החלטה", "Summary before decision")} subtitle={L("מבוסס כללים · מנתוני הספק והדרישה", "Rule-based · from supplier and request data")}>
            <ul className="space-y-1.5 text-[13.5px] leading-relaxed text-ink-2">{narrative.map((t, i) => <li key={i} className="flex gap-2"><span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-ink-3" />{t}</li>)}</ul>
            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4 text-[13px]">
              <div><div className="text-ink-3">{L("סה״כ שולם לספק", "Total paid to supplier")}</div><div className="num mt-0.5 font-medium">{money(paidTotal)}</div></div>
              <div><div className="text-ink-3">{L("חשבוניות", "Invoices")}</div><div className="num mt-0.5 font-medium">{hist.length + 1}</div></div>
              <div><div className="text-ink-3">{L("זמן אישור ממוצע", "Avg. approval time")}</div><div className="num mt-0.5 font-medium">{avgAppr == null ? "—" : `${avgAppr.toFixed(1)} ${L("ימים", "days")}`}</div></div>
            </div>
            <div className="mt-3"><ButtonLink href={`/suppliers/${s.id}`} size="sm" variant="ghost">{L("כרטיס הספק", "Supplier profile")}</ButtonLink></div>
          </Card>

          <Card title={L("בדיקות אוטומטיות", "Automated checks")} subtitle={L(`${passed} מתוך ${checks.length} עברו · הורצו עכשיו`, `${passed} of ${checks.length} passed · run just now`)} pad={false}>
            <ul className="divide-y divide-[var(--line)]">
              {checks.map((c) => {
                const st = !c.flag ? "pass" : c.flag.severity;
                return (
                  <li key={c.key} className="flex items-start gap-3 px-5 py-2.5 text-[13.5px]">
                    <span className={`mt-[7px] dot ${st === "pass" ? "dot-solid text-ok" : st === "block" ? "dot-cross text-bad" : "dot-hollow text-warn"}`} />
                    <div className="min-w-0 flex-1"><div>{c.label}</div>{c.flag && <div className={`text-[12.5px] ${st === "block" ? "text-bad-ink" : "text-warn-ink"}`}>{locale === "en" ? c.flag.en : c.flag.he}{c.flag.ref && <> · <Link className="underline" href={`/payments/${c.flag.ref}`}>{L("השוואה", "compare")}</Link></>}</div>}</div>
                    <Pill tone={st === "pass" ? "ok" : st === "block" ? "bad" : "warn"}>{st === "pass" ? L("עבר", "Pass") : st === "block" ? L("חוסם", "Block") : L("אזהרה", "Warning")}</Pill>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-line px-5 py-3">
              <div className="mb-1.5 text-[12.5px] font-medium text-ink-2">{L("לפני תשלום", "Before payment")}</div>
              {blockers.length ? <ul className="space-y-1">{blockers.map((b, i) => <li key={i} className="flex items-center gap-2 text-[13px] text-bad-ink"><span className="dot dot-cross" />{locale === "en" ? b.en : b.he}</li>)}</ul>
                : <div className="flex items-center gap-2 text-[13px] text-ok-ink"><span className="dot dot-solid" />{L("אין חסימות תשלום", "No payment blockers")}</div>}
            </div>
          </Card>

          </>)}
          <Card title={L("תקשורת", "Communication")}>
            <Thread id={r.id} supplierName={s.name} canWrite={mayNudge} messages={messages.map((m) => ({ id: m.id, channel: m.channel, who: sysAuthor(m.authorName), initials: initials(sysAuthor(m.authorName)), role: m.fromSupplier ? L("ספק", "Supplier") : m.authorName === SYSTEM_AUTHOR ? L("הודעה אוטומטית", "Automatic message") : userRole(m.authorUserId), when: ago(m.createdAt, locale), text: sysText(m.authorName, m.text), fromSupplier: m.fromSupplier }))} />
          </Card>
        </div>

        <div className="order-first min-w-0 space-y-5 xl:order-none">
          {/* action panel — first on a phone */}
          <Card title={eligible ? L("ההחלטה שלך", "Your decision") : inApproval ? L("ממתין לאישור", "Awaiting approval") : L("מצב הדרישה", "Request status")} className="border-accent-200">
            {eligible ? (
              <div className="space-y-3">
                {limitHit && <Notice tone="warn">{L(`הסכום (${money(me)}) מעל תקרת האישור שלך (${money(ctx.approvalLimit)}).`, `The amount (${money(me)}) is above your approval limit (${money(ctx.approvalLimit)}).`)}</Notice>}
                {blocked ? (
                  <>
                    <button className="btn btn-ok btn-lg w-full" disabled>{L("אישור התשלום", "Approve payment")}</button>
                    <div className="err">{L("לא ניתן לאשר", "Cannot approve")}: {blockNote}</div>
                    {ctx.realRole === "admin" && <OverrideForm id={r.id} />}
                  </>
                ) : <ApproveForm id={r.id} label={step!.kind === "finance" ? L("אישור כספי", "Finance approve") : L("אישור התשלום", "Approve payment")} disabled={limitHit} />}
                <div className="flex gap-2">
                  <ReasonDecision id={r.id} decision="changes" label={L("החזרה לתיקון", "Return for changes")} title={`${L("החזרה לתיקון", "Return for changes")} · ${r.number}`} body={changesBody} to={changesTo} className="flex-1" />
                  <ReasonDecision id={r.id} decision="rejected" label={L("דחייה", "Reject")} title={`${L("דחיית", "Reject")} ${r.number}`} body={rejectBody} />
                </div>
                <div className="text-[12px] text-ink-3">{changesTo ? L(`החזרה לתיקון נשלחת אל ${changesTo}, שהזין/ה את הדרישה. `, `A return for changes goes to ${changesTo}, who entered the request. `) : ""}{L("נימוק נדרש בדחייה ובהחזרה לתיקון. כל החלטה נרשמת ביומן הביקורת.", "A reason is required to reject or return for changes. Every decision is recorded in the audit log.")}</div>
              </div>
            ) : inApproval ? (
              <div className="space-y-3 text-[13.5px]">
                <div className="flex items-center gap-3"><Avatar name={step!.approverName ?? "?"} /><div><div className="font-medium">{L("ממתין ל", "Waiting on ")}{step!.approverName ?? userRole(null)}</div><div className="text-[12.5px] text-ink-3">{stepTitle[step!.kind] ?? step!.kind}{step!.slaDueAt && <> · <span className={step!.slaDueAt < new Date() ? "text-bad-ink" : ""}>{slaText(step!.slaDueAt)}</span></>}</div></div></div>
                {mayNudge ? <>
                  <div className="text-ink-2">{L("השלב הנוכחי אינו בסמכותך. אפשר לשלוח תזכורת למאשר.", "The current step isn't yours. You can send the approver a reminder.")}</div>
                  <ActionButton action={remindAction} fields={{ id: r.id }}>{L("שליחת תזכורת", "Send reminder")}</ActionButton>
                </> : <div className="text-ink-2">{L("השלב הנוכחי אינו בסמכותך.", "The current step isn't yours.")}</div>}
              </div>
            ) : r.status === "changes" ? (
              resubmit ? (
                <div className="space-y-3 text-[13.5px] text-ink-2">
                  <div className="font-medium text-ink">{L("הדרישה הוחזרה אליך לתיקון", "The request was returned to you for changes")}</div>
                  {r.steps.filter((x) => x.decision === "changes" && x.comment).slice(-1).map((x) => <div key={x.id} className="rounded-md bg-fill px-2.5 py-1.5 text-[12.5px]">{x.decidedByName}: ״{x.comment}״</div>)}
                  <div>{L("ערכו את הפרטים (ואם צריך צרפו קובץ מתוקן) והגישו מחדש — הבדיקות ושרשרת האישורים יחושבו מחדש.", "Edit the details (attach a corrected file if needed) and resubmit — checks and the approval chain are recomputed.")}</div>
                  <ResubmitInternalForm id={r.id} values={{ invoiceNumber: r.invoiceNumber, billingMonth: r.billingMonth, amountBeforeVat: r.amountBeforeVat, vatAmount: r.vatAmount, description: r.description ?? "", budgetId: r.budgetId ?? "" }}
                    months={resubmit.months} budgets={resubmit.budgets} budgetOn={resubmit.budgetOn} vatRate={ctx.org.vatRate} noVat={r.currency !== "ILS" || ["exempt", "foreign"].includes(s.entityType ?? "")} currency={r.currency} />
                </div>
              ) : (
                <div className="space-y-2 text-[13.5px] text-ink-2">
                  <div className="font-medium text-ink">{creatorName && r.source === "internal" ? L(`ממתין לתיקון אצל ${creatorName}`, `Waiting for ${creatorName} to fix it`) : L("ממתין לתיקון מהספק", "Waiting for the supplier's fix")}</div>
                  <div>{creatorName && r.source === "internal"
                    ? L(`הדרישה הוזנה בשם הספק על ידי ${creatorName}, ולכן הוחזרה אליו/אליה לעריכה ולהגשה מחדש. עם ההגשה תחושב לה שרשרת אישורים חדשה.`, `${creatorName} entered this request on the supplier's behalf, so it went back to them to edit and resubmit. On resubmission it gets a fresh approval chain.`)
                    : L("עם ההגשה המתוקנת הדרישה תחזור לתור האישורים ותחושב לה שרשרת חדשה. ניתן לשלוח לספק הודעה בערוץ ״מול הספק״.", "Once the supplier resubmits, the request re-enters the approval queue with a fresh chain. You can message the supplier in the \"With supplier\" channel.")}</div>
                </div>
              )
            ) : r.status === "exception" ? (
              <div className="space-y-2 text-[13.5px] text-ink-2">
                <div className="font-medium text-ink">{L("הדרישה בחריגה", "Request is in exception")}</div>
                <div>{L("החלטה מתועדת במרכז החריגות תחזיר אותה לשלב האישור, לספק, או תבטל אותה.", "A documented decision in the exception center returns it to its approval stage, to the supplier, or cancels it.")}</div>
                {openEx.filter((e) => e.requestId === r.id).map((e) => <ButtonLink key={e.id} href={`/exceptions/${e.id}`} size="sm">{L("לטיפול בחריגה", "Handle exception")} <span className="ltr">{e.number}</span></ButtonLink>)}
              </div>
            ) : ["approved", "scheduled", "failed"].includes(r.status) ? (
              <div className="space-y-3 text-[13.5px]">
                <div className="text-ink-2">{L("הדרישה עברה את שלב האישורים. המשך הטיפול אצל צוות הכספים.", "The request passed approval. Payment continues with the finance team.")}{r.payments.some((p) => p.status === "planned" && p.batch) && <> {L("משויכת לאצוות תשלום", "In batch")} <Link className="ltr text-accent" href={`/finance/batches/${r.payments.find((p) => p.status === "planned")!.batchId}`}>{r.payments.find((p) => p.status === "planned")!.batch!.number}</Link>.</>}</div>
                {r.paidAmount > 0 && <div>{L("שולם חלקית", "Partially paid")}: <span className="num">{money(r.paidAmount, r.currency)}</span> · {L("יתרה", "remaining")} <span className="num">{money(remaining, r.currency)}</span></div>}
                {canPay && r.status !== "failed" && (
                  iApproved ? <div className="err">{L("הפרדת סמכויות: אישרת את הדרישה ולכן אינך יכול/ה לסמן אותה כשולמה.", "Segregation of duties: you approved this request, so you cannot mark it paid.")}</div>
                    : blockers.length ? <><button className="btn btn-ok" disabled>{L("סימון כשולם", "Mark paid")}</button><div className="err">{L("לא ניתן לשלם", "Cannot pay")}: {blockers.map((b) => (locale === "en" ? b.en : b.he)).join(" · ")}</div></>
                      : <div className="flex flex-wrap gap-2"><PayButton ids={[r.id]} title={r.number} supplier={s.name} sum={money(remaining, r.currency)} remaining={remaining} currency={r.currency} size="lg" />{r.status === "scheduled" && <FailButton id={r.id} number={r.number} />}</div>
                )}
                {r.status === "failed" && canPay && <ActionButton action={retryAction} fields={{ id: r.id }} variant="primary">{L("החזרה לתור התשלום", "Re-queue for payment")}</ActionButton>}
                {canView(ctx, "finance") && <ButtonLink href="/finance" size="sm" variant="ghost">{L("פתיחה בביצוע תשלומים", "Open in payment execution")}</ButtonLink>}
              </div>
            ) : (
              <div className="text-[13.5px] text-ink-2">{r.status === "paid" ? L(`שולמה ב־${date(r.paidAt)}. אין פעולה נדרשת.`, `Paid on ${date(r.paidAt)}. No action needed.`) : L("אין פעולה נדרשת ממך.", "No action needed from you.")}</div>
            )}
          </Card>

          <Card title={L("שרשרת אישורים", "Approval chain")} subtitle={L("השרשרת חושבה בעת ההגשה לפי חוקי הארגון. שינוי חוק אינו משנה דרישות פתוחות.", "Computed at submission from the organization's rules. Rule changes don't alter open requests.")}>
            {r.steps.length === 0 ? <div className="text-[13px] text-ink-3">{L("אין שלבי אישור", "No approval steps")}</div> : (
              <ol className="relative space-y-4 border-s border-line ps-5">
                <li className="relative"><span className="absolute -start-[25px] top-1 dot dot-solid text-ok" /><div className="text-[13.5px] font-medium">{L("הוגשה", "Submitted")}</div><div className="text-[12.5px] text-ink-3">{r.source === "portal" ? L("פורטל הספק", "Supplier portal") : r.source === "recurring" ? L("התחייבות חוזרת", "Recurring") : L("הגשה פנימית", "Internal")} · {dateTime(r.submittedAt ?? r.createdAt)}</div></li>
                {r.steps.map((x) => {
                  const cur = x.id === step?.id && inApproval;
                  const dot = x.decision === "approved" ? "dot-solid text-ok" : x.decision === "rejected" ? "dot-cross text-bad" : x.decision === "changes" ? "dot-half text-warn" : cur ? "dot-hollow text-accent" : "dot-hollow text-ink-3";
                  const late = cur && x.slaDueAt && x.slaDueAt < new Date();
                  const delegate = x.reason?.includes("delegate:") ? x.reason.split("delegate:")[1] : null;
                  return (
                    <li key={x.id} className="relative">
                      <span className={`absolute -start-[25px] top-1 dot ${dot}`} />
                      <div className="flex flex-wrap items-baseline gap-x-2"><span className={`text-[13.5px] font-medium ${["cancelled", "skipped"].includes(x.decision) ? "text-ink-3 line-through" : ""}`}>{stepTitle[x.kind] ?? x.kind}</span>{cur && <Pill tone="info">{L("שלב נוכחי", "Current")}</Pill>}{late && <Pill tone="bad" shape="cross">{slaText(x.slaDueAt!)}</Pill>}</div>
                      <div className="text-[12.5px] text-ink-2">{x.decidedByName ?? x.approverName ?? "—"} · {L(...decisionLabel[x.decision] ?? [x.decision, x.decision])}{x.decidedAt && <> · {dateTime(x.decidedAt)}</>}{!x.decidedAt && x.slaDueAt && !late && <> · {slaText(x.slaDueAt)}</>}</div>
                      {delegate && <div className="text-[12px] text-ink-3">{L(`ממלא/ת מקום של ${delegate}`, `Delegate for ${delegate}`)}</div>}
                      {x.reason && !["base"].includes(x.reason.split(" · ")[0]) && <div className="text-[12px] text-ink-3">{L("סיבה", "Reason")}: {x.reason.split(" · ")[0] === "approval_limit" ? L("הסלמה — מעל תקרת המאשר", "Escalation — above approver limit") : x.reason.split(" · ")[0]}</div>}
                      {x.comment && <div className="mt-1 rounded-md bg-fill px-2.5 py-1.5 text-[12.5px] text-ink-2">״{x.comment}״</div>}
                    </li>
                  );
                })}
                {(r.status === "paid" || r.paidAmount > 0) && <li className="relative"><span className={`absolute -start-[25px] top-1 dot ${r.status === "paid" ? "dot-solid text-ok" : "dot-half text-accent"}`} /><div className="text-[13.5px] font-medium">{r.status === "paid" ? L("שולם", "Paid") : L("שולם חלקית", "Partially paid")}</div><div className="text-[12.5px] text-ink-3">{paidPays.map((p) => `${p.number} · ${date(p.paidAt)} · ${p.markedByName ?? ""}`).join(" | ")}</div></li>}
              </ol>
            )}
          </Card>

          <Card title={L("פרטי תשלום", "Payment details")}>
            <KV rows={[
              [L("לפני מע״מ", "Before VAT"), <span key="a" className="num">{money(r.amountBeforeVat, r.currency, { decimals: true })}</span>],
              [L("מע״מ", "VAT"), <span key="b" className="num">{money(r.vatAmount, r.currency, { decimals: true })}</span>],
              [L("סה״כ", "Total"), <span key="c" className="num font-medium">{money(r.total, r.currency, { decimals: true })}</span>],
              [L("ניכוי במקור", "Withholding"), <span key="d" className="num">{money(r.withholding, r.currency, { decimals: true })}{s.withholdingRate ? ` · ${s.withholdingRate}%` : ""}{s.withholdingUntil && s.withholdingUntil < new Date() ? ` · ${L("אישור פג — 30%", "certificate expired — 30%")}` : ""}</span>],
              [L("לתשלום נטו", "Net to pay"), <span key="e" className="num font-medium">{money(r.netAmount > 0 || r.creditApplied > 0 ? r.netAmount : r.total, r.currency, { decimals: true })}</span>],
              ...(r.paidAmount > 0 ? [[L("שולם / יתרה", "Paid / remaining"), <span key="pp" className="num">{money(r.paidAmount, r.currency, { decimals: true })} / {money(remaining, r.currency, { decimals: true })}</span>] as [string, React.ReactNode]] : []),
              [L("מטבע", "Currency"), <span key="f" className="num">{r.currency}{r.currency === "USD" && <> · {L("שער באישור", "rate at approval")} {r.rateAtApproval ?? "—"} · {L("בתשלום", "at payment")} {r.rateAtPayment ?? "—"}{r.rateAtApproval && r.rateAtPayment ? ` · ${L("הפרש", "diff")} ${money((r.rateAtPayment - r.rateAtApproval) * r.paidAmount)}` : ""}</>}</span>],
              [L("תנאי תשלום", "Payment terms"), termsLabel(s.paymentTerms, locale)],
              [L("מועד תשלום", "Due date"), <span key="g" className={`num ${r.dueDate && r.dueDate < new Date() && !["paid", "cancelled", "rejected"].includes(r.status) ? "text-bad-ink" : ""}`}>{date(r.dueDate)}</span>],
              [L("מחלקה", "Department"), deptLabel(r.department, locale)],
              ...(budget ? [[L("תקציב", "Budget"), `${budget.project} · ${monthLabel(budget.month, locale)}`] as [string, React.ReactNode]] : []),
              [L("חשבון בנק", "Bank account"), <span key="h">{bankLine}{pendingBank ? ` · ${label(BANK_STATUS, "pending", locale)}` : ""}</span>],
              [L("חשבונית מס / קבלה", "Tax invoice / receipt"), <span key="i">{receiptLabel}{docReqs.length > 0 && <span className="text-ink-3"> · {L("בקשה פתוחה", "request open")} ({docReqs[0].reminders} {L("תזכורות", "reminders")})</span>}</span>],
            ]} />
            {!sees(ctx, "bank") && <div className="mt-2 text-[12px] text-ink-3">{L("פרטי בנק מלאים גלויים לכספים בלבד.", "Full bank details are visible to finance only.")}</div>}
            {(canEdit(ctx, "payments") || canEdit(ctx, "finance") || canEdit(ctx, "receipts")) && (paidPays.some((p) => p.receiptStatus === "missing") || !["paid", "cancelled", "rejected"].includes(r.status)) && (
              <div className="mt-3"><ActionButton action={requestTaxDocAction} fields={{ id: r.id }} size="sm">{paidPays.length ? L("בקשת חשבונית מס / קבלה מהספק", "Request tax invoice / receipt") : L("בקשת חשבונית מס מהספק", "Request tax invoice")}</ActionButton></div>
            )}
          </Card>

          {r.payments.length > 0 && (
            <Card title={L("העברות", "Transfers")} pad={false}>
              <ul className="divide-y divide-[var(--line)]">
                {r.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-[13px]">
                    <span className="ltr num">{p.number}</span>
                    <Pill tone={p.status === "paid" ? "ok" : p.status === "failed" ? "bad" : "info"} shape={p.status === "paid" ? "solid" : p.status === "failed" ? "cross" : "half"}>{p.status === "paid" ? L("שולם", "Paid") : p.status === "failed" ? L("נכשל", "Failed") : L("מתוכנן", "Planned")}</Pill>
                    <span className="num">{money(p.amount, p.currency, { decimals: true })}</span>
                    {p.rate && <span className="num text-ink-3">@{p.rate}</span>}
                    <span className="text-ink-3">{date(p.paidAt)}{p.reference && <> · {L("אסמכתא", "ref")} <span className="ltr">{p.reference}</span></>}{p.batch && <> · <Link href={`/finance/batches/${p.batch.id}`} className="ltr hover:text-accent">{p.batch.number}</Link></>}</span>
                    {p.proofPath && <a href={`/api/files/${p.proofPath}`} target="_blank" rel="noreferrer" className="text-accent">{L("אישור העברה", "Proof")}</a>}
                    {p.status === "paid" && <span className="ms-auto">{p.receiptStatus === "received" ? <Pill tone="ok" shape="solid">{L("קבלה", "Receipt")} {p.receiptDocNo}</Pill> : p.receiptStatus === "missing" ? <Pill tone="warn">{L("קבלה חסרה", "Receipt missing")}</Pill> : null}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title={L("זיכויים", "Credit notes")} actions={canEdit(ctx, "payments") ? <ButtonLink href={`/payments/new?supplier=${s.id}&kind=credit`} size="sm" variant="ghost">{L("חשבונית זיכוי", "New credit note")}</ButtonLink> : undefined}>
            {r.kind === "credit" ? (
              <div className="text-[13px] text-ink-2">{L("זו חשבונית זיכוי. לאחר אישורה ניתן לקזז אותה מול דרישה פתוחה של הספק ממסך הדרישה.", "This is a credit note. Once approved it can be offset against an open request of the supplier from that request's screen.")}{r.status === "credited" && r.description && <div className="mt-1 text-ink-3">{r.description}</div>}</div>
            ) : credits.length === 0 ? <div className="text-[13px] text-ink-3">{L("אין זיכויים פתוחים לספק.", "No open credit notes for this supplier.")}</div> : (
              <ul className="space-y-2">
                {credits.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 text-[13px]">
                    <Link href={`/payments/${c.id}`} className="ltr hover:text-accent">{c.number}</Link>
                    <span className="num">{money(c.total, c.currency)}</span>
                    <StatusPill map={REQUEST_STATUS} value={c.status} locale={locale} />
                    {c.status === "approved" && canEdit(ctx, "finance") && c.currency === r.currency && ["finance", "approved", "hold"].includes(r.status) && !r.batchId && <span className="ms-auto"><ActionButton action={applyCreditAction} fields={{ id: r.id, creditId: c.id }} size="sm" confirm={L("לקזז את הזיכוי מהסכום לתשלום?", "Apply this credit against the amount to pay?")}>{L("קיזוז", "Apply")}</ActionButton></span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {openEx.length > 0 && (
            <Card title={L("חריגות פתוחות", "Open exceptions")} pad={false}>
              <ul className="divide-y divide-[var(--line)]">
                {openEx.map((e) => (
                  <li key={e.id}><Link href={`/exceptions/${e.id}`} className="flex flex-wrap items-center gap-2 px-5 py-2.5 text-[13px] hover:bg-fill/60">
                    <StatusPill map={SEVERITY} value={e.severity} locale={locale} /><span className="min-w-0 flex-1 truncate">{locale === "en" ? `${pair(EXCEPTION_TYPES, e.type, "en")}${e.supplierId ? ` · ${s.name}` : ""}` : e.title}</span><span className="text-accent">{L("לטיפול בחריגה", "Handle exception")} <span className="ltr">{e.number}</span></span>
                  </Link></li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {eligible && (
        <MobileDecisionBar id={r.id} number={r.number} warnings={liveWarnings} approveDisabled={blocked || limitHit}
          changes={{ title: `${L("החזרה לתיקון", "Return for changes")} · ${r.number}`, body: changesBody, to: changesTo }}
          reject={{ title: `${L("דחיית", "Reject")} ${r.number}`, body: rejectBody }} />
      )}
    </div>
  );
}
