import Link from "next/link";
import { requireUser, canView, can, sees, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Card, Pill, Empty, Notice } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { auditLabel } from "@/lib/auditLabels";
import { ReauthBox } from "../settings/_shared/client";
import { auditWhere, entityHref, type AuditFilters } from "./query";

const PAGE = 50;

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v.length > 80 ? v.slice(0, 80) + "…" : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = JSON.stringify(v);
  return s.length > 80 ? s.slice(0, 80) + "…" : s;
}

/** before → after rendering: keyed objects become per-key rows, scalars a single row. */
function Diff({ before, after }: { before: string | null; after: string | null }) {
  const b = j<unknown>(before, before), a = j<unknown>(after, after);
  const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  if (b == null && a == null) return <span className="text-ink-3">—</span>;
  if ((isObj(b) || b == null) && (isObj(a) || a == null)) {
    const keys = [...new Set([...Object.keys((b as Record<string, unknown>) ?? {}), ...Object.keys((a as Record<string, unknown>) ?? {})])].slice(0, 8);
    return (
      <ul className="space-y-0.5 text-[12px]">
        {keys.map((k) => {
          const bv = isObj(b) ? b[k] : undefined, av = isObj(a) ? a[k] : undefined;
          return (
            <li key={k} className="leading-snug">
              <span className="ltr text-ink-3">{k}</span>{" "}
              {b != null && <><span className="text-bad-ink line-through decoration-1 opacity-80">{fmt(bv)}</span> <span className="text-ink-3">→</span> </>}
              <span className="text-ok-ink">{fmt(av)}</span>
            </li>
          );
        })}
      </ul>
    );
  }
  return <div className="text-[12px]">{b != null && <><span className="text-bad-ink line-through opacity-80">{fmt(b)}</span> <span className="text-ink-3">→</span> </>}<span className="text-ok-ink">{fmt(a)}</span></div>;
}

export default async function AuditLog({ searchParams }: { searchParams: Promise<AuditFilters & { page?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "audit")) return <Denied screen={L("יומן הביקורת", "Audit log")} locale={locale} />;
  const sp = await searchParams;
  const f: AuditFilters = { entity: sp.entity || "", user: sp.user || "", action: sp.action || "", from: sp.from || "", to: sp.to || "", q: sp.q || "" };
  const page = Math.max(1, Number(sp.page) || 1);
  const where = auditWhere(ctx, f);
  const [rows, total, entities, actors] = await Promise.all([
    db.auditEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    db.auditEvent.count({ where }),
    db.auditEvent.groupBy({ by: ["entityType"], where: { organizationId: ctx.org.id }, _count: true, orderBy: { entityType: "asc" } }),
    db.user.findMany({ where: { organizationId: ctx.org.id }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const active = Object.entries(f).filter(([, v]) => v);
  const qs = (o: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, page: page > 1 ? page : undefined, ...o })) if (v !== undefined && v !== "") p.set(k, String(v));
    return p.toString();
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const canExport = sees(ctx, "audit") && can(ctx, "export");
  const authed = recentlyAuthed(ctx);
  const ACTION_GROUPS = ["auth", "request", "supplier", "bank", "contract", "exception", "batch", "document", "user", "roles", "rule", "org", "period", "form", "session", "jobs", "invitation", "approval", "audit"];

  return (
    <div className="space-y-5">
      <PageHeader kicker={L("ניהול", "Administration")} title={L("יומן הביקורת", "Audit log")} subtitle={L("כל שינוי: מי, מה, מתי, ערך קודם וחדש, מאיזו כתובת רשת ומאיזה מקור. קריאה בלבד.", "Every change: who, what, when, previous and new value, network address and source. Read-only.")} />
      {!sees(ctx, "audit") && <Notice tone="info">{L("מוצגות רק הפעולות שלך — היומן המלא דורש הרשאת ״יומן הביקורת המלא״.", "Showing only your own actions — the full log requires the “Full audit log” permission.")}</Notice>}

      <form className="card card-pad grid gap-3 sm:grid-cols-3 xl:grid-cols-7">
        <label className="block xl:col-span-2"><span className="lbl">{L("חיפוש חופשי", "Free text")}</span><input name="q" defaultValue={f.q} className="inp inp-sm" placeholder={L("ספק, מספר דרישה, ערך…", "Supplier, request no., value…")} /></label>
        <label className="block"><span className="lbl">{L("ישות", "Entity")}</span><select name="entity" defaultValue={f.entity} className="sel inp-sm w-full"><option value="">{L("הכל", "All")}</option>{entities.map((e) => <option key={e.entityType} value={e.entityType}>{e.entityType} ({e._count})</option>)}</select></label>
        <label className="block"><span className="lbl">{L("משתמש", "User")}</span><select name="user" defaultValue={f.user} className="sel inp-sm w-full"><option value="">{L("הכל", "All")}</option><option value="system">{L("מערכת", "System")}</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="block"><span className="lbl">{L("פעולה", "Action")}</span><select name="action" defaultValue={f.action} className="sel inp-sm w-full"><option value="">{L("הכל", "All")}</option>{ACTION_GROUPS.map((g) => <option key={g} value={g + "."}>{g}.*</option>)}</select></label>
        <label className="block"><span className="lbl">{L("מתאריך", "From")}</span><input type="date" name="from" defaultValue={f.from} className="inp inp-sm ltr" /></label>
        <label className="block"><span className="lbl">{L("עד תאריך", "To")}</span><input type="date" name="to" defaultValue={f.to} className="inp inp-sm ltr" /></label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3 xl:col-span-7">
          <button className="btn btn-primary btn-sm">{L("סינון", "Filter")}</button>
          {active.length > 0 && <Link href="/audit" className="btn btn-ghost btn-sm">{L("ניקוי מסננים", "Clear filters")}</Link>}
          <span className="text-[12.5px] text-ink-3">{total.toLocaleString("en-US")} {L("אירועים", "events")}</span>
          <div className="flex-1" />
          {canExport ? (authed ? (
            <a href={`/api/audit/export?${qs({ page: undefined })}`} className="btn btn-sm">{L("ייצוא CSV לתקופה", "Export CSV for the period")}</a>
          ) : (
            <span className="text-[12.5px] text-warn-ink">{L("ייצוא דורש אימות מחדש ←", "Export requires re-authentication →")}</span>
          )) : <span className="text-[12.5px] text-ink-3">{L("ייצוא: נדרשות הרשאת ייצוא והרשאה ליומן הביקורת המלא", "Export needs export + full audit permissions")}</span>}
        </div>
      </form>
      {canExport && !authed && <ReauthBox />}

      <Card pad={false}>
        {rows.length === 0 ? (
          <Empty title={active.length ? L("אין אירועים התואמים למסננים", "No events match the filters") : L("אין עדיין אירועים", "No events yet")}
            body={active.length ? active.map(([k, v]) => `${k}: ${v}`).join(" · ") : undefined}
            action={active.length ? <Link href="/audit" className="btn btn-sm">{L("ניקוי מסננים", "Clear filters")}</Link> : undefined} />
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>{L("זמן", "Time")}</th><th>{L("מבצע", "Actor")}</th><th>{L("פעולה", "Action")}</th><th>{L("ישות", "Entity")}</th><th>{L("לפני ← אחרי", "Before → after")}</th><th>{L("כתובת רשת", "IP")}</th><th>{L("מקור", "Source")}</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const href = entityHref(r.entityType, r.entityId);
                  return (
                    <tr key={r.id} className="align-top">
                      <td className="whitespace-nowrap text-[12.5px]">{dateTime(r.createdAt)}</td>
                      <td className="whitespace-nowrap">{r.actorId ? <Link href={`/audit?${qs({ user: r.actorId, page: undefined })}`} className="hover:text-accent">{r.actorName}</Link> : <span className="text-ink-2">{r.actorName}</span>}</td>
                      <td><div>{auditLabel(r.action, locale)}</div><div className="ltr text-[11px] text-ink-3">{r.action}</div></td>
                      <td className="max-w-[220px]">
                        <div className="text-[11.5px] text-ink-3">{r.entityType}</div>
                        {r.entityLabel ? (href ? <Link href={href} className="hover:text-accent">{r.entityLabel}</Link> : <span>{r.entityLabel}</span>) : href ? <Link href={href} className="text-ink-2 hover:text-accent">{L("פתיחה", "Open")}</Link> : "—"}
                      </td>
                      <td className="max-w-[420px]"><Diff before={r.before} after={r.after} /></td>
                      <td className="ltr whitespace-nowrap text-[12px] text-ink-3">{r.ip ?? "—"}</td>
                      <td><Pill tone={r.source === "system" ? "neutral" : r.source === "API" ? "info" : r.source === "portal" ? "warn" : "neutral"}>{r.source}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px]">
            {page > 1 ? <Link className="btn btn-ghost btn-sm" href={`/audit?${qs({ page: page - 1 })}`}>{L("הקודם", "Previous")}</Link> : <span />}
            <span className="text-ink-3">{L("עמוד", "Page")} {page} / {pages}</span>
            {page < pages ? <Link className="btn btn-ghost btn-sm" href={`/audit?${qs({ page: page + 1 })}`}>{L("הבא", "Next")}</Link> : <span />}
          </div>
        )}
      </Card>
    </div>
  );
}
