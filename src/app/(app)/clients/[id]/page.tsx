import { hasMediaAccess } from "@/app/(app)/media-budgets/access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, sees } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { plural } from "@/lib/plural";
import { money, pct, monthLabel, ym, addMonths, date, dateTime, ago } from "@/lib/format";
import { PageHeader, Card, Kpi, Pill, StatusPill, Empty, Avatar, Denied, Tabs, Bar, Notice, ButtonLink, clsx } from "@/components/ui";
import { Bars } from "@/components/charts";
import { EXCEPTION_TYPES, SEVERITY, catLabel, pair } from "@/lib/status";
import {
  clientFinancials, clientBudgets, budgetCost, emptyFin, checkClientLoss, partnerCut, CLIENT_STATUS, PARTNER_DIR, PAY_METHODS, REMINDER_KINDS,
  FIELD_CATALOG, FIELD_TYPES, FIELD_GROUPS, WATCH_PCT,
} from "@/lib/clients";
import { FlagPill } from "../parts";
import { SyncCardcomButton } from "../ui";
import { StatusSeg, PartnerEditor, EditClientButton, AddFieldButton, MediaBudgetForm, LinkSupplierButton, UnlinkButton, ThreadForm, ReminderButton, ReminderOps } from "./ui";

export const dynamic = "force-dynamic";

export default async function ClientFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "clients")) return <Denied screen={L("לקוחות", "Clients")} locale={locale} />;
  const { id } = await params;
  const { tab: tabQ } = await searchParams;
  const O = ctx.org.id;
  const c = await db.client.findFirst({ where: { id, organizationId: O } });
  if (!c) notFound();
  const edit = canEdit(ctx, "clients");
  const profit = sees(ctx, "profit");
  const month = ym();
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5));

  if (profit) await checkClientLoss(O, c.id, month);

  const [users, partners, defs, statusLog, txs, budgets, msgs, reminders, media, mediaLog, camps, exceptions, suppliers, closedMonth] = await Promise.all([
    db.user.findMany({ where: { organizationId: O, status: "active" }, select: { id: true, name: true, role: true } }),
    db.partner.findMany({ where: { organizationId: O }, orderBy: { code: "asc" } }),
    db.clientField.findMany({ where: { organizationId: O }, orderBy: { order: "asc" } }),
    db.clientStatusLog.findMany({ where: { clientId: c.id }, orderBy: { createdAt: "desc" } }),
    db.cardcomTransaction.findMany({ where: { organizationId: O, clientId: c.id }, orderBy: { date: "desc" }, take: 100 }),
    clientBudgets(O, month, [c.id]),
    db.message.findMany({ where: { organizationId: O, entityType: "client", entityId: c.id }, orderBy: { createdAt: "asc" } }),
    db.clientReminder.findMany({ where: { organizationId: O, clientId: c.id }, orderBy: [{ done: "asc" }, { when: "asc" }] }),
    db.mediaBudget.findUnique({ where: { clientId_month: { clientId: c.id, month } } }),
    db.mediaBudgetLog.findMany({ where: { organizationId: O, clientId: c.id, scope: { in: ["month", "onward"] } }, orderBy: { createdAt: "desc" }, take: 6 }),
    db.campaign.findMany({ where: { organizationId: O, clientId: c.id, month }, orderBy: { spend: "desc" } }),
    db.exception.findMany({ where: { organizationId: O, clientId: c.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.supplier.findMany({ where: { organizationId: O, status: { in: ["active", "hold"] } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.mediaMonthClose.findUnique({ where: { organizationId_month: { organizationId: O, month } } }),
  ]);
  const history = await Promise.all(months.map(async (m) => (await clientFinancials(O, m, [c.id]))[c.id] ?? emptyFin));
  const fin = history[history.length - 1];
  const values = j<Record<string, string>>(c.values, {});
  const uName = (uid: string | null) => users.find((u) => u.id === uid)?.name ?? "—";
  const partner = partners.find((p) => p.id === c.partnerId);
  const cut = partnerCut(c, fin.revenue);
  const unchanged = statusLog.length <= 1;
  const tabs = [
    { key: "overview", label: L("סקירה", "Overview") },
    { key: "payments", label: L("תשלומים", "Payments"), count: txs.length },
    { key: "suppliers", label: L("ספקים", "Suppliers"), count: budgets.filter((b) => b.status === "open").length },
    ...(profit ? [{ key: "profit", label: L("רווחיות", "Profitability") }] : []),
    { key: "thread", label: L("שיחה פנימית", "Internal thread"), count: msgs.length },
    { key: "reminders", label: L("תזכורות", "Reminders"), count: reminders.filter((r) => !r.done).length },
    { key: "history", label: L("היסטוריית סטטוס", "Status history") },
  ];
  const tab = tabs.some((t) => t.key === tabQ) ? tabQ! : "overview";
  const groupLabel = Object.fromEntries(Object.entries(FIELD_GROUPS).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]]));
  const fieldDefs = defs.map((d) => ({ key: d.key, label: locale === "en" ? d.labelEn || d.label : d.label, type: d.type, group: d.group, options: j<string[]>(d.options, []) }));
  const fmtVal = (type: string, v: string | undefined) => {
    if (v === undefined || v === "") return "—";
    if (type === "currency") return money(Number(v), c.currency);
    if (type === "percent") return pct(Number(v), 1).replace(/\.0%$/, "%");
    if (type === "date") return date(v);
    if (type === "bool") return v === "true" ? L("כן", "Yes") : L("לא", "No");
    return v;
  };
  const adSpend = camps.reduce((s, x) => s + x.spend, 0);
  const mediaOk = hasMediaAccess(ctx);
  const approved = media?.approved ?? c.mediaBudget;
  const spent = media?.spent ?? adSpend;
  const usePct = approved > 0 ? (spent / approved) * 100 : 0;
  // one "used" figure (the media budget's); when the assigned campaigns add up differently, the gap is named
  const gap = media && Math.abs(spent - adSpend) >= 1 ? spent - adSpend : 0;
  const owners = users.filter((u) => ["clientmgr", "finmgr", "admin", "ceo", "cfo"].includes(u.role)).map((u) => ({ id: u.id, name: u.name }));
  const lastStatus = statusLog[0];

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: "/clients", label: L("לקוחות", "Clients") }}
        kicker={<span className="ltr">{c.number}</span>}
        title={<span className="flex items-center gap-3"><Avatar name={c.name} size="lg" />{c.name}{profit && fin.flag !== "none" && <FlagPill f={fin} L={L} />}</span>}
        subtitle={[values.contact, values.email, `${L("מנהל לקוח", "Owner")} ${uName(c.ownerId)}`, c.since ? `${L("מאז", "Since")} ${monthLabel(ym(c.since), locale)}` : null, c.cardcomId ? `${L("קארדקום", "Cardcom")} ${c.cardcomId}` : null].filter(Boolean).join(" · ")}
        actions={edit ? <EditClientButton c={{ id: c.id, name: c.name, retainer: c.retainer, cardcomId: c.cardcomId, ownerId: c.ownerId, currency: c.currency }} owners={owners} defs={fieldDefs} values={values} groupLabel={groupLabel} /> : undefined}
      />

      <div className="card card-pad flex flex-wrap items-center gap-x-8 gap-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[12.5px] text-ink-3">{L("סטטוס לקוח", "Client status")}</span>
          {edit ? <StatusSeg id={c.id} status={c.status} /> : <StatusPill map={CLIENT_STATUS} value={c.status} locale={locale} />}
          <span className="text-[12.5px] text-ink-3">
            {unchanged ? L("הסטטוס לא השתנה מאז יצירת הלקוח", "Status unchanged since the client was created") : `${L("שונה", "Changed")} ${ago(lastStatus.createdAt, locale)} · ${lastStatus.byName}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[12.5px] text-ink-3">{L("מקור שיתוף פעולה", "Partnership source")}</span>
          {partner ? (
            <span className="text-[13.5px]">
              <Link href={`/partners?p=${partner.id}`} className="font-medium hover:text-accent">{partner.name}</Link>
              <span className="text-ink-3"> · {pair(PARTNER_DIR, c.partnerDir, locale)} · {c.fee ? (c.feeType === "fixed" ? money(c.fee) + L(" לחודש", "/mo") : `${c.fee}%`) : L("בלי עמלה מוגדרת", "no fee set")}</span>
            </span>
          ) : <span className="text-[13.5px] text-ink-2">{L("לקוח ישיר", "Direct client")}</span>}
          {edit && <PartnerEditor id={c.id} partners={partners.map((p) => ({ id: p.id, name: p.name }))} cur={{ partnerId: c.partnerId, partnerDir: c.partnerDir, feeType: c.feeType, fee: c.fee }} />}
        </div>
      </div>

      <Tabs tabs={tabs} current={tab} base={`/clients/${c.id}`} />

      {tab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label={L("הכנסה חודשית", "Monthly revenue")} value={money(fin.revenue)} sub={`${L("ריטיינר", "Retainer")} ${money(c.retainer, c.currency)}`} />
            {profit ? (<>
              <Kpi label={L("עלות ספקים", "Supplier cost")} value={money(fin.cost)} sub={L(...plural(fin.suppliers, "ספק מקושר אחד", "{n} ספקים מקושרים", "1 linked supplier", "{n} linked suppliers"))} />
              <Kpi label={L("רווח חודשי", "Monthly margin")} value={money(fin.margin)} tone={fin.margin < 0 ? "bad" : undefined} sub={partner && cut ? `${L("אחרי חלק השותף", "After partner cut")} ${money(fin.margin - cut)}` : L("לפני עלויות פנימיות", "Before internal costs")} />
              <Kpi label={L("שיעור רווח", "Margin %")} value={fin.marginPct === null ? "—" : pct(fin.marginPct)} tone={fin.flag === "loss" ? "bad" : fin.flag === "watch" ? "warn" : undefined} sub={fin.flag === "loss" ? L("הפסד", "Loss") : fin.flag === "watch" ? L(`מתחת ל־${WATCH_PCT}%`, `Below ${WATCH_PCT}%`) : monthLabel(month, locale)} />
            </>) : (
              <Kpi label={L("רווחיות", "Profitability")} value="—" sub={L("אין הרשאה לנתוני רווח", "No access to profit data")} />
            )}
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="space-y-5">
              {mediaOk ? (<>
              <Card title={`${L("תקציב ממומן", "Media budget")} · ${monthLabel(month, locale)}`} subtitle={`${L("בתיק", "In file")}: ${money(c.mediaBudget)}`}
                actions={closedMonth ? <Pill tone="neutral" shape="solid">{L("החודש נסגר", "Month closed")}</Pill> : media ? <Pill tone="info">{media.approvedSource === "pm" ? L("עודכן ידנית", "Updated by PM") : L("מהתיק", "From file")}</Pill> : <Pill>{L("החודש לא נפתח", "Month not opened")}</Pill>}>
                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <div className="text-[12.5px] text-ink-3">{L("מאושר לחודש", "Approved for month")}</div>
                    <div className="num w-fit mt-1 text-[22px] font-semibold">{money(approved)}</div>
                    <div className="mt-3 text-[12.5px] text-ink-3">{L("נוצל", "Spent")} · <span className={clsx(usePct > 100 && "text-bad-ink")}>{pct(usePct)}</span></div>
                    <div className="num w-fit mt-1 text-[18px]">{money(spent)}</div>
                    <div className="mt-1 text-[12px] text-ink-3">{media ? (media.spentSource === "auto" ? L("מסונכרן מ־Meta / Google", "Synced from Meta / Google") : media.spentSource === "manual" ? L("הוזן ידנית", "Entered manually") : L("ממתין להזנה", "Pending input")) : L("לפי קמפיינים משויכים", "From assigned campaigns")}</div>
                    <div className="mt-2"><Bar value={usePct} tone={usePct > 100 ? "bad" : usePct > 90 ? "warn" : undefined} /></div>
                    {spent > approved && approved > 0 && <div className="mt-2 text-[12.5px] text-bad-ink">{L("הניצול חרג מהתקציב הממומן", "Spend exceeded the media budget")}</div>}
                    {gap !== 0 && <div className="mt-2 text-[12px] text-warn-ink" data-testid="media-gap">{L(`פער של ${money(Math.abs(gap))}: הניצול שנספר (${money(spent)}) ${gap > 0 ? "גבוה" : "נמוך"} מסך הקמפיינים המשויכים החודש (${money(adSpend)}).`, `Gap of ${money(Math.abs(gap))}: the counted spend (${money(spent)}) is ${gap > 0 ? "above" : "below"} this month's assigned campaigns (${money(adSpend)}).`)}</div>}
                  </div>
                  <div>{edit && mediaOk ? <MediaBudgetForm id={c.id} current={approved} disabled={!!closedMonth} /> : <div className="text-[13px] text-ink-3">{L("צפייה בלבד", "Read only")}</div>}</div>
                </div>
                {mediaLog.length > 0 && (
                  <ul className="mt-4 space-y-2 border-t border-line pt-3 text-[13px]">
                    {mediaLog.map((e) => (
                      <li key={e.id}>
                        <div><span className="num">{money(e.from)}</span> ← <span className="num font-medium">{money(e.to)}</span> · {e.scope === "onward" ? L("מהחודש והלאה", "from this month on") : L("לחודש", "for")} {monthLabel(e.month, locale)}</div>
                        <div className="text-[12px] text-ink-3">{e.byName} · {dateTime(e.createdAt)}{e.note ? ` · ${e.note}` : ""}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card title={L("קמפיינים משויכים · החודש", "Assigned campaigns · this month")} subtitle={camps.length ? `${[...new Set(camps.map((x) => x.platform === "meta" ? "Meta" : x.platform === "google" ? "Google" : x.platform))].join(" · ")} · ${L("סה״כ", "Total")} ${money(adSpend)}` : undefined}
                actions={canView(ctx, "media") ? <ButtonLink href="/ads" size="sm" variant="ghost">{L("ניהול קמפיינים ושיוך", "Manage campaigns")}</ButtonLink> : undefined} pad={camps.length === 0}>
                {camps.length === 0 ? (
                  <p className="text-[13px] text-ink-3">{L("אין קמפיינים משויכים ללקוח. שיוך קמפיין מ־Meta או Google יעדכן את הניצול אוטומטית.", "No campaigns assigned to this client. Assigning a Meta or Google campaign updates utilisation automatically.")}</p>
                ) : (
                  <ul className="divide-y divide-[var(--line)]">
                    {camps.map((x) => (
                      <li key={x.id} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px]">
                        <span className="grid h-6 w-6 place-items-center rounded-md bg-fill text-[11px] font-semibold">{x.platform === "meta" ? "M" : x.platform === "google" ? "G" : "·"}</span>
                        <span className="ltr min-w-0 flex-1 truncate">{x.name}</span>
                        {!x.live && <Pill>{L("מושהה", "Paused")}</Pill>}
                        <span className="num">{money(x.spend)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              </>) : (
                <Card id="media-restricted" title={L("תקציב ממומן והוצאות פרסום", "Media budget & ad spend")}><div className="text-[13px] text-ink-3">{L("נתוני מדיה זמינים רק למורשי אזור המדיה", "Media figures are available only to users with media access")}</div></Card>
              )}
            </div>

            <Card title={L("פרטי הלקוח", "Client details")} subtitle={edit ? L("עריכה — בכפתור ״עריכת פרטי הלקוח״ למעלה", "Edit with “Edit client details” at the top") : undefined} actions={edit ? <><AddFieldButton clientId={c.id} catalog={FIELD_CATALOG.filter((f) => !defs.some((d) => d.key === f.key)).map((f) => ({ key: f.key, label: locale === "en" ? f.labelEn : f.label, type: f.type, group: f.group }))} types={Object.entries(FIELD_TYPES).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]])} groups={Object.entries(FIELD_GROUPS).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]])} /></> : undefined}>
              <div className="space-y-4">
                <div>
                  <div className="kicker mb-2">{L("מסחרי · בסיס", "Commercial · core")}</div>
                  <dl className="kv">
                    <dt>{L("ריטיינר חודשי", "Monthly retainer")}</dt><dd className="num w-fit">{money(c.retainer, c.currency)}</dd>
                    <dt>{L("תקציב ממומן חודשי", "Monthly media budget")}</dt><dd className="num w-fit">{mediaOk ? money(c.mediaBudget) : "—"}</dd>
                    <dt>{L("מזהה קארדקום", "Cardcom id")}</dt><dd className="ltr">{c.cardcomId ?? "—"}</dd>
                  </dl>
                </div>
                {Object.keys(FIELD_GROUPS).filter((g) => fieldDefs.some((d) => d.group === g)).concat([...new Set(fieldDefs.map((d) => d.group))].filter((g) => !FIELD_GROUPS[g])).map((g) => (
                  <div key={g}>
                    <div className="kicker mb-2">{groupLabel[g] ?? g}</div>
                    <dl className="kv">
                      {fieldDefs.filter((d) => d.group === g).map((d) => (
                        <div key={d.key} className="contents"><dt>{d.label}</dt><dd className={clsx(["email", "phone", "number", "currency", "percent"].includes(d.type) && "ltr num")}>{fmtVal(d.type, values[d.key])}</dd></div>
                      ))}
                    </dl>
                  </div>
                ))}
                <p className="text-[12px] text-ink-3">{L("שדה שנוסף כאן זמין לכל הלקוחות, ונשמר כשדה מותאם של הארגון — בלי פיתוח.", "A field added here is available on every client and saved as an organization custom field — no development needed.")}</p>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "payments" && (
        <Card title={L("תשלומים מקארדקום", "Cardcom payments")} subtitle={L("כל עסקה בקארדקום נקלטת אוטומטית לתיק הלקוח — אשראי, הוראת קבע, העברה או ביט.", "Every Cardcom transaction lands in the client file automatically — card, standing order, transfer or Bit.")} actions={edit ? <SyncCardcomButton size="sm" /> : undefined} pad={false}>
          {txs.length === 0 ? (
            <Empty title={L("עדיין אין עסקאות", "No transactions yet")} body={c.cardcomId ? L(`עסקאות עם המזהה ${c.cardcomId} ייקלטו כאן אוטומטית מקארדקום.`, `Transactions for ${c.cardcomId} will appear here from the Cardcom webhook.`) : L("הגדירו מזהה קארדקום בפרטי הלקוח כדי לשייך עסקאות.", "Set a Cardcom id in client details to match transactions.")} />
          ) : (
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>{L("תאריך", "Date")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("אמצעי", "Method")}</th><th>{L("סטטוס", "Status")}</th><th>{L("אסמכתא", "Reference")}</th><th>{L("מסמך", "Document")}</th><th>{L("הערה", "Note")}</th></tr></thead>
                <tbody>
                  {txs.map((t) => (
                    <tr key={t.id}>
                      <td><span className="num">{date(t.date)}</span></td>
                      <td className={clsx("text-end", t.status === "failed" && "text-bad-ink")}><span className="num">{money(t.amount)}</span></td>
                      <td>{pair(PAY_METHODS, t.method, locale)}</td>
                      <td>{t.status === "ok" ? <Pill tone="ok" shape="solid">{L("נגבה", "Collected")}</Pill> : <Pill tone="bad" shape="cross">{L("נדחה", "Declined")}</Pill>}</td>
                      <td className="ltr num">{t.ref}</td>
                      <td>{t.doc ?? "—"}</td>
                      <td className="text-ink-2">{t.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "suppliers" && (
        <Card title={L("ספקים שמשרתים את הלקוח", "Suppliers serving this client")} subtitle={monthLabel(month, locale)} actions={edit && budgets.length > 0 ? <LinkSupplierButton clientId={c.id} suppliers={suppliers} month={month} /> : undefined} pad={false}>
          {budgets.length === 0 ? (
            <Empty title={L("אין ספקים מקושרים", "No linked suppliers")} body={L("קישור ספק מאפשר לראות את עלות השירות מול ההכנסה מהלקוח.", "Linking a supplier shows the service cost against the client's revenue.")} action={edit ? <LinkSupplierButton clientId={c.id} suppliers={suppliers} month={month} first /> : undefined} />
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {budgets.map((b, i) => {
                const cost = budgetCost(b);
                return (
                  <li key={b.id} className={clsx("flex flex-wrap items-center gap-3 px-5 py-3", b.status === "closed" && "opacity-60")}>
                    <Avatar name={b.supplier.name} tone={i} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/suppliers/${b.supplier.id}`} className="font-medium hover:text-accent">{b.supplier.name}</Link>
                      <div className="text-[12.5px] text-ink-3">{catLabel(b.supplier.category, locale)} · {b.project}{b.paid > 0 ? ` · ${L("שולם/אושר", "paid/approved")} ${money(b.paid)}` : ""}{b.status === "closed" ? ` · ${L("נותק", "Unlinked")}` : ""}</div>
                    </div>
                    {profit && fin.cost > 0 && <span className="text-[12.5px] text-ink-3">{pct((cost / fin.cost) * 100)}</span>}
                    {profit && <span className="num w-28 text-end font-medium">{money(cost)}</span>}
                    {edit && b.status === "open" && <UnlinkButton budgetId={b.id} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {tab === "profit" && profit && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card title={L("הכנסה מול עלות", "Revenue vs. cost")} subtitle={`${monthLabel(months[0], locale)} – ${monthLabel(month, locale)}`}>
            <Bars labels={months.map((m) => monthLabel(m, locale).split(" ")[0])} series={[{ name: L("הכנסה", "Revenue"), values: history.map((h) => h.revenue) }, { name: L("עלות ספקים", "Supplier cost"), values: history.map((h) => h.cost) }]} unit="ils" />
            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-3 text-[13px]">
              <div><div className="text-ink-3">{L("הכנסה", "Revenue")}</div><div className="num w-fit font-medium">{money(fin.revenue)}</div></div>
              <div><div className="text-ink-3">{L("עלות ספקים", "Supplier cost")}</div><div className="num w-fit font-medium">{money(fin.cost)}</div></div>
              <div><div className="text-ink-3">{L("רווח", "Margin")}</div><div className={clsx("num w-fit font-medium", fin.margin < 0 && "text-bad-ink")}>{money(fin.margin)} · {fin.marginPct === null ? "—" : pct(fin.marginPct)}</div></div>
            </div>
          </Card>
          <Card title={L("חריגות רווחיות", "Profitability exceptions")}>
            <div className="space-y-3">
              {history.map((h, i) => h.flag === "loss" || h.flag === "watch" ? (
                <div key={months[i]} className={clsx("text-[13px]", h.flag === "loss" ? "text-bad-ink" : "text-warn-ink")}>
                  <span className={clsx("dot me-2", h.flag === "loss" ? "dot-cross" : "dot-hollow")} />
                  {monthLabel(months[i], locale)}: {h.flag === "loss" ? L(`הפסד של ${money(-h.margin)}`, `loss of ${money(-h.margin)}`) : L(`שיעור רווח ${pct(h.marginPct)} — מתחת ל־${WATCH_PCT}%`, `margin ${pct(h.marginPct)} — below ${WATCH_PCT}%`)}
                </div>
              ) : null)}
              {history.every((h) => h.flag !== "loss" && h.flag !== "watch") && <div className="text-[13px] text-ok-ink">{L("אין חריגות רווחיות בחצי השנה האחרונה", "No profitability exceptions in the last six months")}</div>}
              {exceptions.length > 0 && (
                <ul className="space-y-2 border-t border-line pt-3">
                  {exceptions.map((e) => (
                    <li key={e.id} className="flex items-center gap-2 text-[13px]">
                      <Link href={`/exceptions/${e.id}`} className="ltr text-ink-3 hover:text-accent">{e.number}</Link>
                      <span className="min-w-0 flex-1 truncate">{pair(EXCEPTION_TYPES, e.type, locale)} · {e.title}</span>
                      <StatusPill map={SEVERITY} value={e.severity} locale={locale} />
                      <Pill tone={e.status === "open" ? "warn" : "neutral"}>{e.status === "open" ? L("פתוחה", "Open") : L("סגורה", "Closed")}</Pill>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-[12px] text-ink-3">{L("חריגה נפתחת גם במרכז החריגות ומשויכת למנהל הלקוח לטיפול.", "An exception also opens in the exceptions center, assigned to the client owner.")}</p>
              <p className="text-[12px] text-ink-3">{L(`הכלל: שיעור רווח מתחת ל־${WATCH_PCT}% מסומן לתשומת לב, רווח שלילי נחשב הפסד ומוצג באדום בכל המסכים.`, `Rule: margin under ${WATCH_PCT}% is flagged; a negative margin is a loss and shows in red on every screen.`)}</p>
            </div>
          </Card>
        </div>
      )}

      {tab === "thread" && (
        <Card title={L("שיחה פנימית על הלקוח", "Internal thread about this client")} actions={<Pill>{L("לא נראה ללקוח", "Not visible to the client")}</Pill>}>
          {msgs.length === 0 ? (
            <Empty title={L("אין עוד שיחה על הלקוח", "No conversation yet")} body={L("כתבו כאן להנהלת החשבונות או למנהל הלקוח — הכל נשמר בתיק כתיעוד.", "Write to accounting or the client owner — everything is kept in the file.")} />
          ) : (
            <ul className="mb-4 space-y-3">
              {msgs.map((m, i) => (
                <li key={m.id} className={clsx("flex gap-3", m.authorUserId === ctx.user.id && "flex-row-reverse")}>
                  <Avatar name={m.authorName} tone={i} />
                  <div className={clsx("max-w-[70ch] rounded-xl border border-line px-3.5 py-2.5", m.authorUserId === ctx.user.id ? "bg-accent-50" : "bg-fill/50")}>
                    <div className="text-[12px] text-ink-3"><span className="font-medium text-ink-2">{m.authorName}</span> · {ago(m.createdAt, locale)}</div>
                    <div className="mt-0.5 whitespace-pre-wrap text-[13.5px]">{m.text}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <ThreadForm clientId={c.id} />
          <p className="mt-2 text-[12px] text-ink-3">{L("ההודעות משויכות ללקוח ולא לאדם, כך שגם מי שמצטרף לצוות בהמשך רואה את כל ההיסטוריה.", "Messages belong to the client, not a person — whoever joins later sees the full history.")}</p>
        </Card>
      )}

      {tab === "reminders" && (
        <Card title={L("תזכורות ותשלומים עתידיים", "Reminders & future charges")} actions={edit && reminders.length > 0 ? <ReminderButton clientId={c.id} kinds={Object.entries(REMINDER_KINDS).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]])} me={ctx.user.name} /> : undefined} pad={false}>
          {reminders.length === 0 ? (
            <Empty title={L("אין תזכורות ללקוח", "No reminders for this client")} body={L("תזכורת יכולה להיות חיוב עתידי, גבייה, חידוש או החלטת תמחור.", "A reminder can be a future charge, collection, renewal or pricing decision.")} action={edit ? <ReminderButton clientId={c.id} kinds={Object.entries(REMINDER_KINDS).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]])} me={ctx.user.name} first /> : undefined} />
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {reminders.map((r) => {
                const late = !r.done && r.when < new Date();
                return (
                  <li key={r.id} className={clsx("flex flex-wrap items-center gap-3 px-5 py-3", r.done && "opacity-60")}>
                    <span className={clsx("num w-24 text-[13px]", late && "text-bad-ink")}>{date(r.when)}</span>
                    <div className="min-w-0 flex-1">
                      <div className={clsx("font-medium", r.done && "line-through")}>{r.label}</div>
                      <div className="text-[12px] text-ink-3">{L("אחראי", "Owner")} {r.ownerName ?? "—"}{late ? ` · ${L("באיחור", "overdue")}` : ""}</div>
                    </div>
                    <Pill tone={r.kind === "collection" ? "warn" : r.kind === "pricing" ? "bad" : "info"}>{pair(REMINDER_KINDS, r.kind, locale)}</Pill>
                    <span className="num w-24 text-end">{r.amount !== null ? money(r.amount) : "—"}</span>
                    {edit && <><ReminderButton clientId={c.id} kinds={Object.entries(REMINDER_KINDS).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]])} me={ctx.user.name} r={{ id: r.id, label: r.label, when: r.when.toISOString().slice(0, 10), amount: r.amount, kind: r.kind, ownerName: r.ownerName }} /><ReminderOps id={r.id} done={r.done} /></>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {tab === "history" && (
        <Card title={L("היסטוריית סטטוס", "Status history")} pad={false}>
          {unchanged && <div className="px-5 pt-4"><Notice tone="info">{L("הסטטוס לא השתנה מאז יצירת הלקוח", "Status unchanged since the client was created")}</Notice></div>}
          <ul className="divide-y divide-[var(--line)]">
            {statusLog.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-5 py-3">
                <StatusPill map={CLIENT_STATUS} value={e.status} locale={locale} />
                <span className="flex-1 text-[13px] text-ink-2">{e.byName}</span>
                <span className="num text-[12.5px] text-ink-3">{dateTime(e.createdAt)}</span>
              </li>
            ))}
            {statusLog.length === 0 && <li className="px-5 py-4 text-ink-3">—</li>}
          </ul>
        </Card>
      )}
    </div>
  );
}
