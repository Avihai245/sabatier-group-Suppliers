import Link from "next/link";
import { requireUser, canView, canEdit, can } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, date, termsLabel, num } from "@/lib/format";
import { PageHeader, ButtonLink, Denied, Notice, Empty } from "@/components/ui";
import { SUPPLIER_STATUS, CATEGORIES, DOC_TYPES, catLabel, label } from "@/lib/status";
import { VIEWS, listWhere, supplierHealth, HEALTH_META, type ListParams } from "./_lib/server";
import { SupplierTable, SavedViews, FilterDisclosure, type Row } from "./ListClient";

const PAGE = 50;
const SORTS = ["last", "paid", "name", "number", "status", "created"] as const;

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "suppliers")) return <Denied screen={L("ספקים", "Suppliers")} locale={locale} />;
  const sp = await searchParams;
  const p: ListParams = {
    view: VIEWS.some((v) => v.key === sp.view) ? sp.view! : "all",
    cat: sp.cat ?? "", q: (sp.q ?? "").slice(0, 80), owner: sp.owner ?? "",
    sort: (SORTS as readonly string[]).includes(sp.sort ?? "") ? sp.sort! : "last",
    dir: sp.dir === "asc" ? "asc" : "desc", page: Math.max(1, Number(sp.page) || 1),
  };
  const O = ctx.org.id;
  const edit = canEdit(ctx, "suppliers");

  const [byStatus, total, matched, paidAgg, users, pendingReview, views] = await Promise.all([
    db.supplier.groupBy({ by: ["status"], where: listWhere(O, p, false), _count: true }),
    db.supplier.count({ where: { organizationId: O } }),
    db.supplier.findMany({ where: listWhere(O, p), select: { id: true, name: true, number: true, status: true, createdAt: true } }),
    db.paymentRequest.groupBy({ by: ["supplierId"], where: { organizationId: O, status: "paid" }, _sum: { total: true }, _max: { paidAt: true } }),
    db.user.findMany({ where: { organizationId: O, status: "active" }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
    db.supplier.count({ where: { organizationId: O, status: "review" } }),
    db.savedView.findMany({ where: { organizationId: O, userId: ctx.user.id, screen: "suppliers" }, orderBy: { createdAt: "asc" } }),
  ]);
  const onlyReview = pendingReview === 1 ? await db.supplier.findFirst({ where: { organizationId: O, status: "review" }, select: { id: true, name: true } }) : null;
  const counts = Object.fromEntries(VIEWS.map((v) => [v.key, byStatus.filter((s) => !v.statuses || v.statuses.includes(s.status)).reduce((a, b) => a + b._count, 0)]));
  const paid = new Map(paidAgg.map((a) => [a.supplierId, { sum: a._sum.total ?? 0, last: a._max.paidAt }]));
  const statusOrder = Object.keys(SUPPLIER_STATUS);
  const sgn = p.dir === "asc" ? 1 : -1;
  const sorted = [...matched].sort((a, b) => {
    let c = 0;
    if (p.sort === "name") c = a.name.localeCompare(b.name, locale);
    else if (p.sort === "number") c = a.number.localeCompare(b.number);
    else if (p.sort === "status") c = statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status);
    else if (p.sort === "created") c = a.createdAt.getTime() - b.createdAt.getTime();
    else if (p.sort === "paid") c = (paid.get(a.id)?.sum ?? 0) - (paid.get(b.id)?.sum ?? 0);
    else c = (paid.get(a.id)?.last?.getTime() ?? 0) - (paid.get(b.id)?.last?.getTime() ?? 0);
    return c * sgn || a.number.localeCompare(b.number);
  });
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const page = Math.min(p.page, pages);
  const pageIds = sorted.slice((page - 1) * PAGE, page * PAGE).map((x) => x.id);
  const full = await db.supplier.findMany({
    where: { id: { in: pageIds }, organizationId: O },
    include: { documents: { select: { type: true, name: true, required: true, validUntil: true, status: true } }, bankAccounts: { select: { status: true } } },
  });
  const uname = new Map(users.map((u) => [u.id, u.name]));
  const rows: Row[] = pageIds.map((id) => full.find((s) => s.id === id)!).filter(Boolean).map((s) => {
    const h = supplierHealth(s);
    const pd = paid.get(s.id);
    return {
      id: s.id, number: s.number, name: s.name, legalId: s.legalId ?? "", cat: catLabel(s.category, locale), status: s.status,
      statusLabel: label(SUPPLIER_STATUS, s.status, locale), statusTone: SUPPLIER_STATUS[s.status]?.tone ?? "neutral", statusShape: SUPPLIER_STATUS[s.status]?.shape ?? "hollow",
      health: h.level, healthLabel: locale === "en" ? HEALTH_META[h.level].en : HEALTH_META[h.level].he,
      healthNote: (locale === "en" ? h.en : h.he).slice(0, 2).join(" · ") || (locale === "en" ? HEALTH_META[h.level].en : HEALTH_META[h.level].he),
      owner: s.ownerId ? uname.get(s.ownerId) ?? "—" : "—", paid: pd ? money(pd.sum, s.currency) : "—", last: pd?.last ? date(pd.last) : "—",
      terms: termsLabel(s.paymentTerms, locale), email: s.email ?? "",
    };
  });

  const qs = (o: Partial<Record<keyof ListParams, string | number>>) => {
    const m: Record<string, string> = { view: p.view, cat: p.cat, q: p.q, owner: p.owner, sort: p.sort, dir: p.dir, page: String(page) };
    for (const [k, v] of Object.entries(o)) m[k] = String(v ?? "");
    if (!("page" in o)) m.page = "1";
    const s = new URLSearchParams(Object.entries(m).filter(([k, v]) => v && !(k === "page" && v === "1") && !(k === "view" && v === "all") && !(k === "sort" && v === "last") && !(k === "dir" && v === "desc")));
    return `/suppliers${s.toString() ? "?" + s : ""}`;
  };
  const filtered = !!(p.cat || p.q || p.owner || p.view !== "all");
  const active = [
    p.view !== "all" && (locale === "en" ? VIEWS.find((v) => v.key === p.view)!.en : VIEWS.find((v) => v.key === p.view)!.he),
    p.cat && `${L("קטגוריה", "Category")}: ${catLabel(p.cat, locale)}`,
    p.owner && `${L("אחראי", "Owner")}: ${p.owner === "none" ? L("ללא", "none") : uname.get(p.owner) ?? "—"}`,
    p.q && `${L("חיפוש", "Search")}: “${p.q}”`,
  ].filter(Boolean) as string[];
  const exportHref = `/api/suppliers/export?${new URLSearchParams(Object.entries({ view: p.view, cat: p.cat, q: p.q, owner: p.owner }).filter(([, v]) => v))}`;
  const sortOpts: [string, string][] = [["last", L("תשלום אחרון", "Last payment")], ["paid", L("סה״כ שולם", "Total paid")], ["name", L("שם", "Name")], ["number", L("מספר ספק", "Supplier no.")], ["status", L("סטטוס", "Status")], ["created", L("תאריך יצירה", "Created")]];

  return (
    <div className="space-y-5">
      <PageHeader
        kicker={L("עם מי עובדים", "Who we work with")}
        title={L("ספקים", "Suppliers")}
        subtitle={`${num(total)} ${L("ספקים", "suppliers")} · ${num(counts.active)} ${L("פעילים", "active")} · ${num(counts.onboarding + counts.review + counts.signature)} ${L("בתהליך קליטה", "onboarding")} · ${num(counts.hold)} ${L("מושהים", "on hold")}`}
        actions={edit ? (
          <>
            <ButtonLink href="/suppliers/import">{L("ייבוא ספקים", "Import suppliers")}</ButtonLink>
            <ButtonLink href="/suppliers/new">{L("יצירה ידנית", "Create manually")}</ButtonLink>
            {can(ctx, "invite") && <ButtonLink href="/suppliers/invite" variant="primary">{L("הזמנה במייל", "Invite by email")}</ButtonLink>}
          </>
        ) : undefined}
      />

      {pendingReview > 0 && (
        <Notice tone="warn"
          title={onlyReview
            ? L(`${onlyReview.name} השלים את שאלון הקליטה וממתין לאישורך`, `${onlyReview.name} completed onboarding and awaits your review`)
            : L(`${pendingReview} ספקים השלימו את שאלון הקליטה וממתינים לאישורך`, `${pendingReview} suppliers completed onboarding and await your review`)}
          action={<ButtonLink href={onlyReview ? `/suppliers/${onlyReview.id}` : qs({ view: "review" })} size="sm">{onlyReview ? L("מעבר לבדיקה", "Review now") : L("הצגה ובדיקה", "Show & review")}</ButtonLink>}>
          {L("ספק לא מקבל גישה ולא יכול להגיש דרישות תשלום לפני אישור.", "A supplier gets no access and cannot submit payment requests before approval.")}
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <Link key={v.key} href={qs({ view: v.key })} className="chip" aria-current={p.view === v.key ? "page" : undefined}>
            {locale === "en" ? v.en : v.he} <span className="n num">{counts[v.key]}</span>
          </Link>
        ))}
        <div className="ms-auto">
          <SavedViews views={views.map((v) => ({ id: v.id, name: v.name, href: `/suppliers?${new URLSearchParams(j<Record<string, string>>(v.params, {}))}` }))} current={{ view: p.view, cat: p.cat, q: p.q, owner: p.owner, sort: p.sort, dir: p.dir }} />
        </div>
      </div>

      <FilterDisclosure active={[p.cat, p.q, p.owner].filter(Boolean).length + (p.sort !== "last" || p.dir !== "desc" ? 1 : 0)}>
      <form method="get" action="/suppliers" className="card card-pad flex flex-wrap items-end gap-3">
        {p.view !== "all" && <input type="hidden" name="view" value={p.view} />}
        <label className="w-full min-w-0 sm:w-auto sm:min-w-[220px] sm:flex-1">
          <span className="lbl">{L("חיפוש", "Search")}</span>
          <input name="q" defaultValue={p.q} className="inp" placeholder={L("שם, מספר ספק, ח.פ או אימייל", "Name, supplier no., company ID or email")} />
        </label>
        <label className="w-[calc(50%-6px)] sm:w-44">
          <span className="lbl">{L("קטגוריה", "Category")}</span>
          <select name="cat" defaultValue={p.cat} className="sel">
            <option value="">{L("כל הקטגוריות", "All categories")}</option>
            {CATEGORIES.map((c) => <option key={c[0]} value={c[0]}>{locale === "en" ? c[2] : c[1]}</option>)}
          </select>
        </label>
        <label className="w-[calc(50%-6px)] sm:w-44">
          <span className="lbl">{L("אחראי", "Owner")}</span>
          <select name="owner" defaultValue={p.owner} className="sel">
            <option value="">{L("כולם", "Everyone")}</option>
            <option value="none">{L("ללא אחראי", "No owner")}</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <label className="w-[calc(50%-6px)] sm:w-44">
          <span className="lbl">{L("מיון", "Sort")}</span>
          <select name="sort" defaultValue={p.sort} className="sel">{sortOpts.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="w-[calc(50%-6px)] sm:w-32">
          <span className="lbl">{L("כיוון", "Direction")}</span>
          <select name="dir" defaultValue={p.dir} className="sel"><option value="desc">{L("יורד", "Descending")}</option><option value="asc">{L("עולה", "Ascending")}</option></select>
        </label>
        <button className="btn btn-primary" type="submit">{L("סינון", "Apply")}</button>
        {filtered && <Link href="/suppliers" className="btn btn-ghost">{L("איפוס", "Reset")}</Link>}
      </form>
      </FilterDisclosure>

      {total === 0 ? (
        <div className="card">
          <Empty title={L("אין עוד ספקים", "No suppliers yet")} body={L("שלחו הזמנה או ייבאו רשימה קיימת.", "Send an invitation or import an existing list.")}
            action={edit ? <div className="flex gap-2"><ButtonLink href="/suppliers/invite" variant="primary">{L("הזמנת ספק", "Invite a supplier")}</ButtonLink><ButtonLink href="/suppliers/import">{L("ייבוא CSV", "Import CSV")}</ButtonLink></div> : undefined} />
        </div>
      ) : rows.length === 0 ? (
        <div className="card">
          <Empty title={L("אין ספקים שתואמים לסינון", "No suppliers match the filter")}
            body={<>{L("התצוגה, הקטגוריה או מילת החיפוש מצמצמות את הרשימה לאפס.", "The view, category or search term narrow the list to zero.")}<div className="mt-3 flex flex-wrap justify-center gap-1.5">{active.map((a) => <span key={a} className="pill pill-neutral">{a}</span>)}</div></>}
            action={<ButtonLink href="/suppliers">{L("איפוס מסננים", "Clear filters")}</ButtonLink>} />
        </div>
      ) : (
        <SupplierTable
          rows={rows}
          canEdit={edit}
          canExport={can(ctx, "export")}
          owners={users.map((u) => ({ id: u.id, name: u.name }))}
          docTypes={Object.entries(DOC_TYPES).filter(([k]) => !["invoice", "proof", "contract"].includes(k)).map(([k, v]) => ({ key: k, label: locale === "en" ? v[1] : v[0] }))}
          exportAllHref={exportHref}
          pager={{ from: (page - 1) * PAGE + 1, to: (page - 1) * PAGE + rows.length, total: sorted.length, page, pages, prev: page > 1 ? qs({ page: page - 1 }) : null, next: page < pages ? qs({ page: page + 1 }) : null }}
        />
      )}
    </div>
  );
}
