import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { db, j } from "@/lib/db";
import { money, date, dateTime, monthLabel } from "@/lib/format";
import { PageHeader, Card, KV, Notice, Empty, clsx } from "@/components/ui";
import { DOC_TYPES } from "@/lib/status";
import { parseFlags } from "@/lib/engine/validation";
import { portalCtx, budgetControlOn, duplicateHints } from "../../../_lib/ctx";
import { portalStatus, supplierCanFix, type PStatusInput } from "../../../_lib/pstatus";
import { PStatusPill } from "../../../_components/PStatus";
import { MessageForm, ResubmitForm } from "./RequestForms";

const STEP: Record<string, [string, string]> = {
  manager: ["אישור מנהל", "Manager approval"], finance: ["אישור כספים", "Finance approval"], cfo: ["אישור סמנכ״ל כספים", "CFO approval"],
  ceo: ["אישור מנכ״ל", "CEO approval"], legal: ["אישור משפטי", "Legal approval"],
};
// Flags the supplier can act on (internal risk signals such as "above average" stay internal).
const SUPPLIER_FLAGS = ["doc_expired", "doc_missing", "contract", "bank_missing", "bank_pending", "supplier_inactive"];

type Ev = { at: Date; title: string; sub?: string; tone: "ok" | "bad" | "warn" | "info" | "neutral"; pending?: boolean };

export default async function PortalRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sup, org, L, locale } = await portalCtx();
  const r = await db.paymentRequest.findFirst({ where: { id, supplierId: sup.id }, include: { steps: { orderBy: { order: "asc" } }, payments: { include: { batch: true } } } });
  if (!r) notFound();
  const [events, messages, docs, budgets, dups] = await Promise.all([
    db.auditEvent.findMany({ where: { organizationId: sup.organizationId, entityType: "PaymentRequest", entityId: r.id, action: { startsWith: "request." }, NOT: { action: "request.message" } }, orderBy: { createdAt: "asc" } }),
    db.message.findMany({ where: { organizationId: sup.organizationId, entityType: "request", entityId: r.id, channel: "supplier" }, orderBy: { createdAt: "asc" } }),
    db.document.findMany({ where: { supplierId: sup.id, paymentRequestId: r.id }, orderBy: { createdAt: "asc" } }),
    supplierCanFix(r) ? db.supplierBudget.findMany({ where: { supplierId: sup.id, OR: [{ status: "open" }, { id: r.budgetId ?? "" }] } }) : Promise.resolve([]),
    duplicateHints(sup.id, [r]),
  ]);
  const si: PStatusInput = { status: r.status, steps: r.steps, dueDate: r.dueDate, paidAt: r.paidAt, scheduledFor: r.payments.find((p) => p.status === "planned")?.batch?.executeDate ?? null, duplicateOf: dups.get(r.id) ?? null, source: r.source };
  const ps = portalStatus(si);
  const canFix = supplierCanFix(r);

  // ── timeline: the same events the company sees (decisions with time; internal comments are not shown) ──
  const tl: Ev[] = [];
  const stepName = (k: string) => (STEP[k] ? (locale === "en" ? STEP[k][1] : STEP[k][0]) : k);
  for (const e of events) {
    const a = j<Record<string, unknown>>(e.after, {});
    const b = j<Record<string, unknown>>(e.before, {});
    const step = typeof b.step === "string" ? stepName(b.step) : "";
    switch (e.action) {
      case "request.submitted": tl.push({ at: e.createdAt, title: L("הדרישה הוגשה", "Request submitted"), sub: e.actorName, tone: "info" }); break;
      case "request.resubmitted": tl.push({ at: e.createdAt, title: L("תוקנה והוגשה מחדש", "Corrected and resubmitted"), sub: e.actorName, tone: "info" }); break;
      case "request.approved": tl.push({ at: e.createdAt, title: `${step || L("שלב אישור", "Approval step")} · ${L("אושר", "approved")}`, sub: e.actorName, tone: "ok" }); break;
      case "request.changes":
        // a staff-entered request goes back to the staff member who entered it: the internal comment is not the supplier's
        if (r.source !== "portal") { tl.push({ at: e.createdAt, title: `${step || L("שלב אישור", "Approval step")} · ${L("הוחזר לגורם בחברה", "returned to the company")}`, sub: e.actorName, tone: "neutral" }); break; }
        tl.push({ at: e.createdAt, title: `${step || L("שלב אישור", "Approval step")} · ${L("הוחזר לתיקון", "changes requested")}`, sub: `${e.actorName}${a.comment ? ` — ${a.comment}` : ""}`, tone: "warn" }); break;
      case "request.rejected": tl.push({ at: e.createdAt, title: `${step || L("שלב אישור", "Approval step")} · ${L("נדחה", "rejected")}`, sub: `${e.actorName}${a.comment ? ` — ${a.comment}` : ""}`, tone: "bad" }); break;
      case "request.cancelled": tl.push({ at: e.createdAt, title: L("הדרישה בוטלה", "Request cancelled"), tone: "neutral" }); break;
      case "request.hold": tl.push({ at: e.createdAt, title: L("הדרישה הוקפאה", "Request put on hold"), tone: "warn" }); break;
      case "request.paid": tl.push({ at: e.createdAt, title: L("סומנה כשולמה", "Marked as paid"), tone: "ok" }); break;
    }
  }
  if (!events.some((e) => e.action === "request.submitted") && r.submittedAt) tl.push({ at: r.submittedAt, title: L("הדרישה הוגשה", "Request submitted"), tone: "info" });
  // steps decided without an audit row (e.g. approved from email) still show
  for (const s of r.steps.filter((s) => s.decidedAt && ["approved", "rejected", "changes"].includes(s.decision))) {
    if (!tl.some((x) => Math.abs(x.at.getTime() - s.decidedAt!.getTime()) < 5000))
      tl.push({ at: s.decidedAt!, title: `${stepName(s.kind)} · ${s.decision === "approved" ? L("אושר", "approved") : s.decision === "rejected" ? L("נדחה", "rejected") : L("הוחזר לתיקון", "changes requested")}`, sub: s.decidedByName ?? undefined, tone: s.decision === "approved" ? "ok" : s.decision === "rejected" ? "bad" : "warn" });
  }
  if (r.approvedAt && !["changes", "rejected"].includes(r.status)) tl.push({ at: r.approvedAt, title: L("אושר לתשלום", "Approved for payment"), sub: r.dueDate ? `${L("מועד תשלום צפוי", "Expected payment date")} ${date(r.dueDate)}` : undefined, tone: "ok" });
  for (const p of r.payments) {
    if (p.status === "paid" && p.paidAt) tl.push({ at: p.paidAt, title: `${L("שולם", "Paid")} · ${money(p.amount, p.currency)}`, sub: p.reference ? `${L("אסמכתא", "Reference")} ${p.reference}` : undefined, tone: "ok" });
    else if (p.status === "planned") tl.push({ at: p.batch?.executeDate ?? p.createdAt, title: `${L("מתוזמן לתשלום", "Scheduled for payment")} · ${money(p.amount, p.currency)}`, tone: "info", pending: true });
    else if (p.status === "failed") tl.push({ at: p.createdAt, title: L("ההעברה נכשלה — החברה מטפלת", "Transfer failed — the company is handling it"), tone: "bad" });
  }
  tl.sort((a, b) => a.at.getTime() - b.at.getTime());
  const pendingSteps = !["changes", "rejected", "cancelled"].includes(r.status) ? r.steps.filter((s) => s.decision === "pending") : [];

  const flags = parseFlags(r.flags).filter((f) => SUPPLIER_FLAGS.includes(f.code));
  const invoiceDocs = docs.filter((d) => d.type === "invoice");
  const otherDocs = docs.filter((d) => d.type !== "invoice");
  const lastChange = [...events].reverse().find((e) => e.action === "request.changes");
  const changeNote = lastChange ? String(j<Record<string, unknown>>(lastChange.after, {}).comment ?? "") : "";
  const dot = (t: Ev["tone"], pending?: boolean) => clsx("dot shrink-0", pending ? "dot-hollow text-ink-3" : t === "ok" ? "dot-solid text-ok" : t === "bad" ? "dot-cross text-bad" : t === "warn" ? "dot-half text-warn" : "dot-solid text-accent");

  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/portal/requests", label: L("הדרישות שלי", "My requests") }} kicker={<span className="ltr">{r.number}</span>}
        title={<span>{L("חשבונית", "Invoice")} <span className="ltr">{r.invoiceNumber}</span></span>}
        subtitle={<span className="flex flex-wrap items-center gap-2"><PStatusPill i={si} locale={locale} /><span className="num text-[15px] font-semibold text-ink">{money(r.total, r.currency, { decimals: true })}</span></span>} />

      {canFix && (
        <Notice tone="warn" title={L("החברה ביקשה תיקון בדרישה", "The company asked for changes")} action={<a href="#fix" className="btn btn-primary btn-sm min-h-11 sm:min-h-0">{L("לתיקון ↓", "Fix it ↓")}</a>}>{changeNote || L("ראו את ההודעות למטה.", "See the messages below.")}</Notice>
      )}
      {ps.lineHe && (
        <Notice tone={ps.canHelp ? "warn" : "info"} title={locale === "en" ? ps.en : ps.he} action={ps.canHelp ? <a href="#messages" className="btn btn-sm min-h-11 sm:min-h-0">{L("כתיבת הודעה ↓", "Write to us ↓")}</a> : undefined}>{locale === "en" ? ps.lineEn : ps.lineHe}</Notice>
      )}
      {flags.length > 0 && !["paid", "rejected", "cancelled"].includes(r.status) && (
        <Notice tone="warn" title={L("לטיפולך לפני התשלום", "To handle before payment")}>
          <ul className="mt-1 space-y-0.5">{flags.map((f) => <li key={f.code}>· {locale === "en" ? f.en : f.he}</li>)}</ul>
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card title={L("מעקב", "Timeline")} subtitle={L("אותו מעקב שהחברה רואה", "The same timeline the company sees")}>
          <ol className="relative space-y-4 border-s border-line ps-5">
            {tl.map((e, i) => (
              <li key={i} className="relative">
                <span className="absolute -start-[25px] top-0 flex h-5 w-[9px] items-center justify-center bg-surface"><span className={dot(e.tone, e.pending)} /></span>
                <div className="text-[13.5px] font-medium">{e.title}</div>
                <div className="text-[12px] text-ink-3"><span className="num">{dateTime(e.at)}</span>{e.sub ? <> · {e.sub}</> : null}</div>
              </li>
            ))}
            {pendingSteps.map((s, i) => (
              <li key={s.id} className="relative">
                <span className="absolute -start-[25px] top-0 flex h-5 w-[9px] items-center justify-center bg-surface"><span className={dot("neutral", true)} /></span>
                <div className={clsx("text-[13.5px]", i === 0 ? "font-medium" : "text-ink-3")}>{stepName(s.kind)}{i === 0 ? ` · ${L("ממתין", "pending")}` : ""}</div>
                <div className="text-[12px] text-ink-3">{s.approverName ?? "—"}{i === 0 && s.slaDueAt ? <> · {L("יעד", "target")} <span className="num">{date(s.slaDueAt)}</span></> : null}</div>
              </li>
            ))}
            {["approved", "scheduled"].includes(r.status) && !r.payments.some((p) => p.status === "planned") && (
              <li className="relative"><span className="absolute -start-[25px] top-0 flex h-5 w-[9px] items-center justify-center bg-surface"><span className={dot("neutral", true)} /></span><div className="text-[13.5px] text-ink-3">{L("תשלום", "Payment")}{r.dueDate ? ` · ${L("צפוי", "expected")} ${date(r.dueDate)}` : ""}</div></li>
            )}
          </ol>
        </Card>

        <div className="space-y-4">
          <Card title={L("פרטי הדרישה", "Request details")}>
            <KV rows={[
              [L("מספר חשבונית", "Invoice number"), <span key="i" className="ltr">{r.invoiceNumber}</span>],
              [L("תאריך חשבונית", "Invoice date"), <span key="d" className="num">{date(r.invoiceDate)}</span>],
              [L("חודש חיוב", "Billing month"), monthLabel(r.billingMonth, locale)],
              [L("לפני מע״מ", "Before VAT"), <span key="b" className="num">{money(r.amountBeforeVat, r.currency, { decimals: true })}</span>],
              [L("מע״מ", "VAT"), <span key="v" className="num">{money(r.vatAmount, r.currency, { decimals: true })}</span>],
              [L("סה״כ", "Total"), <span key="t" className="num font-semibold">{money(r.total, r.currency, { decimals: true })}</span>],
              ...(r.withholding > 0 ? [[L("ניכוי במקור", "Tax withheld"), <span key="w" className="num">−{money(r.withholding, r.currency, { decimals: true })}</span>] as [string, React.ReactNode], [L("לתשלום בפועל", "Net to be paid"), <span key="n" className="num">{money(r.netAmount, r.currency, { decimals: true })}</span>] as [string, React.ReactNode]] : []),
              [L("מועד תשלום צפוי", "Expected payment"), <span key="due" className="num">{date(r.dueDate)}</span>],
              ...(r.description ? [[L("תיאור", "Description"), r.description] as [string, React.ReactNode]] : []),
            ]} />
          </Card>
          <Card title={L("קבצים", "Files")} pad={false}>
            {docs.length === 0 ? <Empty title={L("אין קבצים", "No files")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {[...invoiceDocs, ...otherDocs].map((d, i) => (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px]">{d.name}</div>
                      <div className="text-[12px] text-ink-3">{DOC_TYPES[d.type]?.[locale === "en" ? 1 : 0] ?? d.type}{d.type === "invoice" && invoiceDocs.length > 1 ? ` · ${i === invoiceDocs.length - 1 ? L("גרסה עדכנית", "latest") : L("גרסה קודמת", "earlier")}` : ""} · <span className="num">{date(d.createdAt)}</span></div>
                    </div>
                    <a href={`/api/files/${d.id}?download`} className="btn btn-sm btn-ghost"><Download size={14} strokeWidth={1.6} />{L("הורדה", "Download")}</a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {canFix && (
        <div id="fix" className="scroll-mt-24"><Card title={L("תיקון והגשה מחדש", "Correct and resubmit")} subtitle={L("עדכנו את הפרטים ו/או צרפו חשבונית מתוקנת", "Update the details and/or attach a corrected invoice")}>
          <ResubmitForm requestId={r.id} currency={r.currency} vatApplies={r.currency === "ILS" && sup.entityType !== "exempt" && sup.entityType !== "foreign"} vatRate={org.vatRate}
            budgetRequired={budgetControlOn(sup, org)}
            budgets={budgets.map((b) => ({ id: b.id, label: `${b.project} · ${monthLabel(b.month, locale)}`, remaining: Math.max(0, b.budget - b.used), month: b.month }))}
            initial={{ invoiceNumber: r.invoiceNumber, invoiceDate: r.invoiceDate ? r.invoiceDate.toISOString().slice(0, 10) : "", billingMonth: r.billingMonth, before: r.amountBeforeVat.toFixed(2), vat: r.vatAmount.toFixed(2), description: r.description ?? "", budgetId: r.budgetId ?? "" }} />
        </Card></div>
      )}

      <div id="messages" className="scroll-mt-24"><Card title={L("הודעות", "Messages")} subtitle={L("שיחה עם החברה על הדרישה הזו", "Conversation with the company about this request")}>
        {messages.length === 0 ? <div className="pb-3 text-[13px] text-ink-3">{L("אין הודעות עדיין. אפשר לשאול שאלה או להוסיף הבהרה.", "No messages yet. You can ask a question or add a clarification.")}</div> : (
          <ul className="mb-4 space-y-2.5">
            {messages.map((m) => (
              <li key={m.id} className={clsx("flex", m.fromSupplier ? "justify-start" : "justify-end")}>
                <div className={clsx("max-w-[85%] rounded-[12px] px-3.5 py-2.5 text-[13.5px]", m.fromSupplier ? "bg-accent-100" : "bg-fill")}>
                  <div className="mb-0.5 text-[11.5px] text-ink-3">{m.fromSupplier ? m.authorName : m.authorName.includes("System") ? L("מערכת", "System") : m.authorName} · <span className="num">{dateTime(m.createdAt)}</span></div>
                  <div className="whitespace-pre-wrap">{m.text}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!["cancelled"].includes(r.status) && <MessageForm requestId={r.id} />}
      </Card></div>
    </div>
  );
}
