import Link from "next/link";
import { Download, PenLine } from "lucide-react";
import { db } from "@/lib/db";
import { date, monthLabel, daysBetween } from "@/lib/format";
import { PageHeader, Card, StatusPill, Empty, Pill } from "@/components/ui";
import { DOC_STATUS, CONTRACT_STATUS, DOC_TYPES } from "@/lib/status";
import { portalCtx, docState, CERT_EXCLUDE } from "../../_lib/ctx";
import { CertUploadButton } from "./DocForms";

export default async function PortalDocuments() {
  const { sup, L, locale } = await portalCtx();
  const [docs, contracts, docReqs] = await Promise.all([
    db.document.findMany({ where: { supplierId: sup.id, type: { notIn: CERT_EXCLUDE } }, orderBy: [{ version: "desc" }, { createdAt: "desc" }] }),
    db.contract.findMany({ where: { supplierId: sup.id, status: { not: "draft" } }, include: { signatures: { orderBy: { order: "asc" } } }, orderBy: { createdAt: "desc" } }),
    db.documentRequest.findMany({ where: { supplierId: sup.id, status: "pending" }, orderBy: { createdAt: "desc" } }),
  ]);
  const contractDocs = contracts.length ? await db.document.findMany({ where: { supplierId: sup.id, contractId: { in: contracts.map((c) => c.id) } }, orderBy: { createdAt: "desc" } }) : [];
  const latest = Object.values(docs.reduce<Record<string, (typeof docs)[number]>>((m, d) => { if (!m[d.type]) m[d.type] = d; return m; }, {}));
  const needed = (sup.entityType === "foreign" ? ["w8"] : ["books", "withholding"]).filter((t) => !latest.some((d) => d.type === t));
  const types = Object.entries(DOC_TYPES).filter(([k]) => !CERT_EXCLUDE.includes(k) && k !== "bank_ownership").map(([k, v]) => ({ key: k, label: locale === "en" ? v[1] : v[0] }));
  const tName = (t: string, fallback: string) => DOC_TYPES[t]?.[locale === "en" ? 1 : 0] ?? fallback;

  return (
    <div className="space-y-5">
      <PageHeader kicker={L("פורטל ספקים", "Supplier portal")} title={L("מסמכים וחוזים", "Documents & contracts")} subtitle={L("אישורים בתוקף, חידוש אישורים וחתימה על חוזים.", "Valid certificates, renewals and contract signing.")}
        actions={<CertUploadButton types={types} />} />

      {docReqs.length > 0 && (
        <Card title={L("החברה ביקשה ממך", "Requested by the company")} pad={false}>
          <ul className="divide-y divide-[var(--line)]">
            {docReqs.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                <span className="dot dot-hollow text-accent" />
                <div className="min-w-0 flex-1"><div className="text-[13.5px]">{tName(d.type, d.type)}{d.period ? ` · ${monthLabel(d.period, locale)}` : ""}</div>{d.note && <div className="text-[12px] text-ink-3">{d.note}</div>}</div>
                {!CERT_EXCLUDE.includes(d.type)
                  ? <CertUploadButton types={types} fixedType={d.type} label={L("העלאה", "Upload")} primary />
                  : <Link href={d.paymentId ? `/portal/payments#p-${d.paymentId}` : d.type === "tax_invoice" ? `/upload/${d.token}` : "/portal/payments"} className="btn btn-sm btn-primary">{L("העלאה", "Upload")}</Link>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={L("אישורים ומסמכים", "Certificates & documents")} subtitle={L("אישור שפג תוקף חוסם תשלומים — כדאי לחדש מראש", "An expired certificate blocks payments — renew in advance")} pad={false}>
        {latest.length === 0 && needed.length === 0 ? <Empty title={L("אין מסמכים", "No documents")} /> : (
          <ul className="divide-y divide-[var(--line)]">
            {needed.map((t) => (
              <li key={t} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1"><div className="text-[13.5px] font-medium">{tName(t, t)}</div><div className="text-[12px] text-ink-3">{L("לא הועלה", "Not uploaded")}</div></div>
                <StatusPill map={DOC_STATUS} value="missing" locale={locale} />
                <CertUploadButton types={types} fixedType={t} label={L("העלאה", "Upload")} />
              </li>
            ))}
            {latest.map((d) => {
              const st = docState(d);
              const days = d.validUntil ? daysBetween(new Date(), d.validUntil) : null;
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="truncate text-[13.5px] font-medium">{tName(d.type, d.name)}</div>
                    <div className="text-[12px] text-ink-3">
                      {d.validUntil ? <>{L("בתוקף עד", "Valid until")} <span className="num">{date(d.validUntil)}</span>{days !== null && days >= 0 && days <= 30 ? <> · {L(`עוד ${days} ימים`, `${days} days left`)}</> : null}</> : L("ללא תאריך תפוגה", "No expiry date")}
                      {d.version > 1 && <> · {L("גרסה", "version")} <span className="num">{d.version}</span></>}
                    </div>
                  </div>
                  <StatusPill map={DOC_STATUS} value={st} locale={locale} />
                  <a href={`/api/files/${d.id}?download`} className="btn btn-sm btn-ghost" aria-label={L("הורדה", "Download")}><Download size={14} strokeWidth={1.6} /></a>
                  {d.type !== "bank_ownership" && <CertUploadButton types={types} fixedType={d.type} replaceId={d.id} label={st === "expired" || st === "expiring" ? L("חידוש", "Renew") : L("גרסה חדשה", "New version")} primary={st === "expired" || st === "expiring"} />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title={L("חוזים", "Contracts")} pad={false}>
        {contracts.length === 0 ? <Empty title={L("אין חוזים", "No contracts")} /> : (
          <ul className="divide-y divide-[var(--line)]">
            {contracts.map((c) => {
              const mine = c.signatures.find((s) => s.signerRole === "supplier" && s.status === "pending");
              const file = contractDocs.find((d) => d.contractId === c.id && d.type === "contract") ?? contractDocs.find((d) => d.contractId === c.id);
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="truncate text-[13.5px] font-medium">{c.title}</div>
                    <div className="text-[12px] text-ink-3"><span className="ltr">{c.number}</span>{c.validTo ? <> · {L("בתוקף עד", "Valid until")} <span className="num">{date(c.validTo)}</span></> : null}{c.value ? <> · {c.value}</> : null}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {c.signatures.map((s) => <Pill key={s.id} tone={s.status === "signed" ? "ok" : s.status === "declined" ? "bad" : "neutral"} shape={s.status === "signed" ? "solid" : s.status === "declined" ? "cross" : "hollow"}>{s.signerRole === "supplier" ? L("ספק", "Supplier") : s.signerRole === "company" ? L("חברה", "Company") : L("צד ג׳", "Third party")} · {s.name}{s.signedAt ? <span className="num"> · {date(s.signedAt)}</span> : null}</Pill>)}
                    </div>
                  </div>
                  <StatusPill map={CONTRACT_STATUS} value={c.status} locale={locale} />
                  {mine && c.status === "pending_supplier" && <Link href={`/sign/${mine.token}`} className="btn btn-sm btn-primary"><PenLine size={14} strokeWidth={1.6} />{L("לחתימה", "Sign")}</Link>}
                  {file && <a href={`/api/files/${file.id}?download`} className="btn btn-sm btn-ghost"><Download size={14} strokeWidth={1.6} />PDF</a>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
