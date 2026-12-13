import Link from "next/link";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, ago, date } from "@/lib/format";
import { PageHeader, Card, StatusPill, Empty, Tabs, Denied } from "@/components/ui";
import { EXCEPTION_TYPES, SEVERITY, pair } from "@/lib/status";
import { ExFilters } from "./ExceptionsClient";

export default async function ExceptionsPage({ searchParams }: { searchParams: Promise<{ tab?: string; type?: string; sev?: string; owner?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "exceptions")) return <Denied screen={L("חריגות", "Exceptions")} locale={locale} />;
  const sp = await searchParams;
  const tab = sp.tab === "closed" ? "closed" : "open";
  const O = ctx.org.id;
  const where = { organizationId: O, status: tab, ...(sp.type ? { type: sp.type } : {}), ...(sp.sev ? { severity: sp.sev } : {}), ...(sp.owner ? { ownerId: sp.owner } : {}) };
  const [list, openN, closedN, highN, users] = await Promise.all([
    db.exception.findMany({ where, include: { supplier: true }, orderBy: tab === "open" ? [{ createdAt: "asc" }] : [{ closedAt: "desc" }], take: 300 }),
    db.exception.count({ where: { organizationId: O, status: "open" } }),
    db.exception.count({ where: { organizationId: O, status: "closed" } }),
    db.exception.count({ where: { organizationId: O, status: "open", severity: "high" } }),
    db.user.findMany({ where: { organizationId: O }, select: { id: true, name: true } }),
  ]);
  const sevRank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  if (tab === "open") list.sort((a, b) => (sevRank[a.severity] ?? 3) - (sevRank[b.severity] ?? 3) || a.createdAt.getTime() - b.createdAt.getTime());
  const reqIds = list.map((e) => e.requestId).filter(Boolean) as string[];
  const clientIds = list.map((e) => e.clientId).filter(Boolean) as string[];
  const [reqs, clients] = await Promise.all([
    db.paymentRequest.findMany({ where: { id: { in: reqIds } }, select: { id: true, number: true } }),
    db.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, name: true, number: true } }),
  ]);
  const userName = (id: string | null) => users.find((u) => u.id === id)?.name ?? "—";
  const actionLabel: Record<string, string> = {
    duplicate_invoice: L("השוואה והחלטה", "Compare & decide"), duplicate_file: L("השוואה והחלטה", "Compare & decide"), missing_doc: L("בקשת מסמך", "Request document"),
    bank_change: L("אימות שינוי בנק", "Verify bank change"), amount_gap: L("בדיקת פער", "Review gap"), overdue: L("קביעת תשלום", "Schedule payment"), sla: L("הסלמה", "Escalate"),
    budget: L("החלטת תקציב", "Budget decision"), client_loss: L("בדיקת רווחיות", "Review margin"), charge_failed: L("טיפול בחיוב", "Handle charge"), other: L("טיפול", "Handle"),
  };
  const decisionLabel: Record<string, string> = { approve_exception: L("אושר חריג", "Approved as exception"), return_to_supplier: L("הוחזר לתיקון", "Returned for changes"), cancel_request: L("הדרישה בוטלה", "Request cancelled"), verified: L("אומת", "Verified"), rejected: L("נדחה", "Rejected"), resolved: L("טופל", "Resolved"), auto_closed: L("נסגרה אוטומטית", "Closed automatically") };
  // read-only roles look; only users who may act on exceptions get the action wording
  const mayAct = canEdit(ctx, "exceptions");
  // English mode: the stored title is Hebrew, so show the type and the entity it concerns
  const titleOf = (e: (typeof list)[number]) => (locale === "en" ? [pair(EXCEPTION_TYPES, e.type, "en"), e.supplier?.name ?? clients.find((c) => c.id === e.clientId)?.name].filter(Boolean).join(" · ") : e.title);
  const base = `/exceptions?${new URLSearchParams(Object.entries({ type: sp.type, sev: sp.sev, owner: sp.owner }).filter(([, v]) => v) as [string, string][]).toString()}`;
  const filtered = !!(sp.type || sp.sev || sp.owner);

  return (
    <div className="space-y-5">
      <PageHeader title={L("חריגות", "Exceptions")}
        subtitle={<>{openN === 1 ? L("חריגה פתוחה אחת", "1 open exception") : L(`${openN} חריגות פתוחות`, `${openN} open exceptions`)} · {highN === 1 ? L("אחת בחומרה גבוהה", "1 high severity") : L(`${highN} בחומרה גבוהה`, `${highN} high severity`)} · {L("כל חריגה דורשת החלטה מתועדת", "every exception needs a documented decision")}</>} />
      <Tabs base={base} current={tab} tabs={[{ key: "open", label: L("פתוחות", "Open"), count: openN }, { key: "closed", label: L("סגורות", "Closed"), count: closedN }]} />
      <ExFilters values={{ type: sp.type ?? "", sev: sp.sev ?? "", owner: sp.owner ?? "" }}
        types={Object.keys(EXCEPTION_TYPES).map((k) => ({ v: k, l: pair(EXCEPTION_TYPES, k, locale) }))}
        sevs={Object.keys(SEVERITY).map((k) => ({ v: k, l: locale === "en" ? SEVERITY[k].en : SEVERITY[k].he }))}
        owners={users.map((u) => ({ v: u.id, l: u.name }))} />
      <Card pad={false}>
        {list.length === 0 ? (
          filtered ? <Empty title={L("אין חריגות שתואמות לסינון", "No exceptions match the filters")} action={<Link className="btn" href={`/exceptions?tab=${tab}`}>{L("ניקוי מסננים", "Clear filters")}</Link>} />
            : <Empty tone={tab === "open" ? "positive" : "neutral"} title={tab === "open" ? L("אין חריגות פתוחות", "No open exceptions") : L("אין חריגות סגורות", "No closed exceptions")} body={tab === "open" ? L("חריגה חדשה תיפתח כאן אוטומטית עם אחראי.", "A new exception opens here automatically with an owner.") : undefined} />
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>{L("חומרה", "Severity")}</th><th>{L("חריגה", "Exception")}</th><th>{L("סוג", "Type")}</th><th>{L("ישות", "Entity")}</th><th>{tab === "open" ? L("פתוח", "Age") : L("נסגר", "Closed")}</th><th>{L("אחראי", "Owner")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{tab === "open" ? L("פעולה", "Action") : L("החלטה", "Decision")}</th></tr></thead>
              <tbody>
                {list.map((e) => {
                  const req = reqs.find((r) => r.id === e.requestId);
                  const cl = clients.find((c) => c.id === e.clientId);
                  return (
                    <tr key={e.id}>
                      <td><StatusPill map={SEVERITY} value={e.severity} locale={locale} /></td>
                      <td className="max-w-[320px]"><Link href={`/exceptions/${e.id}`} className="block truncate font-medium hover:text-accent">{titleOf(e)}</Link><div className="ltr text-[12px] text-ink-3">{e.number}</div></td>
                      <td className="whitespace-nowrap text-ink-2">{pair(EXCEPTION_TYPES, e.type, locale)}</td>
                      <td className="text-[12.5px]">{e.supplier && <Link href={`/suppliers/${e.supplier.id}`} className="block hover:text-accent">{e.supplier.name}</Link>}{req && <Link href={`/payments/${req.id}`} className="ltr block text-ink-3 hover:text-accent">{req.number}</Link>}{cl && <Link href={`/clients/${cl.id}`} className="block hover:text-accent">{cl.name}</Link>}</td>
                      <td className="whitespace-nowrap text-ink-2">{tab === "open" ? ago(e.createdAt, locale) : date(e.closedAt)}</td>
                      <td className="text-ink-2">{tab === "open" ? userName(e.ownerId) : userName(e.closedById)}</td>
                      <td className="num text-end whitespace-nowrap">{e.amount != null ? money(e.amount, e.currency) : "—"}</td>
                      <td>{tab === "open" ? <Link href={`/exceptions/${e.id}`} className={mayAct ? "btn btn-sm" : "btn btn-sm btn-ghost"}>{mayAct ? actionLabel[e.type] ?? L("טיפול", "Handle") : L("צפייה", "View")}</Link> : <span className="text-[12.5px] text-ink-2">{decisionLabel[e.decision ?? ""] ?? e.decision ?? "—"}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[12.5px] text-ink-3">{L("חריגה שנסגרה נשארת מקושרת לדרישה ולספק לצורך ניתוח מגמות — האנליטיקה מציגה חריגות לפי סוג, ספק ומחלקה.", "A closed exception stays linked to its request and supplier for trend analysis — analytics shows exceptions by type, supplier and department.")}</p>
    </div>
  );
}
