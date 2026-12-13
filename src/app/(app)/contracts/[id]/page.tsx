import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { date, dateTime, ago } from "@/lib/format";
import { CONTRACT_STATUS } from "@/lib/status";
import { auditLabel } from "@/lib/auditLabels";
import { PageHeader, Card, StatusPill, KV, Notice, Denied, ButtonLink, Pill, clsx } from "@/components/ui";
import { contractDocs, currentSigner, ensureContractPdf, SIGNER_ROLES, type SignerRole } from "@/lib/contracts";
import { PdfPages } from "@/components/signature/pdf-client";
import { isOneOff } from "../shared";
import { RemindButton, ResendButton, RenewButton, CancelButton } from "./ContractActions";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "contracts")) return <Denied screen={L("חוזים", "Contracts")} locale={locale} />;
  const { id } = await params;
  let c = await db.contract.findFirst({ where: { id, organizationId: ctx.org.id }, include: { supplier: true, signatures: { orderBy: { order: "asc" } } } });
  if (!c) notFound();
  if (!c.sourcePdfPath && !c.finalPdfPath) {
    await ensureContractPdf(c.id); // seeded / legacy contracts get their PDF on first view
    c = (await db.contract.findFirst({ where: { id, organizationId: ctx.org.id }, include: { supplier: true, signatures: { orderBy: { order: "asc" } } } }))!;
  }
  const [tpl, docs, events, creator] = await Promise.all([
    c.templateId ? db.contractTemplate.findFirst({ where: { id: c.templateId, organizationId: ctx.org.id } }) : null,
    contractDocs(c.id),
    db.auditEvent.findMany({ where: { organizationId: ctx.org.id, entityType: "Contract", entityId: c.id }, orderBy: { createdAt: "asc" } }),
    c.createdById ? db.user.findUnique({ where: { id: c.createdById }, select: { name: true } }) : null,
  ]);
  const edit = canEdit(ctx, "contracts");
  const pendingState = ["pending_supplier", "pending_company"].includes(c.status);
  const cur = pendingState ? currentSigner(c.signatures) : null;
  const isAdmin = ctx.realRole === "admin" && ctx.role === "admin";
  const signable = !!cur && cur.signerRole !== "supplier" && can(ctx, "sign") && (cur.userId === ctx.user.id || isAdmin);
  const doc = docs.final ?? docs.source;
  const signed = c.signatures.filter((s) => s.status === "signed").length;
  const roleLabel = (r: string) => (locale === "en" ? SIGNER_ROLES[r as SignerRole]?.[1] : SIGNER_ROLES[r as SignerRole]?.[0]) ?? r;
  const defaultRenewFrom = c.validTo && c.validTo > new Date() ? c.validTo : new Date();
  const renewTo = new Date(defaultRenewFrom); renewTo.setMonth(renewTo.getMonth() + (tpl?.validityMonths ?? 12));

  let blockedReason: string | null = null;
  if (cur && !signable && cur.signerRole !== "supplier" && can(ctx, "sign")) blockedReason = L(`החתימה הנוכחית מוקצית ל־${cur.name}`, `The current signature is assigned to ${cur.name}`);
  if (cur && cur.signerRole === "supplier") blockedReason = L("ממתין לחתימת הספק — החברה חותמת אחריו", "Waiting for the supplier — the company signs after");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/contracts", label: L("חוזים", "Contracts") }}
        kicker={<span className="ltr">{c.number}</span>}
        title={c.title}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2"><StatusPill map={CONTRACT_STATUS} value={c.status} locale={locale} /><Link href={`/suppliers/${c.supplier.id}`} className="hover:text-accent">{c.supplier.name}</Link>{tpl && !isOneOff(tpl) && <span className="text-ink-3">· {locale === "en" ? tpl.nameEn || tpl.name : tpl.name}</span>}</span>}
        actions={
          <>
            {signable && <ButtonLink href={`/contracts/${c.id}/sign`} variant="primary">{cur!.signerRole === "third" ? L("חתימה כיועץ משפטי", "Sign as legal counsel") : L("מילוי וחתימה בשם החברה", "Fill in & sign as company")}</ButtonLink>}
            {edit && pendingState && <RemindButton contractId={c.id} label={cur?.signerRole === "supplier" ? L("שליחת תזכורת לספק", "Remind supplier") : L("שליחת תזכורת לחותם", "Remind signer")} />}
            {edit && (pendingState || c.status === "declined") && <ResendButton contractId={c.id}
              label={pendingState ? L("ביטול ושליחת גרסה חדשה", "Cancel & send a new version") : L("שליחת גרסה חדשה", "Send a new version")}
              confirm={pendingState
                ? L("הגרסה שנשלחה תבוטל: הקישור שקיבלו החותמים יפסיק לעבוד, וכל החותמים יקבלו קישור חדש לפי סדר החתימה. להמשיך?", "The version that was sent is cancelled: the link the signers received stops working, and every signer gets a new link in signing order. Continue?")
                : L("תישלח גרסה חדשה לחתימה מההתחלה, עם קישורים חדשים לכל החותמים. הקישורים הקודמים לא יעבדו. להמשיך?", "A new version is sent for signature from the start, with new links for every signer. Previous links won't work. Continue?")} />}
            {edit && ["active", "renew", "expired"].includes(c.status) && tpl && <RenewButton contractId={c.id} title={c.title} value={c.value ?? ""} from={iso(defaultRenewFrom)} to={iso(renewTo)} />}
            {edit && pendingState && <CancelButton contractId={c.id} />}
          </>
        }
      />
      {blockedReason && pendingState && <Notice tone="info">{blockedReason}</Notice>}
      {c.status === "declined" && (
        <Notice tone="bad" title={L("החוזה נדחה לחתימה", "The contract was declined")}>
          {c.signatures.filter((s) => s.status === "declined").map((s) => <div key={s.id}>{s.name}: {s.declineReason}</div>)}
        </Notice>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card
          title={docs.final ? L("המסמך החתום", "Signed document") : pendingState ? L("המסמך לחתימה", "Document for signature") : L("מסמך החוזה", "Contract document")}
          subtitle={doc ? <span>{doc.name}{docs.final ? <> · {L("המסמך החתום נעול — כל שינוי בו יתגלה", "The signed document is sealed — any change to it is detectable")}</> : null}</span> : undefined}
          actions={doc && (
            <>
              <ButtonLink href={`/api/files/${doc.id}`} target="_blank" size="sm" variant="ghost">{L("צפייה במסמך המלא", "Open full document")}</ButtonLink>
              <ButtonLink href={`/api/files/${doc.id}?download=1`} size="sm">{L("הורדת PDF", "Download PDF")}</ButtonLink>
            </>
          )}
          pad={false}
        >
          {doc ? (
            <div className="max-h-[82vh] overflow-y-auto bg-fill/50 p-4"><PdfPages url={docs.final ? `/api/files/${doc.id}` : `/api/contracts/${c.id}/pdf?v=${signed}`} maxWidth={820} /></div>
          ) : <div className="p-6 text-ink-3">{L("אין מסמך", "No document")}</div>}
        </Card>

        <div className="space-y-5">
          <Card title={L("פרטי החוזה", "Contract details")}>
            <KV rows={[
              [L("ספק", "Supplier"), <Link key="s" href={`/suppliers/${c.supplier.id}`} className="hover:text-accent">{c.supplier.name} <span className="ltr num text-ink-3">{c.supplier.number}</span></Link>],
              [tpl && isOneOff(tpl) ? L("מסמך", "Document") : L("תבנית", "Template"), tpl ? <Link key="t" href={`/contracts/templates/${tpl.id}`} className="hover:text-accent">{isOneOff(tpl) ? L("PDF שהועלה לחוזה זה", "PDF uploaded for this contract") : locale === "en" ? tpl.nameEn || tpl.name : tpl.name}</Link> : "—"],
              [L("תוקף", "Validity"), <span key="v" className="num">{date(c.validFrom)} — {date(c.validTo)}</span>],
              [L("שווי", "Value"), c.value || "—"],
              [L("נשלח", "Sent"), c.sentAt ? `${dateTime(c.sentAt)} · ${ago(c.sentAt, locale)}` : "—"],
              [L("נוצר על ידי", "Created by"), creator?.name ?? "—"],
            ]} />
            {c.sha256 && (
              <details className="mt-3 rounded-lg border border-line px-3 py-2" data-testid="tech-details">
                <summary className="cursor-pointer select-none text-[12.5px] text-ink-2">{L("פרטים טכניים", "Technical details")}</summary>
                <div className="mt-2 text-[12.5px]">
                  <div className="text-ink-3">{L("קוד אימות המסמך החתום (SHA-256)", "Signed document verification code (SHA-256)")}</div>
                  <div className="ltr num mt-0.5 break-all text-[12px]" data-testid="sha256">{c.sha256}</div>
                  <div className="hint mt-1">{L("טביעת אצבע דיגיטלית של הקובץ החתום: כל שינוי במסמך משנה אותה. הקוד נשלח גם לחותמים במייל שמודיע על השלמת החתימה.", "A digital fingerprint of the signed file: any change to the document changes it. It is also in the e-mail that tells the signers the contract is complete.")}</div>
                </div>
              </details>
            )}
          </Card>

          <Card title={`${L("חותמים", "Signers")} · ${signed}/${c.signatures.length}`} pad={false}>
            <ol className="divide-y divide-[var(--line)]">
              {c.signatures.map((s) => {
                const isCur = cur?.id === s.id;
                const state = s.status === "signed" ? L(`חתם/ה ${dateTime(s.signedAt)}`, `Signed ${dateTime(s.signedAt)}`)
                  : s.status === "declined" ? L("סירב/ה לחתום", "Declined")
                  : c.status === "declined" ? L("בוטל", "Cancelled")
                  : isCur ? L(`ממתין לחתימה · נשלח ${c.sentAt ? ago(c.sentAt, locale) : ""}`, `Awaiting signature · sent ${c.sentAt ? ago(c.sentAt, locale) : ""}`)
                  : L("ממתין לתורו", "Waiting for their turn");
                return (
                  <li key={s.id} className="flex items-start gap-3 px-5 py-3">
                    <span className={clsx("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px]", s.status === "signed" ? "bg-ok-bg text-ok-ink" : s.status === "declined" ? "bg-bad-bg text-bad-ink" : isCur ? "bg-warn-bg text-warn-ink" : "bg-fill text-ink-3")}>{s.status === "signed" ? "✓" : s.status === "declined" ? "✕" : s.order}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{s.name}</span><Pill>{roleLabel(s.signerRole)}</Pill>{isCur && <Pill tone="warn" shape="hollow">{L("תורו לחתום", "Current")}</Pill>}</div>
                      <div className="text-[12.5px] text-ink-3"><span className="ltr">{s.email || "—"}</span> · {state}</div>
                      {s.status !== "signed" && (s.sentAt || s.viewedAt || s.reminders > 0 || s.emailStatus === "failed") && (
                        <div className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-ink-3" data-testid="sig-tracking">
                          {s.emailStatus === "failed" ? <span className="text-bad-ink">{L("שליחת המייל נכשלה", "Email failed")}</span> : s.sentAt && <span>{L("נשלח", "Sent")} <span className="num">{dateTime(s.sentAt)}</span></span>}
                          <span>· {s.viewedAt ? <>{L("נפתח", "Opened")} <span className="num">{dateTime(s.viewedAt)}</span></> : L("טרם נפתח", "Not opened yet")}</span>
                          {s.reminders > 0 && <span>· {L(`${s.reminders} תזכורות`, `${s.reminders} reminders`)}</span>}
                        </div>
                      )}
                      {s.status === "signed" && (
                        <div className="mt-1 text-[12px] text-ink-3">
                          {L("כתובת רשת", "Network address")} <span className="ltr num">{s.ip || "—"}</span> · {s.otpVerified ? L("אימות קוד באימייל", "Email code verified") : s.userId ? L("משתמש מחובר", "Signed-in user") : "—"}
                          {s.docHash && <> · {L("המסמך שנחתם תועד", "Signed version recorded")}</>}
                        </div>
                      )}
                      {s.status === "declined" && s.declineReason && <div className="mt-1 text-[12px] text-bad-ink">{s.declineReason}</div>}
                      {s.status === "signed" && s.imageData && <img src={s.imageData} alt="" className="mt-2 h-10 rounded bg-white px-2" />}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          <Card title={L("יומן הביקורת", "Audit trail")} subtitle={L("קריאה בלבד · כל פעולה על החוזה", "Read-only · every action on this contract")} pad={false}>
            {events.length === 0 ? <div className="px-5 py-4 text-[13px] text-ink-3">{L("אין אירועים", "No events")}</div> : (
              <ul className="divide-y divide-[var(--line)]">
                {events.map((e) => {
                  const after = (() => { try { return e.after ? JSON.parse(e.after) : null; } catch { return null; } })() as Record<string, unknown> | null;
                  const extra = after ? [after.signer && `${after.signer}`, after.ip && `${L("כתובת רשת", "IP")} ${after.ip}`, after.otp === true && L("אימות באימייל", "email OTP"), after.to && `→ ${after.to}`, after.reason && `“${after.reason}”`, after.sha256 && L("המסמך החתום ננעל", "signed document sealed"), after.renewal && `→ ${after.renewal}`].filter(Boolean).join(" · ") : "";
                  return (
                    <li key={e.id} className="px-5 py-2.5 text-[13px]">
                      <div><span className="font-medium">{e.actorName}</span> {auditLabel(e.action, locale)}</div>
                      <div className="text-[12px] text-ink-3"><span className="num">{dateTime(e.createdAt)}</span>{e.ip && <> · {L("כתובת רשת", "IP")} <span className="ltr num">{e.ip}</span></>}{extra && <> · <span className="break-all">{extra}</span></>}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
