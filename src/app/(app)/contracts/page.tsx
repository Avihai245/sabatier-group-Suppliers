import Link from "next/link";
import { Pager, pageOf } from "@/components/Pager";
import { requireUser, canView, canEdit, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { date, daysBetween, ago } from "@/lib/format";
import { CONTRACT_STATUS } from "@/lib/status";
import { PageHeader, Card, Kpi, StatusPill, Empty, Tabs, ButtonLink, Pill, Denied, clsx } from "@/components/ui";
import { refreshContractStatuses, templateFields, templateSigners, prefillFields, userCanSign, SIGNER_ROLES, type SignerRole } from "@/lib/contracts";
import { signerDisplay, fieldDisplay, isOneOff } from "./shared";
import { NewContractButton } from "./NewContract";
import { Board } from "./Board";
import { Tracking, TRACK_FILTERS } from "./Tracking";

const STATUS_FILTERS = ["all", "pending", "active", "renew", "expired", "declined"] as const;

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ tab?: string; status?: string; q?: string; d?: string; new?: string; tpl?: string; page?: string; step?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "contracts")) return <Denied screen={L("חוזים", "Contracts")} locale={locale} />;
  const sp = await searchParams;
  const tab = ["templates", "board", "tracking"].includes(sp.tab ?? "") ? sp.tab! : "list";
  const track = (TRACK_FILTERS as readonly string[]).includes(sp.d ?? "") ? sp.d! : "all";
  const status = (STATUS_FILTERS as readonly string[]).includes(sp.status ?? "") ? sp.status! : "all";
  const q = (sp.q ?? "").trim();
  const O = ctx.org.id;
  const edit = canEdit(ctx, "contracts");
  await refreshContractStatuses(O);

  const sigSelect = { id: true, name: true, email: true, signerRole: true, order: true, status: true, userId: true, sentAt: true, viewedAt: true, signedAt: true, remindedAt: true, reminders: true, emailStatus: true, emailError: true, declineReason: true } as const;
  const [contracts, allTemplates, suppliers, mails, without, signerUsers] = await Promise.all([
    db.contract.findMany({ where: { organizationId: O }, select: { id: true, number: true, title: true, status: true, sentAt: true, createdAt: true, validFrom: true, validTo: true, value: true, templateId: true, supplierId: true, supplier: { select: { id: true, name: true, number: true } }, signatures: { select: sigSelect } }, orderBy: [{ createdAt: "desc" }] }),
    db.contractTemplate.findMany({ where: { organizationId: O }, orderBy: { code: "asc" } }),
    edit ? db.supplier.findMany({ where: { organizationId: O, status: { in: ["active", "signature", "review", "hold", "missing", "onboarding"] } }, select: { id: true, name: true, number: true, status: true, email: true, contactName: true, ownerId: true, contacts: { select: { name: true, email: true, isPrimary: true } } }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    tab === "tracking" ? db.emailOutbox.findMany({ where: { organizationId: O, kind: "contract" }, select: { id: true, to: true, subject: true, status: true, error: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 100 }) : Promise.resolve([]),
    tab === "tracking" ? db.supplier.findMany({ where: { organizationId: O, status: { in: ["active", "signature", "review", "hold", "missing", "onboarding"] }, contracts: { none: {} } }, select: { id: true, name: true, number: true, email: true, status: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    edit ? db.user.findMany({ where: { organizationId: O, status: "active", role: { in: ["vendor", "admin", "legal"] } }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
  ]);
  // one-off templates (a PDF uploaded for a single contract) stay out of the lists; one can still be opened for sending
  const templates = allTemplates.filter((t) => !isOneOff(t));
  const tplFor = edit && sp.tpl ? allTemplates.find((t) => t.id === sp.tpl) : undefined;
  const sendTemplates = tplFor && isOneOff(tplFor) ? [...templates, tplFor] : templates;
  const roleLabel = (r: string) => (locale === "en" ? SIGNER_ROLES[r as SignerRole]?.[1] : SIGNER_ROLES[r as SignerRole]?.[0]) ?? r;
  const newFor = edit && sp.new && suppliers.some((s) => s.id === sp.new) ? sp.new : undefined;
  const tplName = (id: string | null) => { const t = allTemplates.find((x) => x.id === id); return t ? (isOneOff(t) ? L("PDF שהועלה", "Uploaded PDF") : locale === "en" ? t.nameEn || t.name : t.name) : "—"; };
  const now = new Date();
  const in30 = new Date(Date.now() + 30 * 86400000);
  const pending = contracts.filter((c) => c.status.startsWith("pending"));
  const oldestPending = pending.reduce<Date | null>((m, c) => (c.sentAt && (!m || c.sentAt < m) ? c.sentAt : m), null);
  const expiring = contracts.filter((c) => ["active", "renew"].includes(c.status) && c.validTo && c.validTo >= now && c.validTo <= in30);
  const expired = contracts.filter((c) => c.status === "expired");
  const active = contracts.filter((c) => ["active", "renew"].includes(c.status));

  const rows = contracts.filter((c) => {
    if (status === "pending" && !c.status.startsWith("pending")) return false;
    if (status !== "all" && status !== "pending" && c.status !== status) return false;
    if (q && !`${c.number} ${c.title} ${c.supplier.name} ${c.supplier.number}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });
  const PAGE = 50;
  const page = Math.min(pageOf(sp.page), Math.max(1, Math.ceil(rows.length / PAGE)));
  const pageRows = rows.slice((page - 1) * PAGE, page * PAGE);
  const usedBy = (id: string) => new Set(contracts.filter((c) => c.templateId === id).map((c) => c.supplierId)).size;
  const signerLine = (t: (typeof templates)[number]) => templateSigners(t).map((s) => signerDisplay(s.role, s.label, locale)).join(" → ") || "—";
  const tplOpts = sendTemplates.map((t) => ({
    id: t.id, label: isOneOff(t) ? `${L("PDF שהועלה", "Uploaded PDF")} · ${t.name}` : locale === "en" ? t.nameEn || t.name : t.name, title: t.name, months: t.validityMonths, signers: signerLine(t), oneOff: isOneOff(t),
    roles: (templateSigners(t).length ? templateSigners(t).map((s) => s.role) : ["supplier", "company"]) as SignerRole[],
    prefill: prefillFields(t).map((f) => ({ id: f.id, type: f.type, label: fieldDisplay(f, locale), required: f.required !== false })),
  }));
  // who each contract would go to, resolved the way the contracts service resolves signers (so "will be sent to" is true)
  const canSign = new Map<string, boolean>();
  for (const u of signerUsers) canSign.set(u.id, await userCanSign(u));
  const eligible = (roles: string[]) => roles.flatMap((r) => signerUsers.filter((u) => u.role === r && canSign.get(u.id)));
  const companyPool = eligible(["vendor", "admin"]);
  const pickCompany = (ownerId: string | null) => [ctx.user.id, ownerId].map((id) => companyPool.find((u) => u.id === id)).find(Boolean) ?? companyPool[0];
  const legalUser = eligible(["legal", "admin"])[0];
  const person = (u: { name: string; email: string } | undefined) => (u ? { name: u.name, email: u.email } : null);
  const supOpts = suppliers.map((s) => {
    const primary = s.contacts.find((c) => c.isPrimary && c.email) ?? s.contacts.find((c) => c.email);
    const email = s.email || primary?.email || null;
    return { id: s.id, label: s.name, sub: s.number, to: { name: s.contactName || primary?.name || s.name, email }, company: person(pickCompany(s.ownerId)) };
  });
  const legal = person(legalUser);

  const statusLabel = (k: string) => k === "all" ? L("הכל", "All") : k === "pending" ? L("ממתינים לחתימה", "Awaiting signature") : (locale === "en" ? CONTRACT_STATUS[k].en : CONTRACT_STATUS[k].he);
  const qs = (o: Record<string, string>) => { const p = new URLSearchParams({ tab, ...(status !== "all" ? { status } : {}), ...(q ? { q } : {}), ...o }); for (const [k, v] of [...p]) if (!v || v === "all") p.delete(k); return `/contracts?${p}`; };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={L("הסכמי ספקים", "Supplier agreements")}
        title={L("חוזים וחתימות", "Contracts & signatures")}
        subtitle={L("כל הסכם נשמר עם תיעוד מלא ביומן הביקורת: מי חתם, מתי ומאיפה — והמסמך החתום ננעל מפני שינוי", "Every agreement keeps a full audit trail: who signed, when and from where — and the signed document is locked against changes")}
        actions={edit && (
          <>
            <ButtonLink href="/contracts/templates/new">{L("תבנית חדשה", "New template")}</ButtonLink>
            <NewContractButton key={`${newFor ?? ""}:${tplFor?.id ?? ""}`} suppliers={supOpts} templates={tplOpts} legal={legal} defaultSupplier={newFor} defaultTemplate={tplFor?.id}
              uploadStep={!!tplFor && (sp.step === "3" || isOneOff(tplFor))} />
          </>
        )}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("חוזים בתוקף", "Active contracts")} value={active.length} tone="ok" sub={L(`מתוך ${contracts.length} חוזים`, `of ${contracts.length} contracts`)} href="/contracts?status=active" />
        <Kpi label={L("ממתינים לחתימה", "Awaiting signature")} value={pending.length} tone={pending.length ? "warn" : undefined} sub={oldestPending ? `${L("הוותיק", "Oldest")} · ${ago(oldestPending, locale)}` : L("אין חוזים ממתינים", "Nothing pending")} href="/contracts?status=pending" />
        <Kpi label={L("פגים בתוך 30 יום", "Expiring ≤ 30 days")} value={expiring.length} sub={expiring[0] ? `${expiring.sort((a, b) => +a.validTo! - +b.validTo!)[0].supplier.name} · ${date(expiring[0].validTo)}` : L("אין חוזים לחידוש", "No renewals due")} href="/contracts?status=renew" />
        <Kpi label={L("פגי תוקף", "Expired")} value={expired.length} tone={expired.length ? "bad" : undefined} sub={L("חוסם דרישות חדשות", "Blocks new requests")} href="/contracts?status=expired" />
      </div>

      <Tabs base="/contracts" current={tab} tabs={[{ key: "list", label: L("חוזים", "Contracts"), count: contracts.length }, { key: "board", label: L("לוח מעקב חתימות", "Signature board"), count: pending.length }, { key: "tracking", label: L("נמענים ומיילים", "Recipients & emails") }, { key: "templates", label: L("תבניות ושדות חתימה", "Templates & signature fields"), count: templates.length }]} />

      {tab === "list" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {STATUS_FILTERS.map((k) => (
              <Link key={k} href={qs({ status: k })} className="chip" aria-current={status === k ? "page" : undefined}>
                {statusLabel(k)}
                <span className="n num">{k === "all" ? contracts.length : k === "pending" ? pending.length : contracts.filter((c) => c.status === k).length}</span>
              </Link>
            ))}
            <form className="ms-auto" action="/contracts">
              <input type="hidden" name="tab" value="list" />
              {status !== "all" && <input type="hidden" name="status" value={status} />}
              <input name="q" defaultValue={q} className="inp w-64" placeholder={L("חיפוש לפי ספק, מספר או כותרת", "Search supplier, number or title")} />
            </form>
          </div>
          <div className="card">
            {rows.length === 0 ? (
              contracts.length === 0 ? (
                <Empty title={L("עדיין אין חוזים", "No contracts yet")} body={L("העלו PDF או בחרו תבנית ושלחו לחתימה דיגיטלית.", "Upload a PDF or pick a template and send it for digital signature.")} action={edit ? <NewContractButton suppliers={supOpts} templates={tplOpts} legal={legal} /> : undefined} />
              ) : (
                <Empty title={L("אין חוזים שתואמים לסינון", "No contracts match the filter")} body={`${statusLabel(status)}${q ? ` · “${q}”` : ""}`} action={<ButtonLink href="/contracts" size="sm">{L("ניקוי סינון", "Clear filters")}</ButtonLink>} />
              )
            ) : (
              <div className="scroll-x">
                <table className="tbl">
                  <thead><tr>
                    <th>{L("ספק ומסמך", "Supplier & document")}</th><th>{L("מספר חוזה", "Contract no.")}</th><th>{L("סטטוס", "Status")}</th>
                    <th>{L("חתימות", "Signatures")}</th><th>{L("תוקף", "Validity")}</th><th className="text-end">{L("שווי", "Value")}</th>
                  </tr></thead>
                  <tbody>
                    {pageRows.map((c) => {
                      const sigs = [...c.signatures].sort((a, b) => a.order - b.order);
                      const done = sigs.filter((s) => s.status === "signed").length;
                      const left = c.validTo ? daysBetween(now, c.validTo) : null;
                      return (
                        <tr key={c.id}>
                          <td>
                            <Link href={`/contracts/${c.id}`} className="block hover:text-accent">
                              <div className="font-medium">{c.supplier.name}</div>
                              <div className="text-[12px] text-ink-3">{c.title} · {tplName(c.templateId)}</div>
                            </Link>
                          </td>
                          <td><Link href={`/contracts/${c.id}`} className="ltr num text-[13px] text-ink-2 hover:text-accent">{c.number}</Link></td>
                          <td><StatusPill map={CONTRACT_STATUS} value={c.status} locale={locale} /></td>
                          <td>
                            <span className="inline-flex items-center gap-1.5" title={`${done}/${sigs.length}`}>
                              {sigs.map((s, i) => <i key={i} className={clsx("dot", s.status === "signed" ? "dot-solid text-ok" : s.status === "declined" ? "dot-cross text-bad" : "dot-hollow text-ink-3")} />)}
                              <span className="num ms-1 text-[12px] text-ink-3">{done}/{sigs.length}</span>
                            </span>
                          </td>
                          <td>
                            <span className="num text-[13px]">{date(c.validFrom)} — {date(c.validTo)}</span>
                            {left !== null && left >= 0 && left <= 30 && <div className="text-[12px] text-warn-ink">{L(`נותרו ${left} ימים`, `${left} days left`)}</div>}
                          </td>
                          <td className="text-end text-[13px]">{c.value || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <Pager page={page} total={rows.length} size={PAGE} href={(n) => qs({ page: String(n) })} prev={L("הקודם", "Previous")} next={L("הבא", "Next")} />
              </div>
            )}
          </div>
        </>
      ) : tab === "board" ? (
        <Board contracts={contracts} L={L} locale={locale} edit={edit} userId={ctx.user.id} canSign={can(ctx, "sign")} />
      ) : tab === "tracking" ? (
        <Tracking contracts={contracts} mails={mails} without={without} filter={track} q={q} page={pageOf(sp.page)} L={L} locale={locale} edit={edit} roleLabel={roleLabel} />
      ) : (
        templates.length === 0 ? (
          <Card><Empty title={L("אין תבניות חוזה", "No contract templates")} body={L("העלו PDF או כתבו נוסח — ואז גררו עליו שדות חתימה.", "Upload a PDF or write the text — then drag signature fields onto it.")} action={edit ? <ButtonLink href="/contracts/templates/new" variant="primary">{L("תבנית חדשה", "New template")}</ButtonLink> : undefined} /></Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {templates.map((t) => {
              const fs = templateFields(t);
              return (
                <div key={t.id} className="card card-pad flex flex-col gap-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium">{locale === "en" ? t.nameEn || t.name : t.name}</div>
                      <div className="mt-0.5 text-[12.5px] text-ink-3">{t.note || "—"}</div>
                    </div>
                    <span className="ltr num text-[12px] text-ink-3">{t.code}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone="info">{L("שדות חתימה", "Signature fields")} <span className="num">{fs.length}</span></Pill>
                    <Pill>{t.basePdfPath ? L("PDF מועלה", "Uploaded PDF") : L("נוסח טקסט", "Text body")}</Pill>
                    <Pill>{L(`${t.validityMonths} חודשים`, `${t.validityMonths} months`)}</Pill>
                  </div>
                  <div className="text-[13px] text-ink-2"><span className="text-ink-3">{L("סדר חותמים", "Signing order")}:</span> {signerLine(t)}</div>
                  <div className="text-[13px] text-ink-2"><span className="text-ink-3">{L("בשימוש", "Used by")}:</span> <span className="num">{usedBy(t.id)}</span> {L("ספקים", "suppliers")}</div>
                  <div className="mt-auto pt-1">
                    <div className="flex flex-wrap gap-2">
                      <ButtonLink href={`/contracts/templates/${t.id}`} size="sm" variant={edit ? "secondary" : "ghost"}>{edit ? L("עריכת שדות חתימה", "Edit signature fields") : L("צפייה בשדות", "View fields")}</ButtonLink>
                      {edit && <ButtonLink href={`/contracts?tpl=${t.id}`} size="sm" variant="ghost">{L("שליחת חוזה", "Send a contract")}</ButtonLink>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
