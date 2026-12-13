import { MediaTabs } from "@/components/SectionTabs";
import Link from "next/link";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, ym, ago, dateTime } from "@/lib/format";
import { PageHeader, Card, Kpi, Pill, Empty, Denied, Notice, ButtonLink, clsx } from "@/components/ui";
import { hasMediaAccess, mediaUsers } from "@/app/(app)/media-budgets/access";
import { plural } from "@/lib/plural";
import { ConnectButton, SyncButton, DisconnectButton, CsvImportButton, AssignSelect, RuleForm, DeleteRule, ApplyRules } from "./ui";

export const dynamic = "force-dynamic";

const FILTERS = ["all", "unassigned", "meta", "google"] as const;
const mask = (v: unknown) => (typeof v === "string" && v ? `…${v.slice(-4)}` : "");

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "media")) return <Denied screen={L("חיבורי פרסום", "Ad connections")} locale={locale} />;
  const sp = await searchParams;
  const f = (FILTERS as readonly string[]).includes(sp.f ?? "") ? sp.f! : "all";
  const O = ctx.org.id;
  const month = ym();
  const edit = canEdit(ctx, "media");
  // spend figures follow the media named list (as on the client file); campaigns and assignment stay available
  const mediaOk = hasMediaAccess(ctx);

  const [conns, camps, rules, clients, logs] = await Promise.all([
    db.adConnection.findMany({ where: { organizationId: O } }),
    db.campaign.findMany({ where: { organizationId: O, month }, orderBy: [{ spend: "desc" }] }),
    db.adRule.findMany({ where: { organizationId: O }, orderBy: { prefix: "asc" } }),
    db.client.findMany({ where: { organizationId: O }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }),
    db.integrationLog.findMany({ where: { organizationId: O, OR: [{ source: { startsWith: "Meta" } }, { source: { startsWith: "Google" } }, { source: { startsWith: "CSV" } }] }, orderBy: { createdAt: "desc" }, take: 6 }),
  ]);
  const cName = (id: string | null) => clients.find((c) => c.id === id)?.name ?? "—";
  const authNames = mediaOk ? [] : (await db.user.findMany({ where: { organizationId: O, id: { in: mediaUsers(ctx) } }, select: { name: true } })).map((u) => u.name);
  const total = camps.reduce((s, c) => s + c.spend, 0);
  const assigned = camps.filter((c) => c.clientId);
  const unassigned = camps.filter((c) => !c.clientId);
  const unT = unassigned.reduce((s, c) => s + c.spend, 0);
  const unN = L(...plural(unassigned.length, "קמפיין אחד", "{n} קמפיינים", "1 campaign", "{n} campaigns"));
  const shown = camps.filter((c) => f === "all" || (f === "unassigned" ? !c.clientId : c.platform === f));
  const fLabel: Record<string, string> = { all: L("הכל", "All"), unassigned: L("לא משויכים", "Unassigned"), meta: "Meta", google: "Google" };
  const fCount: Record<string, number> = { all: camps.length, unassigned: unassigned.length, meta: camps.filter((c) => c.platform === "meta").length, google: camps.filter((c) => c.platform === "google").length };
  const clientOpts = clients.filter((c) => c.status !== "inactive").map((c) => ({ id: c.id, name: c.name }));

  const platforms = [
    { key: "meta" as const, label: "Meta Ads", letter: "M" },
    { key: "google" as const, label: "Google Ads", letter: "G" },
  ];

  return (
    <div className="space-y-6">
      <MediaTabs current="/ads" />
      <PageHeader
        kicker={`${L("לקוחות", "Clients")} · ${monthLabel(month, locale)}`}
        title={L("חיבורי פרסום", "Ad connections")}
        subtitle={L("ההוצאה נמשכת לפי קמפיין מ־Meta ו־Google Ads, משויכת ללקוח ומעדכנת את ״נוצל בפועל״ בתקציבי המדיה. אין צורך בהזנה ידנית.", "Spend is pulled per campaign from Meta and Google Ads, assigned to a client and updates “actually spent” in media budgets. No manual entry needed.")}
        actions={edit ? <CsvImportButton month={month} /> : undefined}
      />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {platforms.map((p) => {
          const conn = conns.find((c) => c.platform === p.key);
          const cfg = j<Record<string, unknown>>(conn?.config, {});
          const configured = p.key === "meta" ? !!cfg.accessToken && Array.isArray(cfg.adAccountIds) && (cfg.adAccountIds as string[]).length > 0 : !!(cfg.developerToken && cfg.customerId && cfg.refreshToken);
          const pc = camps.filter((c) => c.platform === p.key);
          const accounts = conn?.accounts || new Set(pc.map((c) => c.account)).size;
          const cur: Record<string, string> = {
            name: conn?.name ?? "", accessToken: mask(cfg.accessToken), adAccountIds: Array.isArray(cfg.adAccountIds) ? (cfg.adAccountIds as string[]).join(", ") : "",
            developerToken: mask(cfg.developerToken), customerId: String(cfg.customerId ?? ""), loginCustomerId: String(cfg.loginCustomerId ?? ""), clientId: String(cfg.clientId ?? ""),
            clientSecret: mask(cfg.clientSecret), refreshToken: mask(cfg.refreshToken), apiVersion: String(cfg.apiVersion ?? ""),
          };
          return (
            <div key={p.key} className="card card-pad min-w-0">
              <div className="flex flex-wrap items-start gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-fill font-[family-name:var(--font-display)] text-[16px] font-semibold">{p.letter}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{p.label}</div>
                  <div className="truncate text-[12.5px] text-ink-3">{conn?.connected ? <>{conn.name ?? "—"} · <span className="ltr">{conn.extId ?? "—"}</span></> : L("לא מחובר", "Not connected")}</div>
                </div>
                {conn?.connected ? (configured ? <Pill tone="ok" shape="solid">{L("מחובר", "Connected")}</Pill> : <Pill tone="warn">{L("מחובר · חסרים פרטי API", "Connected · API credentials missing")}</Pill>) : <Pill shape="hollow">{L("לא מחובר", "Not connected")}</Pill>}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 text-[13px]">
                <div><div className="text-ink-3">{L("הוצאה החודש", "Spend this month")}</div>{mediaOk ? <div className="num w-fit text-[18px] font-semibold">{money(pc.reduce((s, c) => s + c.spend, 0))}</div> : <div className="text-[13px] text-ink-3">{L("למורשי המדיה", "Media users only")}</div>}</div>
                <div><div className="text-ink-3">{L("קמפיינים", "Campaigns")}</div><div className="num w-fit text-[18px] font-semibold">{pc.length}</div></div>
                <div><div className="text-ink-3">{L("חשבונות", "Accounts")}</div><div className="num w-fit text-[18px] font-semibold">{accounts}</div></div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="me-auto text-[12px] text-ink-3">{conn?.syncedAt ? `${L("סנכרון אחרון", "Last sync")} ${ago(conn.syncedAt, locale)}` : L("עדיין לא סונכרן", "Never synced")}</span>
                {edit && (conn?.connected ? <><SyncButton platform={p.key} /><ConnectButton platform={p.key} label={p.label} cur={cur} reconnect /><DisconnectButton platform={p.key} /></> : <ConnectButton platform={p.key} label={p.label} cur={cur} />)}
              </div>
            </div>
          );
        })}
      </div>

      {mediaOk ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Kpi label={L("הוצאה החודש · כל הפלטפורמות", "Spend this month · all platforms")} value={money(total)} sub={L(...plural(camps.length, "קמפיין אחד", "{n} קמפיינים", "1 campaign", "{n} campaigns"))} />
          <Kpi label={L("משויך ללקוחות", "Assigned to clients")} value={money(total - unT)} sub={L(...plural(new Set(assigned.map((c) => c.clientId)).size, "לקוח אחד", "{n} לקוחות", "1 client", "{n} clients"))} />
          <Kpi label={L("לא משויך", "Unassigned")} value={money(unT)} tone={unassigned.length ? "warn" : undefined} sub={L(...plural(unassigned.length, "קמפיין אחד", "{n} קמפיינים", "1 campaign", "{n} campaigns"))} href={unassigned.length ? "/ads?f=unassigned" : undefined} />
        </div>
      ) : (
        <Notice tone="info" title={L("סכומי ההוצאה מוסתרים", "Spend amounts are hidden")}>
          <span data-testid="ads-spend-restricted">{L(`סכומי הוצאות הפרסום זמינים רק למורשי אזור המדיה בשם (כרגע: ${authNames.join(", ") || "אין מורשים"}). אפשר לראות קמפיינים ולשייך אותם ללקוחות.`, `Ad-spend amounts are available only to the named media users (currently: ${authNames.join(", ") || "nobody"}). You can still see campaigns and assign them to clients.`)}</span>
        </Notice>
      )}
      {unassigned.length > 0 && (
        <Notice tone="warn" action={<ButtonLink href="/ads?f=unassigned" size="sm">{L("הצגה ושיוך", "Show & assign")}</ButtonLink>}>
          {L(`${unN}${mediaOk ? ` בסך ${money(unT)}` : ""} ${unassigned.length === 1 ? "לא משויך" : "לא משויכים"} ללקוח. ההוצאה שלהם לא נספרת בתקציבי המדיה.`, `${unN}${mediaOk ? ` totalling ${money(unT)}` : ""} ${unassigned.length === 1 ? "is" : "are"} not assigned to a client. Their spend doesn't count in media budgets.`)}
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card title={`${L("קמפיינים", "Campaigns")} · ${monthLabel(month, locale)}`} pad={false} className="min-w-0">
          <div className="flex flex-wrap gap-1.5 border-b border-line px-5 py-3">{FILTERS.map((k) => <Link key={k} href={k === "all" ? "/ads" : `/ads?f=${k}`} className="chip" aria-current={f === k ? "page" : undefined}>{fLabel[k]} <span className="n num">{fCount[k]}</span></Link>)}</div>
          {camps.length === 0 ? (
            <Empty title={L("אין קמפיינים החודש", "No campaigns this month")} body={L("חברו את Meta או Google ולחצו ״סנכרון עכשיו״, או קלטו קובץ CSV מהפלטפורמות.", "Connect Meta or Google and click “Sync now”, or import a platform CSV.")} action={edit ? <CsvImportButton month={month} variant="primary" /> : undefined} />
          ) : shown.length === 0 ? (
            <Empty tone={f === "unassigned" ? "positive" : "neutral"} title={f === "unassigned" ? L("כל הקמפיינים משויכים", "Every campaign is assigned") : L("אין קמפיינים בסינון", "No campaigns for this filter")} body={`${L("סינון", "Filter")}: ${fLabel[f]}`} action={<ButtonLink href="/ads" size="sm">{L("ניקוי סינון", "Clear filter")}</ButtonLink>} />
          ) : (
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>{L("קמפיין", "Campaign")}</th>{mediaOk && <th className="text-end">{L("הוצאה החודש", "Spend")}</th>}<th>{L("לקוח", "Client")}</th><th>{L("שיוך", "Assignment")}</th><th>{L("מצב", "State")}</th></tr></thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id} className={clsx(!c.clientId && "bg-warn-bg/30")}>
                      <td>
                        <div className="flex items-center gap-2"><span className="grid h-5 w-5 place-items-center rounded bg-fill text-[10.5px] font-semibold">{c.platform === "meta" ? "M" : c.platform === "google" ? "G" : "·"}</span><span className="ltr font-medium">{c.name}</span></div>
                        <div className="text-[12px] text-ink-3">{c.platform === "meta" ? "Meta" : c.platform === "google" ? "Google" : c.platform} · {c.account ?? "—"}</div>
                      </td>
                      {mediaOk && <td className="text-end"><span className="num">{money(c.spend)}</span></td>}
                      <td>{edit ? <AssignSelect campaignId={c.id} clientId={c.clientId} clients={clientOpts} /> : cName(c.clientId)}</td>
                      <td>{c.how === "rule" ? <Pill tone="info">{L("כלל", "Rule")}</Pill> : c.how === "manual" ? <Pill>{L("ידני", "Manual")}</Pill> : <Pill tone="warn">{L("ממתין", "Pending")}</Pill>}</td>
                      <td>{c.live ? <Pill tone="ok" shape="solid">{L("פעיל", "Live")}</Pill> : <Pill shape="half">{L("מושהה", "Paused")}</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card title={L("כללי שיוך אוטומטי", "Auto-assignment rules")} subtitle={L("לפי תחילית בשם הקמפיין", "By campaign-name prefix")} actions={edit && rules.length ? <ApplyRules /> : undefined}>
            {rules.length === 0 ? <p className="text-[13px] text-ink-3">{L("אין כללים. כלל משייך כל קמפיין שמתחיל בתחילית ללקוח.", "No rules. A rule assigns every campaign starting with the prefix to a client.")}</p> : (
              <ul className="mb-3 divide-y divide-[var(--line)]">
                {rules.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 py-2 text-[13.5px]">
                    <span className="ltr rounded bg-fill px-1.5 py-0.5 font-mono text-[12.5px]">{r.prefix}…</span>
                    <span className="min-w-0 flex-1 truncate">{cName(r.clientId)}</span>
                    <span className="num text-[12px] text-ink-3">{camps.filter((c) => c.clientId === r.clientId && c.how === "rule").length}</span>
                    {edit && <DeleteRule id={r.id} />}
                  </li>
                ))}
              </ul>
            )}
            {edit && <RuleForm clients={clientOpts} />}
          </Card>
          <Card title={L("יומן סנכרון", "Sync log")}>
            {logs.length === 0 ? <p className="text-[13px] text-ink-3">—</p> : (
              <ul className="space-y-2 text-[12.5px]">
                {logs.map((l) => (
                  <li key={l.id}>
                    <div className="flex items-center gap-2"><span className={clsx("dot", l.tone === "ok" ? "dot-solid text-ok" : l.tone === "bad" ? "dot-cross text-bad" : "dot-hollow text-warn")} /><span className="font-medium">{l.source}</span><span className="ms-auto num text-ink-3">{dateTime(l.createdAt)}</span></div>
                    <div className={clsx("break-words ps-4", l.tone === "bad" ? "text-bad-ink" : "text-ink-2")}>{l.body} · {l.result}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
