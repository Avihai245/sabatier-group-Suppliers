import Link from "next/link";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { date, dateTime, ago } from "@/lib/format";
import { DOC_STATUS, DOC_TYPES, SUPPLIER_STATUS, pair, label } from "@/lib/status";
import { PageHeader, Kpi, StatusPill, Empty, ButtonLink, Pill, Denied, clsx } from "@/components/ui";
import { getDocRules, validityStatus, latestPerType, requiredTypesByEntity, daysLeft, CERT_TYPES } from "@/lib/docscan";
import { Pager, pageOf } from "@/components/Pager";
import { NotifyButton, RequestButton, UploadButton, RulesForm, ScanButton } from "./DocActions";
import { ReviewDoc } from "../suppliers/[id]/ProfileClient";
import { requiredDocTypes } from "../suppliers/_lib/server";

const PAGE = 50;
const VIEWS = ["pending", "attention", "all", "expiring", "expired", "missing", "valid"] as const;
const DEFAULT_VIEW = "attention";
type View = (typeof VIEWS)[number];

type Row = {
  key: string; supplierId: string; supplierName: string; supplierNumber: string; supplierStatus: string; type: string; name: string;
  required: boolean; validUntil: Date | null; left: number | null; status: string; docId: string | null; version: number; lastNotice: Date | null; blocking: boolean;
};

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; page?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "documents")) return <Denied screen={L("מסמכי ספקים ותוקף", "Supplier documents")} locale={locale} />;
  const sp = await searchParams;
  const view: View = (VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as View) : DEFAULT_VIEW;
  const q = (sp.q ?? "").trim().toLowerCase();
  const O = ctx.org.id;
  const edit = canEdit(ctx, "documents");
  // approving / rejecting a supplier's upload is the supplier-profile action: same permission as there
  const review = canEdit(ctx, "suppliers");

  const [rules, docs, suppliers, reqTypes, notices, lastScan, invitations] = await Promise.all([
    getDocRules(O),
    db.document.findMany({ where: { organizationId: O, supplierId: { not: null }, type: { in: [...CERT_TYPES] } }, select: { id: true, supplierId: true, type: true, name: true, required: true, validUntil: true, status: true, version: true, createdAt: true } }),
    db.supplier.findMany({ where: { organizationId: O, status: { notIn: ["archived", "invited", "expired"] } }, select: { id: true, name: true, number: true, status: true, entityType: true } }),
    requiredTypesByEntity(O),
    db.documentRequest.findMany({ where: { organizationId: O, type: { in: [...CERT_TYPES] } }, select: { supplierId: true, type: true, status: true, lastReminderAt: true, createdAt: true } }),
    db.auditEvent.findFirst({ where: { organizationId: O, action: "documents.scan" }, orderBy: { createdAt: "desc" } }),
    db.invitation.findMany({ where: { organizationId: O }, select: { supplierId: true, requiredDocs: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
  ]);
  // latest onboarding invitation per supplier: its document list is what the supplier was asked for (same rule as the supplier page)
  const invDocs = new Map<string, string[]>();
  for (const i of invitations) if (i.supplierId && !invDocs.has(i.supplierId)) invDocs.set(i.supplierId, j<string[]>(i.requiredDocs, []));
  const supById = new Map(suppliers.map((s) => [s.id, s]));
  // Latest reminder per supplier+type, built once (was a filter over all notices for every row).
  const noticeMap = new Map<string, Date>();
  for (const n of notices) {
    const k = `${n.supplierId}:${n.type}`; const d = n.lastReminderAt ?? n.createdAt; const m = noticeMap.get(k);
    if (!m || d > m) noticeMap.set(k, d);
  }
  const lastNotice = (supId: string, type: string) => noticeMap.get(`${supId}:${type}`) ?? null;

  const rows: Row[] = [];
  for (const d of latestPerType(docs)) {
    const s = supById.get(d.supplierId!);
    if (!s) continue;
    const status = validityStatus(d, rules.lead);
    rows.push({ key: d.id, supplierId: s.id, supplierName: s.name, supplierNumber: s.number, supplierStatus: s.status, type: d.type, name: d.name, required: d.required, validUntil: d.validUntil, left: daysLeft(d.validUntil), status, docId: d.id, version: d.version, lastNotice: lastNotice(s.id, d.type), blocking: d.required && status === "expired" });
  }
  // "missing" = a required type with no non-rejected document of that type at all (same as the supplier page)
  const present = new Set(docs.filter((d) => d.status !== "rejected").map((d) => `${d.supplierId}:${d.type}`));
  for (const s of suppliers.filter((x) => ["active", "hold", "signature"].includes(x.status))) {
    for (const t of requiredDocTypes(s.entityType, invDocs.get(s.id) ?? null, reqTypes)) {
      if (present.has(`${s.id}:${t}`)) continue;
      rows.push({ key: `${s.id}:${t}`, supplierId: s.id, supplierName: s.name, supplierNumber: s.number, supplierStatus: s.status, type: t, name: pair(DOC_TYPES, t, locale), required: true, validUntil: null, left: null, status: "missing", docId: null, version: 0, lastNotice: lastNotice(s.id, t), blocking: true });
    }
  }
  const count = (v: View) => rows.filter((r) => match(r, v)).length;
  function match(r: Row, v: View) {
    if (v === "all") return true;
    if (v === "attention") return ["expiring", "expired", "missing"].includes(r.status);
    return r.status === v;
  }
  const shown = rows
    .filter((r) => match(r, view))
    .filter((r) => !q || `${r.supplierName} ${r.supplierNumber} ${r.name} ${pair(DOC_TYPES, r.type, locale)}`.toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || (a.left ?? 9999) - (b.left ?? 9999) || a.supplierName.localeCompare(b.supplierName));

  // one page of rows is rendered (each row carries its own action dialogs): the rest are a click away
  const page = Math.min(pageOf(sp.page), Math.max(1, Math.ceil(shown.length / PAGE)));
  const pageRows = shown.slice((page - 1) * PAGE, page * PAGE);
  const pageHref = (n: number) => `/documents?${new URLSearchParams({ ...(view !== DEFAULT_VIEW ? { view } : {}), ...(sp.q ? { q: sp.q } : {}), page: String(n) })}`;
  const expiring = rows.filter((r) => r.status === "expiring");
  const expiredBlocking = rows.filter((r) => r.status === "expired" && r.required);
  const missing = rows.filter((r) => r.status === "missing");
  const valid = rows.filter((r) => r.status === "valid");
  const typeOpts = Object.keys(DOC_TYPES).filter((k) => !["invoice", "receipt", "tax_invoice", "tax_invoice_receipt", "proof", "contract"].includes(k)).map((k) => ({ key: k, label: pair(DOC_TYPES, k, locale) }));
  const certTypeOpts = (CERT_TYPES as readonly string[]).map((k) => ({ key: k, label: pair(DOC_TYPES, k, locale) }));
  const scan = lastScan?.after ? (JSON.parse(lastScan.after) as { suppliersNotified?: number; expiring?: number; expired?: number }) : null;
  const viewLabel: Record<View, string> = {
    pending: L("ממתין לבדיקה", "Pending review"), all: L("כל האישורים", "All certificates"), attention: L("דורש טיפול", "Needs action"), expiring: L(`פג בתוך ${rules.lead} יום`, `Expiring ≤ ${rules.lead} days`),
    expired: L("פג תוקף", "Expired"), missing: L("חסר", "Missing"), valid: L("בתוקף", "Valid"),
  };
  const href = (o: { view?: string; q?: string }) => { const p = new URLSearchParams(); const v = o.view ?? view; if (v !== DEFAULT_VIEW) p.set("view", v); const qq = o.q ?? sp.q ?? ""; if (qq) p.set("q", qq); const s = p.toString(); return `/documents${s ? `?${s}` : ""}`; };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={L("ספקים · מסמכים", "Suppliers · documents")}
        title={L("מסמכי ספקים ותוקף", "Supplier documents & validity")}
        subtitle={L("אישור ניהול ספרים, ניכוי מס במקור, תעודת עוסק, בעלות חשבון וביטוח — מה בתוקף, מה פג ומה חוסם תשלום. לא חשבוניות ולא קבלות.", "Bookkeeping, withholding, dealer certificate, bank ownership and insurance — what's valid, what expired and what blocks payment. Not invoices or receipts.")}
        actions={edit && <ScanButton />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("בתוקף", "Valid")} value={valid.length} tone="ok" sub={L("אין חסימת תשלום", "No payment block")} href={href({ view: "valid" })} />
        <Kpi label={L(`פג בתוך ${rules.lead} יום`, `Expiring ≤ ${rules.lead} days`)} value={expiring.length} tone={expiring.length ? "warn" : undefined} sub={L(`${new Set(expiring.map((r) => r.supplierId)).size} ספקים`, `${new Set(expiring.map((r) => r.supplierId)).size} suppliers`)} href={href({ view: "expiring" })} />
        <Kpi label={L("פג תוקף · חוסם תשלום", "Expired · blocks payment")} value={expiredBlocking.length} tone={expiredBlocking.length ? "bad" : undefined} sub={L("מסמכי חובה שפגו", "Required documents expired")} href={href({ view: "expired" })} />
        <Kpi label={L("חסרים", "Missing")} value={missing.length} tone={missing.length ? "bad" : undefined} sub={L("סוגי חובה שלא הוגשו", "Required types never submitted")} href={href({ view: "missing" })} />
      </div>

      <details className="card group" data-testid="rules">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
          <span className="text-[15px] font-medium">{L("הגדרות בדיקת תוקף", "Validity check settings")}</span>
          <span className="text-[12.5px] text-ink-3">{L(`התראה ${rules.lead} יום מראש`, `Notify ${rules.lead} days ahead`)}{lastScan && <> · {L("בדיקה אחרונה", "Last check")} {ago(lastScan.createdAt, locale)}</>}</span>
          <span className="ms-auto text-[12.5px] text-accent group-open:hidden">{L("הצגה", "Show")}</span>
          <span className="ms-auto hidden text-[12.5px] text-accent group-open:inline">{L("הסתרה", "Hide")}</span>
        </summary>
        <div className="border-t border-line px-5 py-4">
        <p className="mb-4 text-[13px] text-ink-2">{L("המערכת סורקת כל יום את תוקף האישורים ומתריעה מראש — לספק ולאחראי — כדי שלא נגיע למועד תשלום עם מסמך שפג.", "Certificates are scanned daily and both the supplier and the owner are warned ahead, so no payment date arrives with an expired document.")}</p>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <RulesForm rules={rules} canEdit={edit} />
          <div className="space-y-2 text-[13px]">
            <div className="text-ink-3">{L("בדיקה אחרונה", "Last check")}</div>
            {lastScan ? (
              <>
                <div><span className="num">{dateTime(lastScan.createdAt)}</span> · {ago(lastScan.createdAt, locale)} · {lastScan.actorName}</div>
                {scan && <div className="text-ink-2">{L(`${scan.expiring ?? 0} פגים בקרוב · ${scan.expired ?? 0} פגו · ${scan.suppliersNotified ?? 0} ספקים קיבלו התראה`, `${scan.expiring ?? 0} expiring · ${scan.expired ?? 0} expired · ${scan.suppliersNotified ?? 0} suppliers notified`)}</div>}
              </>
            ) : <div className="text-ink-2">{L("טרם הורצה בדיקה", "No check has run yet")}</div>}
            <p className="hint">{L("הכללים נשמרים לכל הארגון. ההתראה לספק כוללת קישור מאובטח להעלאת אישור מעודכן.", "Rules apply organisation-wide. Supplier notices include a secure link to upload an updated certificate.")}</p>
          </div>
        </div>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <Link key={v} href={href({ view: v })} className="chip" aria-current={view === v ? "page" : undefined}>{viewLabel[v]} <span className="n num">{count(v)}</span></Link>
        ))}
        <form className="ms-auto" action="/documents">
          {view !== DEFAULT_VIEW && <input type="hidden" name="view" value={view} />}
          <input name="q" defaultValue={sp.q ?? ""} className="inp w-full sm:w-64" placeholder={L("חיפוש ספק או אישור", "Search supplier or certificate")} />
        </form>
      </div>

      <div className="card">
        {shown.length === 0 ? (
          rows.length === 0 ? <Empty title={L("עדיין אין אישורים", "No certificates yet")} body={L("אישורים נאספים בקליטת ספק או בבקשת מסמך.", "Certificates are collected at onboarding or by requesting them.")} />
            : view === "attention" || view === "expired" || view === "missing" || view === "pending" ? <Empty tone="positive" title={L("אין מה לטפל כאן", "Nothing to handle here")} body={viewLabel[view]} action={<ButtonLink href={href({ view: "all" })} size="sm">{L("כל האישורים", "All certificates")}</ButtonLink>} />
            : <Empty title={L("אין תוצאות לסינון", "No results for this filter")} body={`${viewLabel[view]}${q ? ` · “${sp.q}”` : ""}`} action={<ButtonLink href={href({ view: "all", q: "" })} size="sm">{L("ניקוי סינון", "Clear filters")}</ButtonLink>} />
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr>
                <th>{L("ספק", "Supplier")}</th><th>{L("אישור", "Certificate")}</th><th>{L("נדרש", "Required")}</th><th>{L("בתוקף עד", "Valid until")}</th>
                <th>{L("נותרו", "Days left")}</th><th>{L("סטטוס", "Status")}</th><th>{L("התראה לספק", "Last notice")}</th><th className="text-end">{edit || review ? L("פעולות", "Actions") : ""}</th>
              </tr></thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr key={r.key}>
                    <td>
                      <Link href={`/suppliers/${r.supplierId}`} className="block hover:text-accent">
                        <div className="font-medium">{r.supplierName}</div>
                        <div className="text-[12px] text-ink-3"><span className="ltr num">{r.supplierNumber}</span>{r.supplierStatus !== "active" && <> · {label(SUPPLIER_STATUS, r.supplierStatus, locale)}</>}</div>
                      </Link>
                    </td>
                    <td>
                      {r.docId ? <a href={`/api/files/${r.docId}`} target="_blank" rel="noreferrer" className="hover:text-accent">{r.name}</a> : <span>{r.name}</span>}
                      {(r.name !== pair(DOC_TYPES, r.type, locale) || r.version > 1) && (
                        <div className="text-[12px] text-ink-3">{[r.name !== pair(DOC_TYPES, r.type, locale) && pair(DOC_TYPES, r.type, locale), r.version > 1 && `${L("גרסה", "v")} ${r.version}`].filter(Boolean).join(" · ")}</div>
                      )}
                    </td>
                    <td>{r.required ? <Pill tone="info">{L("חובה", "Required")}</Pill> : <Pill>{L("רשות", "Optional")}</Pill>}</td>
                    <td className="num">{r.validUntil ? date(r.validUntil) : "—"}</td>
                    <td><span className={clsx("num", r.left !== null && r.left < 0 && "text-bad-ink", r.left !== null && r.left >= 0 && r.left <= rules.lead && "text-warn-ink")}>{r.left === null ? "—" : r.left < 0 ? L(`פג לפני ${-r.left} ימים`, `${-r.left} days ago`) : L(`${r.left} ימים`, `${r.left} days`)}</span></td>
                    <td>
                      <StatusPill map={DOC_STATUS} value={r.status} locale={locale} />
                      {r.blocking && <div className="mt-0.5 text-[11.5px] text-bad-ink">{L("חוסם תשלום", "Blocks payment")}</div>}
                    </td>
                    <td className="text-[12.5px] text-ink-3">{r.lastNotice ? ago(r.lastNotice, locale) : "—"}</td>
                    <td className="text-end">
                      {r.status === "pending" && r.docId && review && (
                        <div className="mb-1 inline-flex justify-end"><ReviewDoc id={r.supplierId} docId={r.docId} /></div>
                      )}
                      {edit && r.status !== "pending" && (
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          {["expiring", "expired", "missing"].includes(r.status) && <NotifyButton supplierId={r.supplierId} type={r.type} missing={r.status === "missing"} />}
                          <RequestButton supplierId={r.supplierId} supplierName={r.supplierName} types={typeOpts} defaultType={r.type} />
                          <UploadButton supplierId={r.supplierId} supplierName={r.supplierName} type={r.type} typeLabel={`${r.name} · ${pair(DOC_TYPES, r.type, locale)}`} name={r.docId ? r.name : pair(DOC_TYPES, r.type, "he")} required={r.required} types={certTypeOpts} />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={shown.length} size={PAGE} href={pageHref} prev={L("הקודם", "Previous")} next={L("הבא", "Next")} />
          </div>
        )}
      </div>
    </div>
  );
}

function rank(r: Row) {
  return r.status === "expired" ? 0 : r.status === "missing" ? 1 : r.status === "expiring" ? 2 : r.status === "pending" ? 3 : r.status === "rejected" ? 4 : 5;
}
