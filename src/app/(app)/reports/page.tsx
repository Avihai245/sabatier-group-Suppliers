import { InsightsTabs } from "@/components/SectionTabs";
import Link from "next/link";
import { Download, FileText, FileSpreadsheet, Play } from "lucide-react";
import { requireUser, canView, can } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { addMonths, ym, monthLabel, ago } from "@/lib/format";
import { Card, PageHeader, Empty, Denied, Pill, Notice } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { CATEGORIES, DEPARTMENTS } from "@/lib/status";
import { allowedTypes, parseParams, buildReport, cellText, paramsToQuery, resolveRange, REPORT_LABEL, type ReportParams, type ReportType } from "@/lib/reports";
import { deptLimit } from "@/lib/insight";
import { ReportForm } from "./ReportForm";
import { deleteReport } from "./actions";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "reports")) return <Denied screen={L("דוחות", "Reports")} locale={locale} />;
  const sp = await searchParams;
  const allowed = allowedTypes(ctx);
  if (!allowed.length) return <Denied screen={L("דוחות", "Reports")} locale={locale} />;
  const params = parseParams(sp, allowed);
  const [rep, saved] = await Promise.all([
    buildReport(ctx, params, locale),
    db.savedReport.findMany({ where: { organizationId: ctx.org.id }, orderBy: { createdAt: "desc" } }),
  ]);
  const users = await db.user.findMany({ where: { organizationId: ctx.org.id, id: { in: saved.map((s) => s.createdBy ?? "") } }, select: { id: true, name: true } });
  const visibleSaved = saved.filter((s) => allowed.includes(s.type as ReportType));
  const cur = ym();
  const ranges = [
    { key: "cur", label: monthLabel(cur, locale) },
    ...[1, 2, 3, 4, 5].map((i) => ({ key: i === 1 ? "prev" : `m:${addMonths(cur, -i)}`, label: monthLabel(addMonths(cur, -i), locale) })),
    { key: "q", label: resolveRange({ range: "q" }, locale).label },
    { key: "pq", label: resolveRange({ range: "pq" }, locale).label },
    { key: "ytd", label: L("מתחילת השנה", "Year to date") },
    { key: "12m", label: L("12 החודשים האחרונים", "Last 12 months") },
    { key: "custom", label: L("טווח מותאם", "Custom range") },
  ];
  if (params.range.startsWith("m:") && !ranges.some((r) => r.key === params.range)) ranges.splice(1, 0, { key: params.range, label: monthLabel(params.range.slice(2), locale) });
  const limit = deptLimit(ctx);
  const depts = DEPARTMENTS.filter((d) => !limit || limit.includes(d[0])).map((d) => ({ key: d[0], label: locale === "en" ? d[2] : d[1] }));
  const cats = CATEGORIES.map((c) => ({ key: c[0], label: locale === "en" ? c[2] : c[1] }));
  const q = paramsToQuery(params);
  const canExport = can(ctx, "export");
  const preview = rep.rows.slice(0, 8);
  const numeric = (k: string) => ["ils", "amt", "num", "pct", "days"].includes(k);
  const activeFilters = [params.dept && L("מחלקה", "Department"), params.cat && L("קטגוריה", "Category"), params.cur].filter(Boolean);

  return (
    <div className="space-y-6">
      <InsightsTabs current="/reports" />
      <PageHeader kicker={L("דוחות ותובנות", "Reports & insights")} title={L("דוחות", "Reports")}
        subtitle={L("בוחרים סוג דוח וטווח, מציגים תצוגה מקדימה, ומייצאים ל־CSV, Excel או PDF", "Pick a report type and range, preview it, and export to CSV, Excel or PDF")} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
        <Card title={L("הגדרות הדוח", "Report settings")}>
          <ReportForm params={params as ReportParams & Record<string, string>} types={allowed.map((t) => ({ key: t, label: L(...REPORT_LABEL[t]) }))} ranges={ranges} depts={depts} cats={cats} />
        </Card>
        <Card title={L("דוחות שמורים", "Saved reports")} subtitle={`${visibleSaved.length} ${L("דוחות", "reports")}`} pad={false}>
          {visibleSaved.length === 0 ? <Empty title={L("אין עדיין דוחות שמורים", "No saved reports yet")} body={L("הגדירו דוח ולחצו ״שמירת הדוח״ כדי להפיק אותו שוב בלחיצה.", "Set up a report and click \"Save report\" to rerun it in one click.")} /> : (
            <ul className="divide-y divide-[var(--line)]">
              {visibleSaved.map((s) => {
                const p = j<Record<string, string>>(s.params, {});
                const { note, ...rp } = p;
                const sq = paramsToQuery(rp);
                const mine = s.createdBy === ctx.user.id || ctx.role === "admin";
                return (
                  <li key={s.id} className="flex items-center gap-2 px-5 py-3">
                    <Link href={`/reports?${sq}`} scroll={false} className="min-w-0 flex-1 group">
                      <div className="truncate text-[13.5px] font-medium group-hover:text-accent">{s.name}</div>
                      <div className="truncate text-[12px] text-ink-3">{L(...REPORT_LABEL[s.type as ReportType])} · {resolveRange({ range: rp.range || "cur", from: rp.from, to: rp.to }, locale).label}{note ? ` · ${note}` : ""} · {users.find((u) => u.id === s.createdBy)?.name ?? "—"} · {ago(s.createdAt, locale)}</div>
                    </Link>
                    <Link href={`/reports?${sq}`} scroll={false} className="btn btn-ghost btn-sm btn-icon" aria-label={L("הפקה", "Run")} title={L("הפקה", "Run")}><Play size={14} strokeWidth={1.6} /></Link>
                    {canExport && <a href={`/api/reports/export?format=xlsx&${sq}`} className="btn btn-ghost btn-sm btn-icon" aria-label="Excel" title="Excel"><Download size={14} strokeWidth={1.6} /></a>}
                    {mine && <ActionButton action={deleteReport} fields={{ id: s.id }} size="sm" variant="ghost" confirm={L(`למחוק את ״${s.name}״?`, `Delete "${s.name}"?`)}>✕</ActionButton>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card title={<span>{rep.title} <span className="text-ink-3">· {rep.rangeLabel}</span></span>}
        subtitle={`${L("תצוגה מקדימה", "Preview")} · ${preview.length} ${L("שורות ראשונות מתוך", "first rows of")} ${rep.rows.length} · ${rep.summary}`}
        pad={false}
        actions={canExport ? (
          <div className="flex flex-wrap gap-1.5">
            <a className="btn btn-sm" href={`/api/reports/export?format=csv&${q}`} download><FileText size={14} strokeWidth={1.6} /> CSV</a>
            <a className="btn btn-sm" href={`/api/reports/export?format=xlsx&${q}`} download><FileSpreadsheet size={14} strokeWidth={1.6} /> Excel</a>
            <a className="btn btn-sm btn-primary" href={`/api/reports/export?format=pdf&${q}`} download><Download size={14} strokeWidth={1.6} /> PDF</a>
          </div>
        ) : (
          <div className="flex items-center gap-2"><button className="btn btn-sm" disabled>CSV · Excel · PDF</button><span className="text-[12px] text-warn-ink">{L("אין לך הרשאת ייצוא — פנו למנהל המערכת", "You don't have export permission — ask your admin")}</span></div>
        )}>
        {rep.note && <div className="border-b border-line px-5 py-2.5 text-[12.5px] text-ink-3">{rep.note}</div>}
        {limit && <div className="border-b border-line px-5 py-2.5"><Notice tone="info">{L("הדוח כולל רק את המחלקות שלך", "The report covers your departments only")}</Notice></div>}
        {rep.rows.length === 0 ? (
          <Empty title={L("אין שורות לדוח בטווח ובמסננים שנבחרו", "No rows for this range and filters")}
            body={activeFilters.length ? `${L("מסננים פעילים", "Active filters")}: ${activeFilters.join(", ")}` : L("נסו טווח רחב יותר.", "Try a wider range.")}
            action={activeFilters.length ? <Link className="btn btn-sm" href={`/reports?${paramsToQuery({ type: params.type, range: params.range, from: params.from, to: params.to })}`} scroll={false}>{L("ניקוי מסננים", "Clear filters")}</Link> : <Link className="btn btn-sm" href={`/reports?${paramsToQuery({ ...params, range: "12m" })}`} scroll={false}>{L("12 החודשים האחרונים", "Last 12 months")}</Link>} />
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr>{rep.cols.map((c) => <th key={c.key} className={numeric(c.kind) ? "text-end" : undefined}>{locale === "en" ? c.en : c.he}</th>)}</tr></thead>
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i}>
                    {rep.cols.map((c) => (
                      <td key={c.key} className={numeric(c.kind) ? "text-end" : undefined}>
                        {c.kind === "status" ? <Pill tone={(r[c.key + "__tone"] as "ok") ?? "neutral"}>{String(r[c.key] ?? "")}</Pill>
                          : numeric(c.kind) || c.kind === "date" || c.kind === "ltr" ? <span className="num">{cellText(c, r, locale) || "—"}</span>
                            : <span className="block max-w-[260px] truncate">{cellText(c, r, locale) || "—"}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                {Object.keys(rep.totals).length > 0 && (
                  <tr className="font-semibold">
                    {rep.cols.map((c) => <td key={c.key} className={numeric(c.kind) ? "text-end" : undefined}><span className="num">{rep.totals[c.key] == null ? "" : cellText(c, rep.totals, locale)}</span></td>)}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {rep.rows.length > preview.length && <div className="border-t border-line px-5 py-2.5 text-[12.5px] text-ink-3">{L(`ועוד ${rep.rows.length - preview.length} שורות בקובץ המיוצא`, `and ${rep.rows.length - preview.length} more rows in the exported file`)}</div>}
      </Card>
    </div>
  );
}
