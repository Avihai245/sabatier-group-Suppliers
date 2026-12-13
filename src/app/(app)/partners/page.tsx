import { ClientsTabs } from "@/components/SectionTabs";
import Link from "next/link";
import { requireUser, canView, canEdit, sees } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, pct, monthLabel, ym } from "@/lib/format";
import { PageHeader, Card, Kpi, Pill, Empty, Avatar, Denied, ButtonLink, clsx } from "@/components/ui";
import { pair } from "@/lib/status";
import { clientFinancials, emptyFin, partnerCut, PARTNER_DIR } from "@/lib/clients";
import { PartnerButton } from "./ui";

export const dynamic = "force-dynamic";

export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "clients")) return <Denied screen={L("שיתופי פעולה", "Partnerships")} locale={locale} />;
  const sp = await searchParams;
  const O = ctx.org.id;
  const month = ym();
  const edit = canEdit(ctx, "clients");
  const profit = sees(ctx, "profit");

  const [partners, clients, fin] = await Promise.all([
    db.partner.findMany({ where: { organizationId: O }, orderBy: { code: "asc" } }),
    db.client.findMany({ where: { organizationId: O }, orderBy: { number: "asc" } }),
    clientFinancials(O, month),
  ]);
  const filter = partners.some((p) => p.id === sp.p) ? sp.p! : "all";
  const F = (id: string) => fin[id] ?? emptyFin;
  const tagged = clients.filter((c) => c.partnerId && partners.some((p) => p.id === c.partnerId));
  const direct = clients.filter((c) => !c.partnerId);
  const row = (c: (typeof clients)[number]) => {
    const f = F(c.id);
    const cut = partnerCut(c, f.revenue);
    const net = f.revenue - cut;
    return { c, f, cut, net, rate: f.revenue > 0 ? (net / f.revenue) * 100 : null, netMargin: f.revenue - f.cost - cut };
  };
  const rows = tagged.map(row);
  const rev = rows.reduce((s, r) => s + r.f.revenue, 0);
  const cut = rows.reduce((s, r) => s + r.cut, 0);
  const net = rev - cut;
  const allRev = clients.reduce((s, c) => s + F(c.id).revenue, 0);
  // direct vs partnership net margin (after supplier cost and partner cut)
  const dRev = direct.reduce((s, c) => s + F(c.id).revenue, 0);
  const dMargin = direct.reduce((s, c) => s + F(c.id).margin, 0);
  const pMargin = rows.reduce((s, r) => s + r.netMargin, 0);
  const dPct = dRev > 0 ? (dMargin / dRev) * 100 : null;
  const pPct = rev > 0 ? (pMargin / rev) * 100 : null;
  let insight = "";
  if (dPct !== null && pPct !== null) {
    const gap = Math.abs(dPct - pPct);
    insight = gap < 2
      ? L("שיעור הרווח הנטו בשיתופי פעולה דומה לזה של לקוחות ישירים — החלוקה עם השותפים לא שוחקת את הרווחיות.", "Partnership net margin is on par with direct clients — partner splits are not eroding profitability.")
      : pPct < dPct
        ? L(`לקוחות דרך שותפים משאירים ${gap.toFixed(0)} נקודות אחוז פחות מלקוחות ישירים. כדאי לבדוק את העמלות הגבוהות או את עלות הספקים בלקוחות האלה.`, `Partner clients leave ${gap.toFixed(0)} percentage points less than direct clients. Review the highest fees or supplier cost on these clients.`)
        : L(`לקוחות דרך שותפים רווחיים יותר ב־${gap.toFixed(0)} נקודות אחוז מלקוחות ישירים, גם אחרי חלק השותף.`, `Partner clients are ${gap.toFixed(0)} percentage points more profitable than direct clients, even after the partner cut.`);
  } else insight = L("אין עדיין מספיק נתוני הכנסה החודש כדי להשוות.", "Not enough revenue data this month to compare.");

  const shown = filter === "all" ? rows : rows.filter((r) => r.c.partnerId === filter);
  const pf = partners.find((p) => p.id === filter);
  const model = (cs: typeof tagged) => {
    const fees = [...new Set(cs.map((c) => (c.fee ? (c.feeType === "fixed" ? money(c.fee) : `${c.fee}%`) : null)).filter(Boolean))];
    return fees.length === 0 ? L("בלי עמלה מוגדרת", "No fee set") : fees.length === 1 ? `${L("עמלה", "Fee")} ${fees[0]}` : `${L("עמלות", "Fees")} ${fees.join(" / ")}`;
  };

  return (
    <div className="space-y-6">
      <ClientsTabs current="/partners" />
      <PageHeader
        kicker={`${L("לקוחות", "Clients")} · ${monthLabel(month, locale)}`}
        title={L("שיתופי פעולה", "Partnerships")}
        subtitle={L("לקוחות שהגיעו דרך שותף, שהפנינו לשותף, או שמשותפים איתו. כמה הם מכניסים ומה נשאר לנו אחרי החלוקה.", "Clients referred in by a partner, referred out, or shared. What they bring in and what's left after the split.")}
        actions={edit ? <PartnerButton /> : undefined}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("הכנסה משיתופי פעולה", "Partnership revenue")} value={money(rev)} sub={`${allRev ? pct((rev / allRev) * 100) : "—"} ${L("מסך ההכנסה", "of total revenue")}`} />
        <Kpi label={L("חלק השותפים", "Partners' share")} value={money(cut)} sub={L("לפי העמלה שהוגדרה בכל תיק לקוח", "By the fee set in each client file")} />
        <Kpi label={L("נשאר לנו", "Net remaining")} value={money(net)} sub={rev ? pct((net / rev) * 100) : "—"} />
        <Kpi label={L("לקוחות דרך שותפים", "Clients via partners")} value={tagged.length} sub={`${L("מתוך", "of")} ${clients.length} ${L("לקוחות", "clients")}`} />
      </div>

      {profit && (
        <Card title={L("ישיר מול שיתופי פעולה", "Direct vs. partnerships")} subtitle={`${L("שיעור רווח נטו אחרי עלות ספקים וחלק השותף", "Net margin after supplier cost and partner cut")} · ${monthLabel(month, locale)} · ${L("לקוחות בלי עמלה מוגדרת נספרים בלי ניכוי", "clients without a fee count with no deduction")}`}>
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)] md:items-center">
            {[[L("לקוחות ישירים", "Direct clients"), dPct, direct.length], [L("שיתופי פעולה", "Partnerships"), pPct, tagged.length]].map(([lbl, v, n]) => (
              <div key={String(lbl)}>
                <div className="text-[12.5px] text-ink-3">{lbl} · <span className="num">{n}</span></div>
                <div className={clsx("num w-fit mt-1 text-[24px] font-semibold", typeof v === "number" && v < 0 && "text-bad-ink")}>{v === null ? "—" : pct(v as number)}</div>
                <div className="mt-2 h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${Math.max(0, Math.min(100, (v as number) ?? 0))}%`, background: typeof v === "number" && v < 0 ? "var(--bad)" : "var(--series-1)" }} /></div>
              </div>
            ))}
            <p className="text-[13.5px] text-ink-2">{insight}</p>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12.5px] text-ink-3">{L("סינון לפי שותף", "Filter by partner")}</span>
        <Link href="/partners" className="chip" aria-current={filter === "all" ? "page" : undefined}>{L("הכל", "All")} <span className="n num">{tagged.length}</span></Link>
        {partners.map((p) => <Link key={p.id} href={`/partners?p=${p.id}`} className="chip" aria-current={filter === p.id ? "page" : undefined}>{p.name} <span className="n num">{tagged.filter((c) => c.partnerId === p.id).length}</span></Link>)}
      </div>

      {partners.length === 0 ? (
        <div className="card"><Empty title={L("עדיין אין שותפים", "No partners yet")} body={L("הוסיפו שותף ואז תייגו לקוחות מתוך תיק הלקוח.", "Add a partner, then tag clients from the client file.")} action={edit ? <PartnerButton /> : undefined} /></div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {partners.filter((p) => filter === "all" || p.id === filter).map((p, i) => {
            const cs = tagged.filter((c) => c.partnerId === p.id);
            const rs = rows.filter((r) => r.c.partnerId === p.id);
            const pr = rs.reduce((s, r) => s + r.f.revenue, 0), pc = rs.reduce((s, r) => s + r.cut, 0);
            return (
              <div key={p.id} className="card card-pad">
                <div className="flex items-start gap-3">
                  <Avatar name={p.name} tone={i} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p.name} <span className="ltr text-[12px] text-ink-3">{p.code}</span></div>
                    <div className="text-[12.5px] text-ink-3">{[p.kind, p.contact, p.email].filter(Boolean).join(" · ") || "—"}</div>
                  </div>
                  {pr > 0 && <Pill tone="info">{pct((pc / pr) * 100)}</Pill>}
                  {edit && <PartnerButton p={{ id: p.id, name: p.name, kind: p.kind, contact: p.contact, email: p.email }} />}
                </div>
                <div className="mt-2 text-[12.5px] text-ink-2">{model(cs)}</div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[12.5px]">
                  <div><div className="text-ink-3">{L("הכנסה", "Revenue")}</div><div className="num w-fit font-medium">{money(pr)}</div></div>
                  <div><div className="text-ink-3">{L("לשותף", "To partner")}</div><div className="num w-fit font-medium">{money(pc)}</div></div>
                  <div><div className="text-ink-3">{L("נשאר לנו", "Net")}</div><div className="num w-fit font-medium">{money(pr - pc)}</div></div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
                  {cs.length === 0 ? <span className="text-[12.5px] text-ink-3">{L("עדיין אין לקוחות מתויגים. מתייגים מתוך תיק הלקוח.", "No tagged clients yet. Tag from the client file.")}</span>
                    : cs.map((c) => <Link key={c.id} href={`/clients/${c.id}`} className="chip">{c.name} <span className="n">{pair(PARTNER_DIR, c.partnerDir, locale)}</span></Link>)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Card title={pf ? `${L("לקוחות של", "Clients of")} ${pf.name}` : L("כל הלקוחות בשיתוף פעולה", "All partnership clients")} subtitle={`${shown.length} ${L("לקוחות", "clients")}`} pad={false}>
        {shown.length === 0 ? (
          <Empty title={L("אין לקוחות בסינון הזה", "No clients for this filter")} action={filter !== "all" ? <ButtonLink href="/partners" size="sm">{L("ניקוי סינון", "Clear filter")}</ButtonLink> : undefined} />
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>{L("לקוח", "Client")}</th><th>{L("שותף", "Partner")}</th><th>{L("כיוון", "Direction")}</th><th>{L("עמלה", "Fee")}</th><th className="text-end">{L("הכנסה", "Revenue")}</th><th className="text-end">{L("לשותף", "To partner")}</th><th className="text-end">{L("נשאר לנו", "Net")}</th><th className="text-end">{L("שיעור", "Rate")}</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.c.id}>
                    <td><Link href={`/clients/${r.c.id}`} className="font-medium hover:text-accent">{r.c.name}</Link><div className="ltr text-[12px] text-ink-3">{r.c.number}</div></td>
                    <td>{partners.find((p) => p.id === r.c.partnerId)?.name}</td>
                    <td>{pair(PARTNER_DIR, r.c.partnerDir, locale)}</td>
                    <td><span className="num">{r.c.fee ? (r.c.feeType === "fixed" ? money(r.c.fee) : `${r.c.fee}%`) : ""}</span>{!r.c.fee && <span className="text-ink-3">{L("לא הוגדרה", "Not set")}</span>}</td>
                    <td className="text-end"><span className="num">{money(r.f.revenue)}</span></td>
                    <td className="text-end"><span className="num">{money(r.cut)}</span></td>
                    <td className={clsx("text-end", r.net < 0 && "text-bad-ink")}><span className="num font-medium">{money(r.net)}</span></td>
                    <td className="text-end"><span className="num">{r.rate === null ? "—" : pct(r.rate)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
