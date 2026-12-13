import { MediaTabs } from "@/components/SectionTabs";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, pct, monthLabel, ym, addMonths, dateTime, ago } from "@/lib/format";
import { PageHeader, Card, Kpi, Pill, Empty, Avatar, ButtonLink, clsx } from "@/components/ui";
import { ROLE_LABELS, type Role } from "@/lib/perms";
import { mediaUsers, hasMediaAccess, canManageMediaAccess, MEDIA_SLOTS } from "./access";
import { BudgetTable, OpenMonthButton, CloseMonthButton, ImportFileButton, AccessSlot, type MRow } from "./ui";

export const dynamic = "force-dynamic";

export default async function MediaBudgetsPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  const O = ctx.org.id;
  const ids = mediaUsers(ctx);
  const allowed = hasMediaAccess(ctx);
  const manage = canManageMediaAccess(ctx);
  const authUsers = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } }) : [];
  const accessAudit = await db.auditEvent.findFirst({ where: { organizationId: O, action: "media.access_replaced" }, orderBy: { createdAt: "desc" } });

  const accessCard = async () => {
    const users = manage ? await db.user.findMany({ where: { organizationId: O, status: "active" }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
    return (
      <Card title={L("מורשי גישה", "Authorized users")} subtitle={L("הגישה נקבעת לפי שם משתמש ולא לפי תפקיד, ואינה מופיעה במטריצת ההרשאות", "Access is granted by named user, not by role, and is not part of the permission matrix")}>
        <ul className="space-y-3">
          {Array.from({ length: MEDIA_SLOTS }, (_, i) => {
            const u = authUsers.find((x) => x.id === ids[i]);
            return (
              <li key={i} className="flex flex-wrap items-center gap-3">
                {u ? <Avatar name={u.name} tone={i} /> : <span className="avatar bg-fill text-ink-3">—</span>}
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{u?.name ?? L("מקום פנוי", "Empty slot")}</div>
                  <div className="text-[12px] text-ink-3">{u ? (locale === "en" ? ROLE_LABELS[u.role as Role]?.[1] : ROLE_LABELS[u.role as Role]?.[0]) : L("טרם הוגדר", "Not assigned")}</div>
                </div>
                {manage && <AccessSlot slot={i} current={ids[i] ?? ""} users={users} />}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[12px] text-ink-3">
          {manage ? L("רק בעל החשבון הראשי יכול להחליף מורשה, והפעולה נרשמת ביומן הביקורת.", "Only the main account owner can replace an authorized user; the change is written to the audit log.") : L("החלפת מורשה — רק על ידי בעל החשבון הראשי (מנהל המערכת).", "Replacing an authorized user — main account owner (admin) only.")}
          {accessAudit && ` ${L("שינוי אחרון", "Last change")}: ${accessAudit.actorName} · ${ago(accessAudit.createdAt, locale)}.`}
        </p>
      </Card>
    );
  };

  if (!allowed) {
    return (
      <div className="space-y-6">
        <MediaTabs current="/media-budgets" />
        <div className="card mx-auto mt-10 max-w-xl card-pad text-center">
          <div className="kicker mb-2">{L("אזור מוגבל", "Restricted area")}</div>
          <h2 className="text-[20px]">{L("תקציבי מדיה · אזור מאובטח", "Media budgets · secured area")}</h2>
          <p className="mt-2 text-ink-2">{L(`ניצול התקציב הממומן פתוח ל־${MEDIA_SLOTS} מורשים בעלי שם בלבד. הגישה אינה נגזרת מתפקיד ואינה ניתנת לשינוי ממטריצת ההרשאות — רק בעל החשבון הראשי יכול להחליף מורשה, והפעולה נרשמת ביומן הביקורת.`, `Client media-budget utilisation is open to ${MEDIA_SLOTS} named users only. Access is not derived from role and cannot be changed in the permission matrix — only the main account owner can replace an authorized user, and that is written to the audit log.`)}</p>
          {authUsers.length > 0 && <p className="mt-3 text-[13px] text-ink-3">{L("מורשים כעת", "Currently authorized")}: {authUsers.map((u) => u.name).join(" · ")}</p>}
          <Link href="/" className="btn mt-4">{L("חזרה ללוח הבקרה", "Back to dashboard")}</Link>
        </div>
        {manage && <div className="mx-auto max-w-xl">{await accessCard()}</div>}
      </div>
    );
  }

  const sp = await searchParams;
  const cur = ym();
  const month = sp.m && /^\d{4}-\d{2}$/.test(sp.m) ? sp.m : cur;
  const monthsNav = Array.from({ length: 6 }, (_, i) => addMonths(cur, i - 4)); // 4 back … next month
  if (!monthsNav.includes(month)) monthsNav.unshift(month);

  const [rowsRaw, closes, clients, users, openedMonths] = await Promise.all([
    db.mediaBudget.findMany({ where: { organizationId: O, month } }),
    db.mediaMonthClose.findMany({ where: { organizationId: O } }),
    db.client.findMany({ where: { organizationId: O } }),
    db.user.findMany({ where: { organizationId: O }, select: { id: true, name: true } }),
    db.mediaBudget.groupBy({ by: ["month"], where: { organizationId: O } }),
  ]);
  const close = closes.find((c) => c.month === month);
  const closed = !!close;
  const opened = new Set(openedMonths.map((m) => m.month));
  const rows: MRow[] = rowsRaw.map((r) => {
    const c = clients.find((x) => x.id === r.clientId);
    return { id: r.id, clientId: r.clientId, name: c?.name ?? "?", number: c?.number ?? "", owner: users.find((u) => u.id === c?.ownerId)?.name ?? "—", defined: c?.mediaBudget ?? 0, approved: r.approved, approvedSource: r.approvedSource, spent: r.spent, spentSource: r.spentSource, feePct: r.feePct };
  }).sort((a, b) => b.approved - a.approved);
  const missing = clients.filter((c) => c.status === "active" && c.mediaBudget > 0 && !rowsRaw.some((r) => r.clientId === c.id));
  const st = (r: MRow) => (r.spentSource === "pending" ? "pending" : r.spent > r.approved ? "over" : r.approved > 0 && r.spent / r.approved < 0.9 ? "partial" : "ok");
  const approved = rows.reduce((s, r) => s + r.approved, 0);
  const spent = rows.reduce((s, r) => s + r.spent, 0);
  const rest = rows.filter((r) => r.spentSource !== "pending").reduce((s, r) => s + Math.max(0, r.approved - r.spent), 0);
  const partial = rows.filter((r) => st(r) === "partial").length;
  const over = rows.filter((r) => st(r) === "over");
  const counts = { auto: rows.filter((r) => r.spentSource === "auto").length, pm: rows.filter((r) => r.approvedSource === "pm").length, manual: rows.filter((r) => r.spentSource === "manual").length, pending: rows.filter((r) => r.spentSource === "pending").length };

  return (
    <div className="space-y-6">
      <MediaTabs current="/media-budgets" />
      <PageHeader
        kicker={<span className="inline-flex items-center gap-2">{L("אזור מאובטח", "Secured area")} <Pill tone="info">{L(`${MEDIA_SLOTS} מורשים בלבד`, `${MEDIA_SLOTS} authorized users only`)}</Pill></span>}
        title={`${L("תקציבי מדיה · לקוחות", "Media budgets · clients")} · ${monthLabel(month, locale)}`}
        subtitle={L("כספי לקוח שמנוצלים בפלטפורמות — לא להתבלבל עם ״תקציבי פרויקטים״ בכרטיס הספק, שקובע מה ספק מורשה להגיש", "Client money spent on ad platforms — not to be confused with supplier “project budgets”, which cap what a supplier may submit")}
        actions={<>
          {rows.length > 0 && <ButtonLink href={`/media-budgets/export?m=${month}`} variant="ghost">{L("ייצוא", "Export")}</ButtonLink>}
          {!closed && rows.length > 0 && <ImportFileButton month={month} />}
        </>}
      />

      <div className="flex flex-wrap items-center gap-2">
        {monthsNav.map((m) => (
          <Link key={m} href={`/media-budgets?m=${m}`} className="chip" aria-current={m === month ? "page" : undefined}>
            {monthLabel(m, locale)}
            {closes.some((c) => c.month === m) ? <span className="n">{L("נסגר", "closed")}</span> : !opened.has(m) ? <span className="n">{L("פתיחה", "open")}</span> : null}
          </Link>
        ))}
        <span className="text-[12px] text-ink-3">{L("חודש חדש נפתח אוטומטית עם כל הלקוחות הפעילים", "A new month opens automatically with every active client")}</span>
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <Empty title={closed ? L("החודש נסגר בלי שורות", "Month was closed with no rows") : L("החודש הזה עוד לא נפתח", "This month hasn't been opened yet")}
            body={L("פתיחת החודש תטען אוטומטית את כל הלקוחות הפעילים עם התקציב המוגדר להם בתיק.", "Opening the month loads every active client with the budget set in their client file.")}
            action={!closed ? <OpenMonthButton month={month} /> : undefined} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label={L("תקציב מאושר", "Approved budget")} value={money(approved)} sub={`${rows.length} ${L("לקוחות בחודש", "clients this month")}`} />
            <Kpi label={L("נוצל בפועל", "Actually spent")} value={money(spent)} sub={`${approved ? pct((spent / approved) * 100) : "—"} ${L("מהתקציב", "of budget")}`} />
            <Kpi label={L("יתרה לא מנוצלת", "Unused remainder")} value={money(rest)} tone={partial ? "warn" : undefined} sub={`${partial} ${L("לקוחות בניצול חלקי", "clients with partial use")}`} />
            <Kpi label={L("חריגות תקציב", "Budget overruns")} value={over.length} tone={over.length ? "bad" : undefined} sub={over.length ? `${money(over.reduce((s, r) => s + r.spent - r.approved, 0))} ${L("מעל התקציב המאושר", "above approved")}` : L("אין חריגות", "No overruns")} />
          </div>

          {!closed && missing.length > 0 && (
            <div className="notice notice-info"><div className="flex-1">{L(`${missing.length} לקוחות פעילים עם תקציב בתיק עוד לא בחודש: ${missing.map((c) => c.name).join(", ")}`, `${missing.length} active clients with a file budget are not in the month yet: ${missing.map((c) => c.name).join(", ")}`)}</div><OpenMonthButton month={month} label={L("הוספה לחודש", "Add to month")} variant="secondary" /></div>
          )}

          <Card title={`${L("סגירת חודש", "Month close")} · ${monthLabel(month, locale)}`}
            actions={closed ? <Pill tone="ok" shape="solid">{L(`נסגר ע״י ${close!.byName} · ${dateTime(close!.createdAt)}`, `Closed by ${close!.byName} · ${dateTime(close!.createdAt)}`)}</Pill> : <CloseMonthButton month={month} pending={counts.pending} />}>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {[[counts.auto, L("מסונכרן מ־Meta / Google · נעול", "Synced from Meta / Google · locked")], [counts.pm, L("תקציב עודכן ע״י מנהלת מוצר", "Budget updated by product manager")], [counts.manual, L("ניצול הוזן ידנית", "Spend entered manually")], [counts.pending, L("ממתין לקמפיינר", "Waiting for the campaigner")]].map(([n, l], i) => (
                <div key={i}><div className={clsx("num w-fit text-[22px] font-semibold", i === 3 && Number(n) > 0 && "text-warn-ink")}>{n}</div><div className="text-[12.5px] text-ink-3">{l}</div></div>
              ))}
            </div>
            <p className="mt-3 text-[12.5px] text-ink-3">{closed ? L("החודש אושר ונסגר — הנתונים לקריאה בלבד. שינוי תקציב בתיק הלקוח לא משנה חודש סגור.", "The month is approved and closed — read only. Changing the budget in a client file doesn't alter a closed month.") : L("הקמפיינר לא מזין מחדש תקציב שמנהלת המוצר כבר עדכנה, ולא ניצול שמגיע אוטומטית — רק את השורות שמסומנות ״ממתין להזנה״.", "The campaigner doesn't re-enter a budget the PM already updated, nor auto-synced spend — only rows marked “pending input”.")}</p>
          </Card>

          <BudgetTable rows={rows} month={month} closed={closed} />
        </>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {await accessCard()}
        <Card title={L("איך החודש מתמלא", "How the month fills")}>
          <ol className="space-y-2 text-[13.5px] text-ink-2">
            <li>1 · {L("לקוח פעיל עם ״תקציב ממומן חודשי״ בתיק נכנס אוטומטית לחודש החדש.", "An active client with a monthly media budget in its file enters the new month automatically.")}</li>
            <li>2 · {L("התקציב המאושר נטען מהתיק; שינוי בתיק לא משנה חודשים שנסגרו.", "The approved budget loads from the file; changes in the file don't alter closed months.")}</li>
            <li>3 · {L("הניצול מתמלא מסנכרון Meta / Google, בקליטת קובץ פלטפורמות, במילוי מרובה או ידנית לכל שורה.", "Spend fills from Meta / Google sync, a platform file import, bulk fill, or manually per row.")}</li>
            <li>4 · {L("חריגה או ניצול חלקי נצבעים מיד ומדווחים בדשבורד.", "Overruns and partial use are flagged immediately and reported on the dashboard.")}</li>
          </ol>
        </Card>
      </div>
    </div>
  );
}
