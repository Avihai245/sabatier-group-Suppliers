import { InsightsTabs } from "@/components/SectionTabs";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser, canView } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, ym, addMonths, date, daysBetween } from "@/lib/format";
import { Card, Kpi, PageHeader, ButtonLink, Empty, Denied, Pill, Notice, clsx } from "@/components/ui";
import { deptLabel } from "@/lib/status";
import { reqScope, deptLimit, toIls, amtIls, IN_APPROVAL, READY } from "@/lib/insight";

type Kind = "approved" | "expected" | "overdue" | "paid";
type Item = { id: string; day: string; kind: Kind; label: string; sub: string; ils: number; amount: number; currency: string; href?: string };

const compact = (n: number) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + "K" : String(Math.round(n)));
const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "analytics")) return <Denied screen={L("יומן פיננסי", "Financial calendar")} locale={locale} />;
  const sp = await searchParams;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m ?? "") ? sp.m! : ym(today);
  const [Y, M] = month.split("-").map(Number);
  const start = new Date(Y, M - 1, 1), end = new Date(Y, M, 1);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") && sp.d!.startsWith(month) ? sp.d! : month === ym(today) ? dayKey(today) : null;
  const rate = ctx.org.usdRate;
  const scope = reqScope(ctx);
  const limit = deptLimit(ctx);
  const in14 = new Date(today.getTime() + 15 * 86400000);
  const seePay = canView(ctx, "payments");

  const [due, paidInMonth, recurring, readyAll, upcoming] = await Promise.all([
    db.paymentRequest.findMany({ where: { ...scope, status: { in: [...IN_APPROVAL, ...READY, "failed"] }, dueDate: { gte: start, lt: end } }, include: { supplier: { select: { name: true } } } }),
    db.paymentRequest.findMany({ where: { ...scope, status: "paid", paidAt: { gte: start, lt: end } }, include: { supplier: { select: { name: true } } } }),
    db.recurringCommitment.findMany({ where: { organizationId: ctx.org.id, active: true, ...(limit ? { supplier: { department: { in: limit } } } : {}) }, include: { supplier: { select: { name: true } } } }),
    db.paymentRequest.findMany({ where: { ...scope, status: { in: READY } }, select: { total: true, currency: true, rateAtApproval: true } }),
    db.paymentRequest.findMany({ where: { ...scope, status: { in: [...IN_APPROVAL, ...READY, "failed"] }, dueDate: { lt: in14 } }, include: { supplier: { select: { name: true } } }, orderBy: { dueDate: "asc" } }),
  ]);
  // recurring commitments without a request in the queue for this month are "expected"
  const existing = await db.paymentRequest.findMany({ where: { organizationId: ctx.org.id, billingMonth: month, source: "recurring" }, select: { supplierId: true } });

  const classify = (r: { status: string; dueDate: Date | null }): Kind => (r.dueDate && r.dueDate < today ? "overdue" : READY.includes(r.status) ? "approved" : "expected");
  const items: Item[] = [
    ...due.map((r) => ({ id: r.id, day: dayKey(r.dueDate!), kind: classify(r), label: r.supplier.name, sub: r.number, ils: toIls(r, rate), amount: r.total, currency: r.currency, href: seePay ? `/payments/${r.id}` : undefined })),
    ...paidInMonth.map((r) => ({ id: "p" + r.id, day: dayKey(r.paidAt!), kind: "paid" as Kind, label: r.supplier.name, sub: r.number, ils: toIls(r, rate), amount: r.total, currency: r.currency, href: seePay ? `/payments/${r.id}` : undefined })),
    ...recurring.filter((c) => c.startMonth <= month && (!c.endMonth || c.endMonth >= month) && !existing.some((e) => e.supplierId === c.supplierId)).map((c) => {
      const dd = new Date(Y, M - 1, Math.min(c.dayOfMonth, new Date(Y, M, 0).getDate()));
      return { id: "c" + c.id, day: dayKey(dd), kind: "expected" as Kind, label: c.supplier.name, sub: `${L("התחייבות קבועה", "Recurring")} · ${c.name}`, ils: amtIls(c.amount, c.currency, rate), amount: c.amount, currency: c.currency };
    }).filter((i) => i.day >= dayKey(today)),
  ];
  const byDay = new Map<string, Item[]>();
  for (const i of items) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);
  for (const v of byDay.values()) v.sort((a, b) => b.ils - a.ils);

  const paidTotal = paidInMonth.reduce((s, r) => s + toIls(r, rate), 0);
  const openTotal = readyAll.reduce((s, r) => s + toIls(r, rate), 0);
  const flow14 = upcoming.filter((r) => r.status !== "failed").reduce((s, r) => s + toIls(r, rate), 0);
  const monthDue = items.filter((i) => i.kind !== "paid").reduce((s, i) => s + i.ils, 0);

  // grid: weeks start on Sunday (Israel)
  const lead = start.getDay();
  const daysIn = new Date(Y, M, 0).getDate();
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const wd = locale === "en" ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
  const KIND: Record<Kind, { he: string; en: string; tone: "ok" | "info" | "bad" | "neutral"; color: string; shape: "half" | "hollow" | "cross" | "solid" }> = {
    approved: { he: "מאושר לתשלום", en: "Approved for payment", tone: "ok", color: "var(--ok)", shape: "half" },
    expected: { he: "צפוי", en: "Expected", tone: "info", color: "var(--accent)", shape: "hollow" },
    overdue: { he: "באיחור", en: "Overdue", tone: "bad", color: "var(--bad)", shape: "cross" },
    paid: { he: "שולם", en: "Paid", tone: "neutral", color: "var(--ink-3)", shape: "solid" },
  };
  const href = (o: Record<string, string>) => `/calendar?${new URLSearchParams(o)}`;
  const selItems = selected ? byDay.get(selected) ?? [] : [];
  const upcomingList = upcoming.map((r) => ({ r, kind: classify(r), d: r.dueDate ? daysBetween(today, r.dueDate) : 0 }));
  const isRtl = locale !== "en";
  const Prev = isRtl ? ChevronRight : ChevronLeft, Next = isRtl ? ChevronLeft : ChevronRight;

  return (
    <div className="space-y-6">
      <InsightsTabs current="/calendar" />
      <PageHeader
        kicker={L("דוחות ותובנות", "Reports & insights")}
        title={`${L("יומן פיננסי", "Financial calendar")} · ${monthLabel(month, locale)}`}
        subtitle={`${L("לתשלום בחודש", "Due this month")} ${money(monthDue)} · ${money(openTotal)} ${L("מאושר וטרם שולם", "approved, not yet paid")}`}
        actions={<>
          {canView(ctx, "finance") && <ButtonLink href="/finance">{L("ביצוע תשלומים", "Payment execution")}</ButtonLink>}
          {canView(ctx, "finance") && <ButtonLink href="/finance/batches">{L("אצוות תשלום", "Payment batches")}</ButtonLink>}
        </>}
      />
      {limit && <Notice tone="info">{L("מוצגים מועדי המחלקות שלך בלבד", "Showing your departments only")}: {limit.map((d) => deptLabel(d, locale)).join(", ")}</Notice>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi label={`${L("שולם", "Paid")} · ${monthLabel(month, locale)}`} value={money(paidTotal)} sub={`${paidInMonth.length} ${L("תשלומים", "payments")}`} />
        <Kpi label={L("מאושר וטרם שולם", "Approved, not paid")} value={money(openTotal)} sub={`${readyAll.length} ${L("דרישות", "requests")}`} href={canView(ctx, "finance") ? "/finance" : undefined} />
        <Kpi label={L("תזרים 14 יום", "14-day outflow")} value={money(flow14)} sub={`${upcoming.length} ${L("מועדים כולל באיחור", "due dates incl. overdue")}`} tone={upcomingList.some((u) => u.kind === "overdue") ? "warn" : undefined} />
      </div>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.8fr)_minmax(340px,1fr)]">
        <Card title={monthLabel(month, locale)} pad={false}
          actions={<div className="flex items-center gap-1">
            <Link className="btn btn-ghost btn-sm btn-icon" href={href({ m: addMonths(month, -1) })} scroll={false} aria-label={L("חודש קודם", "Previous month")}><Prev size={16} strokeWidth={1.6} /></Link>
            {month !== ym(today) && <Link className="btn btn-ghost btn-sm" href="/calendar" scroll={false}>{L("היום", "Today")}</Link>}
            <Link className="btn btn-ghost btn-sm btn-icon" href={href({ m: addMonths(month, 1) })} scroll={false} aria-label={L("חודש הבא", "Next month")}><Next size={16} strokeWidth={1.6} /></Link>
          </div>}>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-line px-5 py-2.5 text-[12px] text-ink-2">
            {(["approved", "expected", "overdue", "paid"] as Kind[]).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><i className={`dot dot-${KIND[k].shape}`} style={{ color: KIND[k].color }} />{L(KIND[k].he, KIND[k].en)}</span>)}
          </div>
          <div className="grid grid-cols-7 border-b border-line text-center text-[11.5px] text-ink-3">{wd.map((w) => <div key={w} className="py-2">{w}</div>)}</div>
          <div className="grid grid-cols-7">
            {cells.map((d, i) => {
              if (!d) return <div key={i} className="min-h-[96px] border-b border-e border-line bg-fill/30" />;
              const key = `${month}-${pad(d)}`;
              const list = byDay.get(key) ?? [];
              const isToday = key === dayKey(today), isSel = key === selected;
              const sum = list.filter((x) => x.kind !== "paid").reduce((s, x) => s + x.ils, 0);
              return (
                <Link key={i} href={href({ m: month, d: key })} scroll={false} aria-current={isSel ? "date" : undefined}
                  className={clsx("group min-h-[96px] border-b border-e border-line p-1.5 transition-colors hover:bg-fill/60", isSel && "bg-accent-50 ring-1 ring-inset ring-[var(--accent)]")}>
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <span className={clsx("num grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12px]", isToday ? "font-semibold text-white" : "text-ink-2")} style={isToday ? { background: "var(--accent-solid)" } : undefined}>{d}</span>
                    {sum > 0 && <span className="num text-[10.5px] text-ink-3">₪{compact(sum)}</span>}
                  </div>
                  <div className="space-y-0.5">
                    {list.slice(0, 3).map((x) => (
                      <div key={x.id} className="flex items-center gap-1 truncate rounded px-1 text-[11px] leading-[18px]" style={{ background: x.kind === "overdue" ? "var(--bad-bg)" : x.kind === "paid" ? "transparent" : "var(--fill)", color: x.kind === "overdue" ? "var(--bad-ink)" : x.kind === "paid" ? "var(--ink-3)" : "var(--ink-2)" }}>
                        <i className={`dot dot-${KIND[x.kind].shape} shrink-0`} style={{ color: KIND[x.kind].color, width: 6, height: 6 }} />
                        <span className="num shrink-0">{x.currency === "USD" ? "$" : "₪"}{compact(x.amount)}</span>
                        <span className="truncate">· {x.label}</span>
                      </div>
                    ))}
                    {list.length > 3 && <div className="px-1 text-[11px] text-ink-3">+{list.length - 3} {L("נוספים", "more")}</div>}
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>

        <div className="grid content-start gap-4 lg:grid-cols-2 2xl:grid-cols-1">
          <Card title={selected ? `${L("מועדים ב־", "Due on ")}${date(selected)}` : L("בחרו יום", "Pick a day")} subtitle={selItems.length ? money(selItems.filter((x) => x.kind !== "paid").reduce((s, x) => s + x.ils, 0)) + " " + L("לתשלום", "to pay") : undefined} pad={false}>
            {!selected ? <Empty title={L("לחצו על יום בלוח", "Click a day in the grid")} body={L("יוצגו כל התשלומים של אותו יום.", "All payments of that day will be listed.")} /> :
              selItems.length === 0 ? <Empty title={L("אין מועדי תשלום ביום זה", "Nothing due on this day")} /> : (
                <ul className="divide-y divide-[var(--line)]">
                  {selItems.map((x) => {
                    const body = (<>
                      <div className="min-w-0 flex-1"><div className="truncate text-[13.5px]">{x.label}</div><div className="truncate text-[12px] text-ink-3"><span className="ltr">{x.sub}</span></div></div>
                      <Pill tone={KIND[x.kind].tone} shape={KIND[x.kind].shape}>{L(KIND[x.kind].he, KIND[x.kind].en)}</Pill>
                      <span className="num w-24 text-end text-[13px]">{money(x.amount, x.currency)}</span>
                    </>);
                    return <li key={x.id}>{x.href ? <Link href={x.href} className="flex items-center gap-3 px-5 py-2.5 hover:bg-fill/60">{body}</Link> : <div className="flex items-center gap-3 px-5 py-2.5">{body}</div>}</li>;
                  })}
                </ul>
              )}
          </Card>
          <Card title={L("מועדים קרובים", "Upcoming")} subtitle={L("14 הימים הקרובים וכל מה שבאיחור", "Next 14 days and everything overdue")} pad={false}>
            {upcomingList.length === 0 ? <Empty tone="positive" title={L("אין מועדי תשלום קרובים", "No upcoming due dates")} body={L("אין גם תשלומים באיחור.", "Nothing is overdue either.")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {upcomingList.map(({ r, kind, d }) => {
                  const body = (<>
                    <span className={clsx("w-[86px] shrink-0 text-[12px]", kind === "overdue" ? "text-bad-ink" : "text-ink-3")}>{kind === "overdue" ? L(`באיחור ${-d} ימים`, `${-d}d overdue`) : d === 0 ? L("היום", "Today") : <span className="num">{date(r.dueDate).slice(0, 5)}</span>}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px]">{r.supplier.name}</span>
                    <i className={`dot dot-${KIND[kind].shape}`} style={{ color: KIND[kind].color }} title={L(KIND[kind].he, KIND[kind].en)} />
                    <span className="num w-24 text-end text-[13px]">{money(r.total, r.currency)}</span>
                  </>);
                  return <li key={r.id}>{seePay ? <Link href={`/payments/${r.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-fill/60">{body}</Link> : <div className="flex items-center gap-3 px-5 py-2.5">{body}</div>}</li>;
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
