import Link from "next/link";
import { Pager, pageOf } from "@/components/Pager";
import { headers } from "next/headers";
import { requireUser, canView, canEdit, sees } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, pct, monthLabel, ym, ago } from "@/lib/format";
import { PageHeader, Card, Kpi, Pill, StatusPill, Empty, Avatar, Denied, ButtonLink, clsx } from "@/components/ui";
import { clientFinancials, emptyFin, checkClientLoss, CLIENT_STATUS, PARTNER_DIR, WATCH_PCT, } from "@/lib/clients";
import { NewClientButton, SyncCardcomButton } from "./ui";
import { FlagPill } from "./parts";

export const dynamic = "force-dynamic";

const SRC = ["all", "direct", "in", "out", "joint"] as const;

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ src?: string; page?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "clients")) return <Denied screen={L("לקוחות", "Clients")} locale={locale} />;
  const sp = await searchParams;
  const src = (SRC as readonly string[]).includes(sp.src ?? "") ? sp.src! : "all";
  const O = ctx.org.id;
  const month = ym();
  const profit = sees(ctx, "profit");
  const edit = canEdit(ctx, "clients");
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") || "http"}://${h.get("host")}`;

  const [clients, users, partners, fin, ccMonth, ccLastLog, ccLastTx] = await Promise.all([
    db.client.findMany({ where: { organizationId: O }, orderBy: [{ status: "asc" }, { number: "desc" }] }),
    db.user.findMany({ where: { organizationId: O, status: "active" }, select: { id: true, name: true, role: true } }),
    db.partner.findMany({ where: { organizationId: O }, orderBy: { code: "asc" } }),
    clientFinancials(O, month),
    db.cardcomTransaction.findMany({ where: { organizationId: O, date: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } }, select: { status: true } }),
    db.integrationLog.findFirst({ where: { organizationId: O, source: { startsWith: "Cardcom" } }, orderBy: { createdAt: "desc" } }),
    db.cardcomTransaction.findFirst({ where: { organizationId: O }, orderBy: { createdAt: "desc" } }),
  ]);
  // loss rule: every client at a loss has an open client_loss exception assigned to its owner (deduplicated)
  if (profit) for (const c of clients) if (fin[c.id]?.flag === "loss") await checkClientLoss(O, c.id, month);

  const uName = (id: string | null) => users.find((u) => u.id === id)?.name ?? "—";
  const pName = (id: string | null) => partners.find((p) => p.id === id)?.name ?? "";
  const srcOf = (c: (typeof clients)[number]) => (c.partnerId ? c.partnerDir || "in" : "direct");
  const counts = Object.fromEntries(SRC.map((s) => [s, s === "all" ? clients.length : clients.filter((c) => srcOf(c) === s).length]));
  const allRows = clients.filter((c) => src === "all" || srcOf(c) === src);
  const PAGE = 50;
  const page = Math.min(pageOf(sp.page), Math.max(1, Math.ceil(allRows.length / PAGE)));
  const rows = allRows.slice((page - 1) * PAGE, page * PAGE);

  const live = clients.filter((c) => c.status !== "inactive");
  const F = (id: string) => fin[id] ?? emptyFin;
  const revenue = clients.reduce((s, c) => s + F(c.id).revenue, 0);
  const cost = clients.reduce((s, c) => s + F(c.id).cost, 0);
  const margin = revenue - cost;
  const loss = live.filter((c) => F(c.id).flag === "loss").length;
  const watch = live.filter((c) => F(c.id).flag === "watch").length;
  const linkedSup = new Set<string>();
  const sbs = await db.supplierBudget.findMany({ where: { organizationId: O, month, clientId: { not: null }, status: "open" }, select: { supplierId: true } });
  sbs.forEach((b) => linkedSup.add(b.supplierId));
  const ccOk = ccMonth.filter((t) => t.status === "ok").length, ccFailed = ccMonth.filter((t) => t.status === "failed").length;
  const lastSync = [ccLastLog?.createdAt, ccLastTx?.createdAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0];
  const srcLabel: Record<string, string> = { all: L("הכל", "All"), direct: L("ישיר", "Direct"), in: L("דרך שותף", "Via partner"), out: L("הפנינו החוצה", "Referred out"), joint: L("משותף", "Joint") };
  const owners = users.filter((u) => ["clientmgr", "finmgr", "admin", "ceo", "cfo"].includes(u.role));

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`${L("תיקי לקוח ורווחיות", "Client files & profitability")} · ${monthLabel(month, locale)}`}
        title={L("לקוחות", "Clients")}
        subtitle={L("הכנסה מקארדקום מול עלות הספקים המקושרים — לכל לקוח, בכל חודש", "Cardcom revenue vs. linked supplier cost — per client, per month")}
        actions={<>
          {edit && <SyncCardcomButton />}
          <ButtonLink href="/partners" variant="ghost">{L("ניתוח שיתופי פעולה", "Partnership analysis")}</ButtonLink>
          {edit && <NewClientButton owners={owners.map((u) => ({ id: u.id, name: u.name }))} partners={partners.map((p) => ({ id: p.id, name: p.name }))} me={ctx.user.id} />}
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.25fr)]">
        <Kpi label={L("הכנסה חודשית", "Monthly revenue")} value={money(revenue)} sub={L("נגבה דרך קארדקום", "Collected via Cardcom")} />
        <Kpi label={L("עלות ספקים", "Supplier cost")} value={money(cost)} sub={`${linkedSup.size} ${L("ספקים מקושרים ללקוחות", "suppliers linked to clients")}`} />
        {profit ? (
          <>
            <Kpi label={L("רווח גולמי", "Gross margin")} value={money(margin)} tone={margin < 0 ? "bad" : undefined} sub={`${revenue ? pct((margin / revenue) * 100) : "—"} · ${L("לפני עלויות פנימיות", "before internal costs")}`} />
            <Kpi label={L("לקוחות בהפסד", "Clients at a loss")} value={loss} tone={loss ? "bad" : undefined} sub={`${watch} ${L(`בשיעור רווח נמוך (<${WATCH_PCT}%)`, `with low margin (<${WATCH_PCT}%)`)}`} />
          </>
        ) : (
          <>
            <Kpi label={L("לקוחות פעילים", "Active clients")} value={clients.filter((c) => c.status === "active").length} sub={`${clients.length} ${L("בסך הכל", "in total")}`} />
            <Kpi label={L("רווחיות", "Profitability")} value="—" sub={L("אין הרשאה לנתוני רווח", "No access to profit data")} />
          </>
        )}
        <div className="card card-pad col-span-2 min-w-0 lg:col-span-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] text-ink-3">{L("קארדקום", "Cardcom")}</span>
            <span className="ms-auto"><Pill tone={ccLastTx ? "ok" : "neutral"} shape={ccLastTx ? "solid" : "hollow"}>{ccLastTx ? L("מחובר", "Connected") : L("ממתין לעסקה ראשונה", "Awaiting first transaction")}</Pill></span>
          </div>
          <div className="mt-1.5 text-[15px] font-medium"><span className="num">{ccOk}</span> {L("עסקאות החודש", "transactions this month")}</div>
          <div className="mt-1 text-[12px] text-ink-3">
            {L("סנכרון אחרון", "Last sync")} {lastSync ? ago(lastSync, locale) : "—"} · <span className={clsx(ccFailed && "text-bad-ink")}><span className="num">{ccFailed}</span> {L("נדחו", "declined")}</span>
          </div>
          <div className="mt-2 truncate text-[11.5px] text-ink-3" title={`${base}/api/webhooks/cardcom?org=${ctx.org.code}`}>{L("כתובת לעדכונים", "Update URL")}: <span className="ltr">{`${base}/api/webhooks/cardcom?org=${ctx.org.code}`}</span></div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12.5px] text-ink-3">{L("מקור לקוח", "Client source")}</span>
        {SRC.map((s) => (
          <Link key={s} href={s === "all" ? "/clients" : `/clients?src=${s}`} className="chip" aria-current={src === s ? "page" : undefined}>{srcLabel[s]} <span className="n num">{counts[s]}</span></Link>
        ))}
      </div>

      <div className="card">
        {clients.length === 0 ? (
          <Empty title={L("עדיין אין לקוחות", "No clients yet")} body={L("פתחו תיק לקוח ראשון, או חברו CRM דרך ה־API בהגדרות → אינטגרציות.", "Open a first client file, or connect a CRM via the API in Settings → Integrations.")}
            action={edit ? <NewClientButton owners={owners.map((u) => ({ id: u.id, name: u.name }))} partners={partners.map((p) => ({ id: p.id, name: p.name }))} me={ctx.user.id} /> : undefined} />
        ) : rows.length === 0 ? (
          <Empty title={L("אין לקוחות במקור הזה", "No clients from this source")} body={`${L("סינון פעיל", "Active filter")}: ${srcLabel[src]}`} action={<ButtonLink href="/clients" size="sm">{L("ניקוי סינון", "Clear filter")}</ButtonLink>} />
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{L("לקוח", "Client")}</th><th>{L("מקור", "Source")}</th><th>{L("מנהל לקוח", "Owner")}</th><th>{L("סטטוס", "Status")}</th>
                  <th className="text-end">{L("ריטיינר", "Retainer")}</th><th className="text-end">{L("הכנסה חודשית", "Revenue")}</th>
                  {profit && <><th className="text-end">{L("עלות ספקים", "Supplier cost")}</th><th className="text-end">{L("רווח", "Margin")}</th><th className="text-end">%</th><th>{L("מצב", "Flag")}</th></>}
                </tr>
              </thead>
              <tbody>
                {rows.map((c, i) => {
                  const f = F(c.id);
                  const s = srcOf(c);
                  return (
                    <tr key={c.id} className={clsx(profit && f.flag === "loss" && "bg-bad-bg/40")}>
                      <td>
                        <Link href={`/clients/${c.id}`} className="flex items-center gap-3 hover:text-accent">
                          <Avatar name={c.name} tone={i} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{c.name}</span>
                            <span className="block text-[12px] text-ink-3"><span className="ltr">{c.number}</span> · {f.suppliers} {L("ספקים", "suppliers")}</span>
                          </span>
                        </Link>
                      </td>
                      <td>{s === "direct" ? <span className="text-ink-2">{L("ישיר", "Direct")}</span> : <span><span className="block">{pName(c.partnerId)}</span><span className="text-[12px] text-ink-3">{locale === "en" ? PARTNER_DIR[s]?.[1] : PARTNER_DIR[s]?.[0]}</span></span>}</td>
                      <td>{uName(c.ownerId)}</td>
                      <td><StatusPill map={CLIENT_STATUS} value={c.status} locale={locale} /></td>
                      <td className="text-end"><span className="num">{money(c.retainer, c.currency)}</span></td>
                      <td className="text-end"><span className="num">{money(f.revenue)}</span></td>
                      {profit && <>
                        <td className="text-end"><span className="num">{money(f.cost)}</span></td>
                        <td className={clsx("text-end", f.margin < 0 && "text-bad-ink")}><span className="num font-medium">{money(f.margin)}</span></td>
                        <td className={clsx("text-end", f.flag === "loss" ? "text-bad-ink" : f.flag === "watch" ? "text-warn-ink" : "")}><span className="num">{f.marginPct === null ? "—" : pct(f.marginPct)}</span></td>
                        <td><FlagPill f={f} L={L} /></td>
                      </>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Pager page={page} total={allRows.length} size={PAGE} href={(n) => `/clients?${src !== "all" ? `src=${src}&` : ""}page=${n}`} prev={L("הקודם", "Previous")} next={L("הבא", "Next")} />
          </div>
        )}
      </div>
      {profit && <p className="text-[12.5px] text-ink-3">{L(`הכלל: שיעור רווח מתחת ל־${WATCH_PCT}% מסומן לתשומת לב, רווח שלילי נחשב הפסד ומוצג באדום בכל המסכים ופותח חריגה למנהל הלקוח.`, `Rule: margin below ${WATCH_PCT}% is flagged for attention; a negative margin is a loss, shown in red everywhere, and opens an exception for the client owner.`)}</p>}
    </div>
  );
}
