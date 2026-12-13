import Link from "next/link";
import { requireUser, canView, canEdit, can, sees } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, date } from "@/lib/format";
import { PageHeader, Card, ButtonLink, Denied } from "@/components/ui";
import { REQUEST_STATUS, deptLabel, label } from "@/lib/status";
import { supplierBlockers } from "@/lib/engine/validation";
import { remainingOf, maskAccount, pullPendingBankFromBatches } from "@/lib/payops";
import { FinanceTable, type FRow } from "./FinanceClient";

const QUEUES = ["finance", "ready", "scheduled", "today", "overdue", "failed", "blocked", "paid"] as const;

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "finance")) return <Denied screen={L("ביצוע תשלומים", "Payments desk")} locale={locale} />;
  const sp = await searchParams;
  const O = ctx.org.id;
  await pullPendingBankFromBatches(O); // F3: pending bank change → out of unpaid batches (idempotent)
  const startToday = new Date(new Date().setHours(0, 0, 0, 0));
  const endToday = new Date(startToday.getTime() + 86400000);
  const monthStart = new Date(startToday.getFullYear(), startToday.getMonth(), 1);
  const reqs = await db.paymentRequest.findMany({
    // an approved credit note is not paid out — it waits to be offset against an invoice on the request screen
    where: { organizationId: O, OR: [{ status: "finance" }, { kind: "invoice", status: { in: ["approved", "scheduled", "failed"] } }, { kind: "invoice", status: "paid", paidAt: { gte: monthStart } }] },
    include: { supplier: { include: { bankAccounts: { where: { status: "active" } } } }, steps: { where: { decision: "approved" }, select: { decidedById: true } }, payments: { where: { status: "planned" }, include: { batch: true } } },
    orderBy: [{ dueDate: "asc" }],
  });
  const blockersById = new Map<string, string[]>();
  const payable = reqs.filter((x) => ["approved", "scheduled", "failed"].includes(x.status));
  const bySupplier = await supplierBlockers(payable.map((r) => r.supplierId));
  for (const r of payable) {
    const b = bySupplier.get(r.supplierId) ?? [];
    if (b.length) blockersById.set(r.id, b.map((x) => (locale === "en" ? x.en : x.he)));
  }
  const inQ: Record<(typeof QUEUES)[number], (r: (typeof reqs)[number]) => boolean> = {
    finance: (r) => r.status === "finance",
    ready: (r) => r.status === "approved",
    scheduled: (r) => r.status === "scheduled",
    today: (r) => ["approved", "scheduled"].includes(r.status) && !!r.dueDate && r.dueDate >= startToday && r.dueDate < endToday,
    overdue: (r) => ["finance", "approved", "scheduled", "failed"].includes(r.status) && !!r.dueDate && r.dueDate < startToday,
    failed: (r) => r.status === "failed",
    blocked: (r) => blockersById.has(r.id),
    paid: (r) => r.status === "paid",
  };
  const qp = (sp.q ?? "ready") as (typeof QUEUES)[number];
  const q = QUEUES.includes(qp) ? qp : "ready";
  const list = reqs.filter(inQ[q]);
  const labels: Record<string, string> = {
    finance: L("ממתין לאישור כספים", "Finance approval"), ready: L("מוכן לתשלום", "Ready to pay"), scheduled: L("נקבע לתשלום (באצווה)", "Scheduled (in batch)"),
    today: L("לתשלום היום", "Due today"), overdue: L("באיחור", "Overdue"), failed: L("תשלום נכשל", "Payment failed"), blocked: L("חסום לתשלום", "Blocked from payment"), paid: L("שולם החודש", "Paid this month"),
  };
  const canPay = canEdit(ctx, "finance") && (can(ctx, "pay") || ctx.realRole === "admin");
  const canBatch = canEdit(ctx, "finance") && can(ctx, "batch");
  const showBank = sees(ctx, "bank");
  const rows: FRow[] = list.map((r) => {
    const b = r.supplier.bankAccounts[0];
    const planned = r.payments[0];
    const rem = remainingOf(r);
    return {
      id: r.id, number: r.number, supplier: r.supplier.name, dept: deptLabel(r.department, locale), invoice: r.invoiceNumber,
      amount: money(r.total, r.currency), remaining: rem, remainingLabel: money(rem, r.currency, { decimals: rem % 1 !== 0 }), currency: r.currency, remainingIls: r.currency === "USD" ? 0 : rem, remainingUsd: r.currency === "USD" ? rem : 0,
      wh: r.withholding ? money(r.withholding, r.currency) : "—", partial: r.paidAmount > 0 && r.status !== "paid",
      // bank name first: "מזרחי טפחות (20) · 461 · ••••1409"
      bank: b ? `${b.bankName}${b.bankCode ? ` (${b.bankCode})` : ""} · ${b.branch ?? "—"} · ${showBank ? `\u2066${b.iban || b.accountNumber}\u2069` : maskAccount(b.iban || b.accountNumber)}` : L("אין חשבון מאומת", "No verified account"),
      due: date(r.dueDate), overdue: !!r.dueDate && r.dueDate < startToday && r.status !== "paid",
      status: r.status, statusLabel: label(REQUEST_STATUS, r.status, locale), tone: REQUEST_STATUS[r.status]?.tone ?? "neutral", shape: REQUEST_STATUS[r.status]?.shape ?? "hollow",
      blockNote: blockersById.get(r.id)?.join(" · ") ?? "", iApproved: r.steps.some((s) => s.decidedById === ctx.user.id),
      batch: planned?.batch ? { id: planned.batch.id, number: planned.batch.number } : null, failReason: r.status === "failed" ? r.holdReason ?? "" : "",
    };
  });
  const sumIls = list.filter((r) => r.currency !== "USD").reduce((a, r) => a + (q === "paid" ? r.paidAmount : remainingOf(r)), 0);
  const sumUsd = list.filter((r) => r.currency === "USD").reduce((a, r) => a + (q === "paid" ? r.paidAmount : remainingOf(r)), 0);
  const draftBatches = await db.paymentBatch.count({ where: { organizationId: O, status: { in: ["draft", "exported"] } } });

  return (
    <div className="space-y-5">
      <PageHeader title={L("ביצוע תשלומים", "Payments desk")}
        subtitle={L("אחרי שמנהל אישר שהעבודה בוצעה, הדרישה מגיעה לכאן: אישור כספי, בדיקת בנק וניכוי מס, ואז ביצוע ההעברה בפועל", "Once a manager confirms the work, the request lands here: finance approval, bank and withholding checks, then the actual transfer")}
        actions={<ButtonLink href="/finance/batches">{L("אצוות תשלום", "Payment batches")}{draftBatches > 0 && <span className="num ms-1 rounded-full bg-fill-2 px-1.5 text-[11px]">{draftBatches}</span>}</ButtonLink>} />
      <div className="grid gap-5 2xl:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <nav className="card flex flex-wrap gap-1 p-2 2xl:block">
            <div className="kicker w-full px-2.5 pb-1.5 pt-1">{L("תורי עבודה", "Work queues")}</div>
            {QUEUES.map((k) => {
              const n = reqs.filter(inQ[k]).length;
              return (
                <Link key={k} href={`/finance?q=${k}`} scroll={false} aria-current={k === q ? "page" : undefined}
                  className={`flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13.5px] 2xl:w-full ${k === q ? "bg-accent-100 font-medium text-ink" : "text-ink-2 hover:bg-fill"}`}>
                  <span className="flex-1">{labels[k]}</span>
                  <span className={`num rounded-full px-1.5 text-[11px] ${n && ["overdue", "failed", "blocked"].includes(k) ? "bg-bad-bg text-bad-ink" : "bg-fill-2 text-ink-3"}`}>{n}</span>
                </Link>
              );
            })}
          </nav>
          <Card title={L("הפרדת סמכויות", "Segregation of duties")} className="hidden 2xl:block">
            <p className="text-[13px] leading-relaxed text-ink-2">{L("מי שאישר את הדרישה אינו יכול לסמן אותה כשולמה. הכלל נאכף בשרת ולא בממשק.", "Whoever approved a request cannot mark it paid. The rule is enforced on the server, not only in the UI.")}</p>
          </Card>
        </aside>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="text-[18px]">{labels[q]}</h2>
            <span className="text-[13px] text-ink-3">{list.length === 1 ? L("דרישה אחת", "1 request") : <><span className="num">{list.length}</span> {L("דרישות", "requests")}</>} · <span className="num">{money(sumIls)}</span>{sumUsd > 0 && <> · <span className="num">{money(sumUsd, "USD")}</span></>}</span>
            <span className="text-[12.5px] text-ink-3 2xl:hidden">{L("הפרדת סמכויות: מי שאישר דרישה אינו יכול לסמן אותה כשולמה (נאכף בשרת).", "Segregation of duties: whoever approved a request cannot mark it paid (enforced on the server).")}</span>
          </div>
          <FinanceTable rows={rows} queue={q} canPay={canPay} canBatch={canBatch} />
        </div>
      </div>
    </div>
  );
}
