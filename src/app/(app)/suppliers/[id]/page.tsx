import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, can, sees, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { appUrl } from "@/lib/mail";
import { money, date, dateTime, ago, monthLabel, ym, termsLabel, num, pct } from "@/lib/format";
import { PageHeader, Card, Pill, StatusPill, ButtonLink, Kpi, Empty, Avatar, Tabs, Notice, KV, Bar, Denied } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import {
  SUPPLIER_STATUS, SUPPLIER_TRANSITIONS, REQUEST_STATUS, CONTRACT_STATUS, DOC_STATUS, BANK_STATUS, DOC_TYPES, ENTITY_TYPES, CATEGORIES, DEPARTMENTS,
  catLabel, deptLabel, label, pair,
} from "@/lib/status";
import { auditLabel } from "@/lib/auditLabels";
import { supplierHealth, HEALTH_META, findDuplicates, docState, validityText, mask, requiredDocTypes, isCertType, docName, isAgreementNote, statusNoteText } from "../_lib/server";
import { requiredTypesByEntity } from "@/lib/docscan";
import { parseSteps, answerText, fieldLabel, stepTitle, SPECIAL_STEPS, israeliIdValid } from "../_lib/form";
import type { OnbSignature } from "../_lib/contract";
import { resendInvitationAction } from "../actions";
import { toggleRequiredAction, toggleBudgetAction, budgetModeAction, recurringOpAction, deleteContactAction, portalAccessAction, remindDocRequestAction } from "./actions";
import { CopyButton, StatusMenu, ReviewGate, ReviewButtons, EditSupplier, ContactModal, BankChange, UploadDoc, ReviewDoc, RequestDoc, OpenBudget, RecurringModal, NoteForm } from "./ProfileClient";

const TABS = ["overview", "payments", "receipts", "budgets", "contracts", "documents", "recurring", "activity"] as const;
const RECEIPT: Record<string, { he: string; en: string; tone: "ok" | "warn" | "bad" | "info" | "neutral"; shape: "solid" | "hollow" | "cross" | "half" }> = {
  missing: { he: "חסר מסמך", en: "Missing", tone: "warn", shape: "hollow" },
  received: { he: "התקבל", en: "Received", tone: "ok", shape: "solid" },
  not_required: { he: "לא נדרש", en: "Not required", tone: "neutral", shape: "hollow" },
};

export default async function SupplierProfile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "suppliers")) return <Denied screen={L("ספקים", "Suppliers")} locale={locale} />;
  const { id } = await params;
  const sp = await searchParams;
  // "notes" was merged into "activity" (old links keep working)
  const tab = sp.tab === "notes" ? "activity" : (TABS as readonly string[]).includes(sp.tab ?? "") ? sp.tab! : "overview";
  const O = ctx.org.id;
  const s = await db.supplier.findFirst({
    where: { id, organizationId: O },
    include: {
      contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }, bankAccounts: { orderBy: { createdAt: "desc" } }, documents: { orderBy: [{ required: "desc" }, { createdAt: "desc" }] },
      contracts: { orderBy: { createdAt: "desc" }, include: { signatures: true } }, budgets: { orderBy: [{ month: "desc" }, { createdAt: "desc" }] },
      invitations: { orderBy: { createdAt: "desc" } }, docRequests: { orderBy: { createdAt: "desc" } }, recurring: { orderBy: { createdAt: "asc" } },
      exceptions: { where: { status: "open" }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!s) notFound();
  const edit = canEdit(ctx, "suppliers");
  const [requests, users, messages, clients, byEntity] = await Promise.all([
    db.paymentRequest.findMany({ where: { supplierId: s.id, organizationId: O }, include: { payments: true }, orderBy: { createdAt: "desc" } }),
    db.user.findMany({ where: { organizationId: O }, select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }),
    db.message.findMany({ where: { organizationId: O, entityType: "supplier", entityId: s.id }, orderBy: { createdAt: "desc" } }),
    db.client.findMany({ where: { organizationId: O, status: { not: "inactive" } }, select: { id: true, name: true, number: true }, orderBy: { name: "asc" } }),
    requiredTypesByEntity(O),
  ]);
  const ids = [s.id, ...requests.map((r) => r.id), ...s.bankAccounts.map((b) => b.id), ...s.contracts.map((c) => c.id), ...s.documents.map((d) => d.id), ...s.budgets.map((b) => b.id), ...s.recurring.map((r) => r.id)];
  const activity = await db.auditEvent.findMany({ where: { organizationId: O, entityId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 120 });
  const uname = new Map(users.map((u) => [u.id, u.name]));
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const health = supplierHealth(s);
  const hm = HEALTH_META[health.level];
  const healthNote = (locale === "en" ? health.en : health.he).join(" · ");
  const inv = s.invitations[0];
  const cur = s.currency;

  // ───── KPIs (real data) ─────
  const paidReqs = requests.filter((r) => r.status === "paid" || r.status === "credited");
  const totalPaid = paidReqs.reduce((a, r) => a + (r.kind === "credit" ? -r.total : r.total), 0);
  const year = new Date().getFullYear();
  const ytd = paidReqs.filter((r) => r.paidAt && r.paidAt.getFullYear() === year).reduce((a, r) => a + r.total, 0);
  const last12 = paidReqs.filter((r) => r.paidAt && Date.now() - r.paidAt.getTime() < 365 * 86400000).reduce((a, r) => a + r.total, 0);
  const monthsActive = Math.max(1, Math.min(12, s.since ? Math.ceil((Date.now() - s.since.getTime()) / (30.44 * 86400000)) : 12));
  const invoices = requests.filter((r) => r.kind === "invoice" && !["draft", "cancelled"].includes(r.status)).length;
  const apprTimes = requests.filter((r) => r.approvedAt && r.submittedAt).map((r) => (r.approvedAt!.getTime() - r.submittedAt!.getTime()) / 86400000);
  const avgAppr = apprTimes.length ? apprTimes.reduce((a, b) => a + b, 0) / apprTimes.length : null;
  const lastPaid = paidReqs.map((r) => r.paidAt).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;

  const owner = s.ownerId ? uname.get(s.ownerId) : null;
  const activeBank = s.bankAccounts.find((b) => b.status === "active");
  const pendingBanks = s.bankAccounts.filter((b) => b.status === "pending");
  const historyBanks = s.bankAccounts.filter((b) => b.status === "history" || b.status === "rejected");
  const seesBank = sees(ctx, "bank");
  const bankEx = (bid: string) => s.exceptions.find((e) => e.bankAccountId === bid);
  const docTypeOpts = Object.entries(DOC_TYPES).map(([k, v]) => ({ value: k, label: locale === "en" ? v[1] : v[0] }));
  const supDocTypeOpts = docTypeOpts.filter((o) => !["invoice", "proof", "receipt", "tax_invoice", "tax_invoice_receipt"].includes(o.value));
  const recDocTypeOpts = docTypeOpts.filter((o) => ["tax_invoice_receipt", "receipt", "tax_invoice", "invoice", "books", "withholding", "insurance", "other"].includes(o.value));
  const requiredFromInv = inv ? j<string[]>(inv.requiredDocs, []) : [];
  // same source as the documents screen: the invitation's list, else what the entity type's onboarding form requires
  const missingTypes = requiredDocTypes(s.entityType, inv ? requiredFromInv : null, byEntity).filter((t) => !s.documents.some((d) => d.type === t && d.status !== "rejected"));
  const certDocs = s.documents.filter((d) => isCertType(d.type));
  const pendingReq = (t: string) => s.docRequests.find((r) => r.type === t && r.status === "pending");
  const paidPayments = requests.flatMap((r) => r.payments.filter((p) => p.status === "paid").map((p) => ({ ...p, req: r }))).sort((a, b) => (b.paidAt?.getTime() ?? 0) - (a.paidAt?.getTime() ?? 0));
  const receiptsMissing = paidPayments.filter((p) => p.receiptStatus === "missing").length;

  // ───── header actions ─────
  const statusOpts = edit && s.status !== "review"
    ? (SUPPLIER_TRANSITIONS[s.status] ?? []).filter((t) => ["active", "hold", "blocked", "inactive", "archived"].includes(t)).map((to) => ({
      to,
      confirm: ({ active: L("הספק יחזור לפעילות: הפורטל ייפתח וניתן יהיה לאשר ולשלם את הדרישות שלו.", "The supplier becomes active: the portal opens and its requests can be approved and paid.") } as Record<string, string>)[to] ?? "",
      label: ({ active: s.status === "signature" ? L("הפעלה ידנית", "Activate manually") : L("הפעלה", "Activate"), hold: L("השהיית ספק", "Put on hold"), blocked: L("חסימה", "Block"), inactive: L("העברה ללא פעיל", "Inactivate"), archived: L("העברה לארכיון", "Archive") } as Record<string, string>)[to],
      variant: (to === "blocked" || to === "archived" ? "danger" : to === "active" ? "ok" : "secondary") as "danger" | "ok" | "secondary",
      reason: to !== "active",
      blocked: s.status === "blocked" && to === "active" && ctx.role !== "admin" ? L("מנהל מערכת בלבד", "Admin only") : undefined,
    }))
    : [];
  const mayRequest = canEdit(ctx, "payments");
  const canRequest = s.status === "active" && mayRequest;
  const onboardingOpen = inv && ["invited", "onboarding", "missing", "expired"].includes(s.status) && !["approved", "cancelled"].includes(inv.status);

  // ───── review panel ─────
  let review: null | { checks: { label: string; val: string; tone: "ok" | "warn" | "bad" }[]; rows: { step: string; items: [string, string][] }[]; sig: OnbSignature | null; gaps: string[]; agreementNote?: string } = null;
  if (s.status === "review") {
    const answers = inv ? j<Record<string, unknown>>(inv.answers, {}) : {};
    const steps = parseSteps(inv?.formSnapshot);
    const a = Object.fromEntries(Object.entries(answers).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, String(v ?? "")]));
    const fromAns = a.accountNumber || a.iban ? { accountNumber: (a.accountNumber || a.iban).replace(/\s/g, ""), branch: a.branch || null, iban: a.iban || null, holderName: a.holderName || "" } : null;
    const pend = pendingBanks[0] ?? activeBank ?? fromAns;
    const dups = await findDuplicates(O, { legalId: s.legalId, email: s.email, accountNumber: pend?.accountNumber, branch: pend?.branch, iban: pend?.iban }, s.id);
    const norm = (x: string) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
    const holderOk = pend ? norm(pend.holderName) === norm(s.name) || norm(pend.holderName) === norm(s.contactName ?? "") : false;
    const reviewMissing = requiredFromInv.filter((t) => !s.documents.some((d) => d.type === t && d.status !== "rejected"));
    const docsOk = requiredFromInv.length - reviewMissing.length;
    const idOk = !!s.legalId && (s.entityType === "foreign" || israeliIdValid(s.legalId));
    const sig = (answers._sig as OnbSignature | undefined) ?? null;
    // the agreement row comes from the contract itself (never from the invitation's signedAt): who still has to sign
    let agreement: null | { val: string; tone: "ok" | "warn" | "bad"; gap?: string; note?: string } = null;
    if (inv?.contractTemplateId) {
      const mine = s.contracts.filter((c) => c.id === sig?.contractId || c.templateId === inv.contractTemplateId);
      const ct = mine.find((c) => c.status !== "declined") ?? mine[0];
      const notSigned = (why: string, whyEn: string) => L(`ההסכם טרם נחתם · ${why}`, `The agreement is not signed yet · ${whyEn}`);
      if (!ct) agreement = sig
        ? { val: L(`הספק חתם בשאלון (${sig.name}) · החוזה ייווצר באישור ויחכה לחתימת החברה`, `Signed by the supplier in the form (${sig.name}) · the contract is created on approval and awaits the company's signature`), tone: "warn", note: L("ההסכם טרם נחתם על ידי החברה", "The company has not signed the agreement yet") }
        : { val: L("טרם נחתם על ידי הספק", "Not signed by the supplier yet"), tone: "warn", gap: notSigned("הספק לא חתם", "the supplier has not signed") };
      else if (ct.status === "pending_supplier" || ct.status === "draft") agreement = { val: L(`טרם נחתם · ממתין לחתימת הספק · ${ct.number}`, `Not signed yet · awaiting the supplier's signature · ${ct.number}`), tone: "warn", gap: notSigned("ממתין לחתימת הספק", "awaiting the supplier's signature") };
      else if (ct.status === "pending_company") {
        const who = [...ct.signatures].sort((a, b) => a.order - b.order).find((x) => x.status !== "signed");
        agreement = { val: L(`הספק חתם · ממתין לחתימת החברה${who ? ` (${who.name})` : ""} · ${ct.number}`, `Signed by the supplier · awaiting the company's signature${who ? ` (${who.name})` : ""} · ${ct.number}`), tone: "warn", note: L("ההסכם טרם נחתם על ידי החברה", "The company has not signed the agreement yet") };
      }
      else if (ct.status === "declined") agreement = { val: L(`נדחה לחתימה · ${ct.number}`, `Declined · ${ct.number}`), tone: "bad", gap: notSigned("נדחה לחתימה", "it was declined") };
      else if (ct.status === "expired") agreement = { val: L(`פג תוקף · ${ct.number}`, `Expired · ${ct.number}`), tone: "bad", gap: notSigned("ההסכם פג", "it expired") };
      else agreement = { val: L(`נחתם על ידי כל הצדדים · ${ct.number}`, `Signed by every party · ${ct.number}`), tone: "ok" };
    }
    review = {
      checks: [
        { label: L("פרטי עסק", "Business details"), val: idOk ? L("הושלם · ח.פ תקין", "Complete · ID valid") : L("ח.פ חסר או לא תקין", "ID missing or invalid"), tone: idOk ? "ok" : "bad" },
        { label: L("פרטי בנק", "Bank details"), val: !pend ? L("חסר", "Missing") : holderOk ? L("ייווצר כממתין לאימות צוות הכספים", "Will be pending finance-team verification") : L("שם בעל החשבון שונה משם הספק", "Holder name differs from supplier name"), tone: !pend ? "bad" : holderOk ? "warn" : "bad" },
        { label: L("מסמכים", "Documents"), val: `${docsOk}/${requiredFromInv.length}`, tone: reviewMissing.length ? "warn" : "ok" },
        { label: L("כפילות", "Duplicates"), val: dups.length ? dups.map((d) => d.number).join(", ") : L("לא נמצאה", "None found"), tone: dups.length ? "bad" : "ok" },
        ...(agreement ? [{ label: L("הסכם", "Agreement"), val: agreement.val, tone: agreement.tone }] : []),
      ],
      rows: steps.filter((st) => !SPECIAL_STEPS.includes(st.key) && st.fields?.length).map((st) => ({ step: stepTitle(st, locale), items: (st.fields ?? []).filter((f) => a[f.key] !== undefined && a[f.key] !== "").map((f) => [fieldLabel(f, locale), f.key === "accountNumber" || f.key === "iban" ? (seesBank ? a[f.key] : mask(a[f.key])) : answerText(f, a[f.key], locale)] as [string, string]) })),
      sig,
      // what approving now would skip — listed in the approval dialog
      gaps: [
        ...reviewMissing.map((t) => L(`חסר מסמך חובה: ${pair(DOC_TYPES, t, "he")}`, `Missing required document: ${pair(DOC_TYPES, t, "en")}`)),
        ...(!pend ? [L("לא הוזנו פרטי בנק — לא ניתן יהיה לשלם לספק", "No bank details — the supplier can't be paid")] : []),
        ...(agreement?.gap ? [agreement.gap] : []),
      ],
      agreementNote: agreement?.note,
    };
  }

  // the agreement waiting for a signature: say exactly whose turn it is (never a stored, stale note)
  const pendingContract = s.contracts.find((c) => ["pending_supplier", "pending_company"].includes(c.status));
  const curSig = pendingContract ? [...pendingContract.signatures].sort((a, b) => a.order - b.order).find((x) => x.status !== "signed") ?? null : null;
  const myTurn = !!curSig && curSig.signerRole !== "supplier" && can(ctx, "sign") && canView(ctx, "contracts") && (curSig.userId === ctx.user.id || (ctx.realRole === "admin" && ctx.role === "admin"));
  const agreementNote = !curSig ? null : curSig.signerRole === "supplier"
    ? L(`ממתין לחתימת הספק · ${curSig.name}`, `Waiting for the supplier's signature · ${curSig.name}`)
    : curSig.userId === ctx.user.id ? L("ממתין לחתימתך", "Waiting for your signature")
    : L(`ממתין לחתימת החברה · ${curSig.name}`, `Waiting for the company's signature · ${curSig.name}`);

  // budgets
  const orgBudgetOn = ctx.org.budgetControl;
  const effBudget = s.budgetMode === "system" ? orgBudgetOn : s.budgetMode === "on";
  const openBudgets = s.budgets.filter((b) => b.status === "open" && b.budget - b.used > 0);
  const canBudget = edit || can(ctx, "editBudget");

  const tabs = [
    { key: "overview", label: L("סקירה", "Overview") },
    { key: "payments", label: L("דרישות תשלום", "Payment requests"), count: requests.length },
    { key: "receipts", label: L("קבלות", "Receipts"), count: paidPayments.length },
    { key: "budgets", label: L("תקציבים", "Budgets"), count: s.budgets.length },
    { key: "contracts", label: L("חוזים", "Contracts"), count: s.contracts.length },
    { key: "documents", label: L("מסמכים", "Documents"), count: certDocs.length + missingTypes.length },
    { key: "recurring", label: L("התחייבויות חוזרות", "Recurring"), count: s.recurring.length },
    { key: "activity", label: L("פעילות והערות", "Activity & notes"), count: messages.length },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: "/suppliers", label: L("ספקים", "Suppliers") }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Avatar name={s.name} size="lg" />
            <span>{s.name}</span>
            <StatusPill map={SUPPLIER_STATUS} value={s.status} locale={locale} />
            <Pill tone={hm.tone} shape={hm.shape} title={healthNote}>{locale === "en" ? hm.en : hm.he}</Pill>
          </span>
        }
        subtitle={
          <span className="flex flex-wrap gap-x-1.5">
            <span className="ltr">{s.number}</span>·<span className="ltr">{s.legalId || "—"}</span>·<span>{pair(ENTITY_TYPES, s.entityType, locale)}</span>·<span>{catLabel(s.category, locale)}</span>·<span>{L("אחראי", "Owner")}: {owner ?? "—"}</span>·
            <span>{s.since ? `${L("מאז", "since")} ${date(s.since)}` : inv ? `${L("הוזמן", "invited")} ${date(inv.createdAt)}` : `${L("נוצר", "created")} ${date(s.createdAt)}`}</span>
          </span>
        }
        actions={
          <>
            <StatusMenu id={s.id} options={statusOpts} />
            {onboardingOpen && <CopyButton text={appUrl(`/onboard/${inv!.token}`)} label={L("קישור לשאלון", "Onboarding link")} />}
            {onboardingOpen && can(ctx, "invite") && edit && <ActionButton action={resendInvitationAction} fields={{ id: inv!.id }} size="sm">{L("שליחת ההזמנה שוב", "Resend invitation")}</ActionButton>}
            {s.portalEnabled ? <CopyButton text={appUrl("/portal/login")} label={L("קישור לפורטל", "Portal link")} /> : edit && ["active", "hold", "signature"].includes(s.status) && s.email ? <ActionButton action={portalAccessAction} fields={{ id: s.id }} size="sm">{L("שליחת גישה לפורטל", "Send portal access")}</ActionButton> : null}
            {canRequest ? <ButtonLink href={`/payments/new?supplier=${s.id}`} size="sm" variant="primary">{L("דרישת תשלום בשם הספק", "Payment request on behalf")}</ButtonLink>
              : mayRequest && <span className="inline-flex items-center gap-1.5"><button className="btn btn-sm btn-primary" disabled>{L("דרישת תשלום בשם הספק", "Payment request on behalf")}</button><span className="text-[12px] text-ink-3">{L("רק לספק פעיל", "Active suppliers only")}</span></span>}
          </>
        }
      />

      {pendingContract && agreementNote && (
        <Notice tone={myTurn ? "warn" : "info"} title={agreementNote}
          action={myTurn ? <ButtonLink href={`/contracts/${pendingContract.id}/sign`} size="sm" variant="primary">{L("מילוי וחתימה בשם החברה", "Fill in & sign for the company")}</ButtonLink>
            : canView(ctx, "contracts") ? <ButtonLink href={`/contracts/${pendingContract.id}`} size="sm">{L("פתיחת החוזה", "Open the contract")}</ButtonLink> : undefined}>
          <span>{pendingContract.title} · <span className="ltr">{pendingContract.number}</span>{pendingContract.sentAt && <> · {L("נשלח", "sent")} {ago(pendingContract.sentAt, locale)}</>}</span>
          {s.status === "signature" && <div className="mt-0.5 opacity-90">{L("הספק אושר; הוא יהפוך לפעיל כשכל הצדדים יחתמו.", "The supplier is approved; it becomes active once every party has signed.")}</div>}
        </Notice>
      )}
      {s.statusNote && !["active"].includes(s.status) && !(pendingContract && isAgreementNote(s.statusNote)) && <Notice tone={["blocked", "archived"].includes(s.status) ? "bad" : "info"} title={label(SUPPLIER_STATUS, s.status, locale)}>{statusNoteText(s.statusNote, locale)}</Notice>}

      {review && (
        <ReviewGate>
        <Card title={L("הספק השלים את שאלון הקליטה וממתין לאישורך", "The supplier completed onboarding and awaits your review")} subtitle={L("עד לאישור אין לספק גישה לפורטל והוא לא יכול להגיש דרישות תשלום.", "Until approved the supplier has no portal access and cannot submit payment requests.")}>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="space-y-4">
              <ul className="space-y-2">
                {review.checks.map((c) => (
                  <li key={c.label} className="flex items-center gap-2.5 text-[13.5px]">
                    <i className={`dot ${c.tone === "ok" ? "dot-solid text-ok" : c.tone === "warn" ? "dot-hollow text-warn" : "dot-cross text-bad"}`} />
                    <span className="w-28 shrink-0 text-ink-3">{c.label}</span><span className={c.tone === "bad" ? "text-bad-ink" : ""}>{c.val}</span>
                  </li>
                ))}
              </ul>
              <div>
                <div className="mb-1.5 text-[12.5px] text-ink-3">{L("מסמכים שהועלו מול הנדרש", "Uploaded vs required documents")}</div>
                <ul className="space-y-1.5 text-[13px]">
                  {requiredFromInv.map((t) => {
                    const d = s.documents.find((x) => x.type === t && x.status !== "rejected");
                    return (
                      <li key={t} className="flex items-center gap-2">
                        <i className={`dot ${d ? "dot-solid text-ok" : "dot-cross text-bad"}`} />
                        <span className="flex-1">{pair(DOC_TYPES, t, locale)}</span>
                        {d ? <a className="text-accent hover:underline" href={`/api/files/${d.id}`} target="_blank" rel="noreferrer">{validityText(d, locale)}</a> : <span className="text-bad-ink">{L("חסר", "Missing")}</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
              {review.sig?.image && (
                <div>
                  <div className="mb-1.5 text-[12.5px] text-ink-3">{L("חתימת הספק על ההסכם", "Supplier signature on the agreement")}</div>
                  <div className="rounded-lg border border-line bg-white p-2"><img src={review.sig.image} alt="signature" className="mx-auto h-16" /></div>
                  <div className="mt-1 text-[12px] text-ink-3">{review.sig.name} · {dateTime(review.sig.at)} · {L("כתובת רשת", "IP")} <span className="ltr">{review.sig.ip}</span></div>
                </div>
              )}
            </div>
            <div className="space-y-3">
              {review.rows.length === 0 && <div className="text-[13px] text-ink-3">{L("לא נמצאו תשובות שאלון", "No onboarding answers found")}</div>}
              {review.rows.map((r) => (
                <div key={r.step}>
                  <div className="kicker mb-1">{r.step}</div>
                  <KV rows={r.items.map(([k, v]) => [k, <bdi key={k}>{v}</bdi>])} />
                </div>
              ))}
            </div>
          </div>
          <div className="mt-4 border-t border-line pt-4">
            {["admin", "vendor"].includes(ctx.role) ? <ReviewButtons id={s.id} gaps={review.gaps} agreementNote={review.agreementNote} supplierName={s.name} /> : <div className="text-[13px] text-ink-3">{L("אישור ספקים זמין למנהל מערכת ולמנהל ספקים.", "Supplier approval is available to admins and vendor managers.")}</div>}
          </div>
        </Card>
        </ReviewGate>
      )}

      {health.level !== "ok" && s.status !== "review" && (
        <Notice tone={health.level === "blocked" ? "bad" : "warn"} title={healthNote} action={canView(ctx, "exceptions") && s.exceptions.length ? <ButtonLink href="/exceptions" size="sm">{L("מרכז חריגות", "Exception center")}</ButtonLink> : undefined}>
          {!activeBank ? L("לא ניתן לשלם עד שיוזנו ויאומתו פרטי בנק.", "Payments are not possible until bank details are entered and verified.")
            : health.level === "blocked" ? L("תשלומים לספק חסומים עד לטיפול.", "Payments to this supplier are blocked until resolved.")
            : L("נדרש מעקב — התשלומים אינם חסומים כרגע.", "Needs attention — payments are not blocked yet.")}
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("שולם השנה", "Paid this year")} value={money(ytd, cur)} sub={`${L("סה״כ מאז ומעולם", "All time")} ${money(totalPaid, cur)}`} />
        <Kpi label={L("ממוצע חודשי", "Monthly average")} value={money(last12 / monthsActive, cur)} sub={L(`12 חודשים אחרונים · ${invoices === 1 ? "חשבונית אחת" : `${num(invoices)} חשבוניות`}`, `Last 12 months · ${num(invoices)} ${invoices === 1 ? "invoice" : "invoices"}`)} />
        <Kpi label={L("זמן אישור ממוצע", "Avg. approval time")} value={avgAppr == null ? "—" : avgAppr.toFixed(1) === "1.0" ? L("יום אחד", "1 day") : `${avgAppr.toFixed(1)} ${L("ימים", "days")}`} />
        <Kpi label={L("תשלום אחרון", "Last payment")} value={lastPaid ? date(lastPaid) : "—"} sub={lastPaid ? (() => { const d = Math.max(0, Math.round((Date.now() - lastPaid.getTime()) / 86400000)); return d === 0 ? L("היום", "Today") : d === 1 ? L("אתמול", "Yesterday") : L(`לפני ${d} ימים`, `${d} days ago`); })() : L("עדיין לא שולם", "Not paid yet")} />
      </div>

      <Tabs tabs={tabs} current={tab} base={`/suppliers/${s.id}`} />

      {tab === "overview" && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
          <div className="space-y-4">
            <Card title={L("פרטי ספק", "Supplier details")} actions={edit ? <EditSupplier s={{
              id: s.id, name: s.name, legalId: s.legalId ?? "", entityType: s.entityType ?? "company", category: s.category ?? "", department: s.department ?? "", ownerId: s.ownerId ?? "",
              contactName: s.contactName ?? "", email: s.email ?? "", phone: s.phone ?? "", address: s.address ?? "", currency: s.currency, paymentTerms: String(s.paymentTerms),
              withholdingRate: String(s.withholdingRate), withholdingUntil: s.withholdingUntil ? s.withholdingUntil.toISOString().slice(0, 10) : "", taxFileNo: s.taxFileNo ?? "",
            }} owners={users.filter((u) => u.status === "active").map((u) => ({ value: u.id, label: u.name }))} cats={CATEGORIES.map((c) => ({ value: c[0], label: locale === "en" ? c[2] : c[1] }))} depts={DEPARTMENTS.map((c) => ({ value: c[0], label: locale === "en" ? c[2] : c[1] }))} entities={Object.entries(ENTITY_TYPES).map(([k, v]) => ({ value: k, label: locale === "en" ? v[1] : v[0] }))} /> : undefined}>
              <KV rows={[
                [L("סוג ישות", "Entity type"), pair(ENTITY_TYPES, s.entityType, locale)],
                [L("ח.פ / ע.מ", "Company ID"), <span key="l" className="ltr">{s.legalId || "—"}</span>],
                [L("איש קשר", "Contact"), s.contactName || "—"],
                [L("אימייל", "Email"), s.email ? <a key="e" href={`mailto:${s.email}`} className="ltr text-accent">{s.email}</a> : "—"],
                [L("טלפון", "Phone"), <span key="p" className="ltr">{s.phone || "—"}</span>],
                [L("כתובת", "Address"), s.address || "—"],
                [L("מחלקה", "Department"), deptLabel(s.department, locale)],
                [L("מטבע", "Currency"), s.currency],
                [L("תנאי תשלום", "Payment terms"), termsLabel(s.paymentTerms, locale)],
                [L("ניכוי במקור", "Withholding"), `${pct(s.withholdingRate, 1)}${s.withholdingUntil ? ` · ${L("אישור בתוקף עד", "certificate valid until")} ${date(s.withholdingUntil)}${s.withholdingUntil < new Date() ? ` · ${L("פג — יחול שיעור מלא", "expired — full rate applies")}` : ""}` : ""}`],
                [L("תיק ניכויים", "Withholding file"), <span key="t" className="ltr">{s.taxFileNo || "—"}</span>],
                [L("פורטל", "Portal"), s.portalEnabled ? L("פעיל", "Enabled") : L("סגור", "Disabled")],
              ]} />
            </Card>
            <Card title={L("אנשי קשר", "Contacts")} actions={edit ? <ContactModal id={s.id} label={L("הוספה", "Add")} /> : undefined} pad={false}>
              {s.contacts.length === 0 ? <Empty title={L("אין אנשי קשר", "No contacts")} /> : (
                <ul className="divide-y divide-[var(--line)]">
                  {s.contacts.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-5 py-3">
                      <Avatar name={c.name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[13.5px] font-medium">{c.name}{c.isPrimary && <Pill tone="info">{L("ראשי", "Primary")}</Pill>}{!c.notify && <Pill>{L("ללא הודעות", "No notices")}</Pill>}</div>
                        <div className="truncate text-[12.5px] text-ink-3">{[c.role, c.email, c.phone].filter(Boolean).join(" · ") || "—"}</div>
                      </div>
                      {edit && <ContactModal id={s.id} c={{ id: c.id, name: c.name, role: c.role ?? "", email: c.email ?? "", phone: c.phone ?? "", isPrimary: c.isPrimary, notify: c.notify }} label={L("עריכה", "Edit")} variant="ghost" />}
                      {edit && <ActionButton action={deleteContactAction} fields={{ id: s.id, contactId: c.id }} size="sm" variant="ghost" confirm={L(`להסיר את ${c.name}?`, `Remove ${c.name}?`)}>{L("הסרה", "Remove")}</ActionButton>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <div className="space-y-4">
            <Card title={L("פרטי בנק", "Bank details")} actions={can(ctx, "editBank") && s.status !== "archived" ? <BankChange id={s.id} foreign={s.entityType === "foreign"} needPassword={!recentlyAuthed(ctx)} holder={s.name} /> : <span className="inline-flex items-center gap-1.5"><button className="btn btn-sm" disabled>{L("שינוי חשבון בנק", "Change bank account")}</button><span className="text-[12px] text-ink-3">{L("צוות הכספים בלבד", "Finance team only")}</span></span>}>
              {!activeBank && !pendingBanks.length ? <div className="text-[13.5px] text-ink-3">{L("לא הוזנו פרטי בנק. לא ניתן לשלם עד שיוזנו ויאומתו פרטי בנק.", "No bank details. Payments are not possible until bank details are entered and verified.")}</div> : (
                <div className="space-y-4">
                  {activeBank && (
                    <div>
                      <div className="mb-2 flex items-center gap-2"><span className="font-medium">{activeBank.bankName}{activeBank.bankCode ? ` (${activeBank.bankCode})` : ""}</span><StatusPill map={BANK_STATUS} value="active" locale={locale} /></div>
                      <KV rows={[
                        [L("סניף", "Branch"), <span key="b" className="ltr">{activeBank.branch || activeBank.swift || "—"}</span>],
                        [L("חשבון", "Account"), <span key="a" className="ltr">{seesBank ? activeBank.iban || activeBank.accountNumber : mask(activeBank.accountNumber)}</span>],
                        [L("בעל החשבון", "Holder"), activeBank.holderName],
                        [L("אומת", "Verified"), activeBank.verifiedAt ? `${date(activeBank.verifiedAt)} · ${activeBank.verifiedByName ?? ""}` : "—"],
                      ]} />
                      {!seesBank && <p className="hint mt-2">{L("ארבע ספרות אחרונות בלבד. החשבון המלא גלוי לצוות הכספים בלבד.", "Last four digits only. The full account is visible to the finance team only.")}</p>}
                    </div>
                  )}
                  {pendingBanks.map((b) => (
                    <Notice key={b.id} tone="warn" title={<><bdi>{b.bankName}</bdi> · <bdi>{b.branch ?? ""}</bdi> · <bdi dir="ltr">{seesBank ? b.iban || b.accountNumber : mask(b.accountNumber)}</bdi> · <bdi>{b.holderName}</bdi></>}
                      action={bankEx(b.id) && canView(ctx, "exceptions") ? <ButtonLink href={`/exceptions/${bankEx(b.id)!.id}`} size="sm">{L("מסך אימות בנק", "Bank verification")}</ButtonLink> : undefined}>
                      {L(`חשבון חדש הוזן ${dateTime(b.createdAt)} על ידי ${b.enteredBy === "supplier" ? "הספק" : b.enteredByName ?? "—"} וממתין לאימות. תשלומים מושבתים עד להשלמת האימות.`, `New account entered ${dateTime(b.createdAt)} by ${b.enteredBy === "supplier" ? "the supplier" : b.enteredByName ?? "—"} and awaiting verification. Payments are disabled until verified.`)}
                    </Notice>
                  ))}
                  {historyBanks.length > 0 && <div className="text-[12px] text-ink-3">{L(`${historyBanks.length} חשבונות היסטוריים / שנדחו`, `${historyBanks.length} historical / rejected accounts`)}: {historyBanks.map((b) => `${b.bankName} ${mask(b.accountNumber)} (${label(BANK_STATUS, b.status, locale)})`).join(" · ")}</div>}
                </div>
              )}
            </Card>
            <Card title={L("מסמכים ותקפות", "Documents & validity")} actions={<ButtonLink href={`/suppliers/${s.id}?tab=documents`} size="sm" variant="ghost">{L("כל המסמכים", "All documents")}</ButtonLink>} pad={false}>
              {certDocs.length === 0 && missingTypes.length === 0 ? <Empty title={L("אין מסמכים", "No documents")} /> : (
                <ul className="divide-y divide-[var(--line)]">
                  {certDocs.filter((d) => d.required || d.validUntil).slice(0, 8).map((d) => {
                    const stt = docState(d);
                    return (
                      <li key={d.id} className="flex items-center gap-3 px-5 py-2.5">
                        <div className="min-w-0 flex-1"><a href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="block truncate text-[13.5px] hover:text-accent">{docName(d, locale)}</a><div className="text-[12px] text-ink-3">{validityText(d, locale)}</div></div>
                        <StatusPill map={DOC_STATUS} value={stt} locale={locale} />
                      </li>
                    );
                  })}
                  {missingTypes.map((t) => (
                    <li key={t} className="flex items-center gap-3 px-5 py-2.5"><div className="flex-1 text-[13.5px]">{pair(DOC_TYPES, t, locale)}</div><StatusPill map={DOC_STATUS} value="missing" locale={locale} /></li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === "payments" && (
        <div className="card">
          {requests.length === 0 ? <Empty title={L("אין עוד דרישות תשלום", "No payment requests yet")} body={L("הדרישה הראשונה תופיע כאן עם הגשתה בפורטל הספק.", "The first request will appear here once submitted in the supplier portal.")} action={canRequest ? <ButtonLink href={`/payments/new?supplier=${s.id}`}>{L("דרישת תשלום בשם הספק", "Payment request on behalf")}</ButtonLink> : undefined} /> : (
            <div className="scroll-x"><table className="tbl">
              <thead><tr><th>{L("דרישה", "Request")}</th><th>{L("חשבונית", "Invoice")}</th><th>{L("חודש חיוב", "Billing month")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("סטטוס", "Status")}</th><th>{L("מועד תשלום", "Due date")}</th></tr></thead>
              <tbody>{requests.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/payments/${r.id}`} className="ltr font-medium hover:text-accent">{r.number}</Link></td>
                  <td><span className="ltr">{r.invoiceNumber}</span>{r.kind === "credit" && <Pill tone="info">{L("זיכוי", "Credit")}</Pill>}</td>
                  <td>{monthLabel(r.billingMonth, locale)}</td>
                  <td className="text-end"><span className="num">{money(r.total, r.currency)}</span></td>
                  <td><StatusPill map={REQUEST_STATUS} value={r.status} locale={locale} /></td>
                  <td><span className={`num ${r.dueDate && r.dueDate < new Date() && !["paid", "cancelled", "rejected", "credited"].includes(r.status) ? "text-bad-ink" : "text-ink-2"}`}>{date(r.paidAt ?? r.dueDate)}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}

      {tab === "receipts" && (
        <div className="space-y-4">
          <Card title={L("חשבוניות מס וקבלות", "Tax invoices & receipts")} subtitle={L("מה שהספק הנפיק אחרי שקיבל כסף · האישורים שלו (ניהול ספרים, ניכוי מס) נמצאים בטאב ״מסמכים״", "What the supplier issued after being paid · their certificates are in the Documents tab")}
            actions={<>{receiptsMissing ? <Pill tone="warn" shape="hollow">{L(`${receiptsMissing} חסרות`, `${receiptsMissing} missing`)}</Pill> : paidPayments.length ? <Pill tone="ok" shape="solid">{L("כל המסמכים התקבלו", "All documents received")}</Pill> : null}
              {(edit || canEdit(ctx, "receipts")) && <RequestDoc id={s.id} types={recDocTypeOpts} label={L("בקשת מסמך מהספק", "Request a document")} defaultType="tax_invoice_receipt" />}</>} pad={false}>
            {paidPayments.length === 0 ? <Empty title={L("אין עוד חשבוניות מס או קבלות", "No tax invoices or receipts yet")} body={L("מסמכים נדרשים רק לאחר תשלום. אפשר לבקש מסמך ספציפי גם עכשיו.", "Documents are needed only after payment. You can request a specific document now too.")} /> : (
              <div className="scroll-x"><table className="tbl">
                <thead><tr><th>{L("תשלום", "Payment")}</th><th>{L("שולם", "Paid")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("חודש חיוב", "Billing month")}</th><th>{L("מסמך מס", "Tax document")}</th><th>{L("סטטוס", "Status")}</th><th /></tr></thead>
                <tbody>{paidPayments.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/payments/${p.requestId}`} className="ltr hover:text-accent">{p.number}</Link><div className="text-[12px] text-ink-3 ltr">{p.req.number}</div></td>
                    <td><span className="num">{date(p.paidAt)}</span></td>
                    <td className="text-end"><span className="num">{money(p.amount, p.currency)}</span></td>
                    <td>{monthLabel(p.req.billingMonth, locale)}</td>
                    <td>{p.receiptDocNo ? <span className="ltr">{p.receiptDocNo}</span> : "—"}{p.receiptDate && <div className="text-[12px] text-ink-3">{date(p.receiptDate)}</div>}</td>
                    <td><StatusPill map={RECEIPT} value={p.receiptStatus} locale={locale} /></td>
                    <td className="text-end">{p.receiptDocId ? <a className="btn btn-ghost btn-sm" href={`/api/files/${p.receiptDocId}`} target="_blank" rel="noreferrer">{L("מסמך", "Document")}</a> : p.receiptStatus === "missing" && (edit || canEdit(ctx, "receipts")) ? <RequestDoc id={s.id} types={recDocTypeOpts} paymentId={p.id} defaultType="tax_invoice_receipt" period={p.req.billingMonth} label={L("בקשת מסמך", "Request document")} variant="ghost" /> : null}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>
          <Card title={L("בקשות מסמכים", "Document requests")} pad={false}>
            {s.docRequests.length === 0 ? <Empty title={L("אין בקשות פתוחות", "No requests")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {s.docRequests.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
                    <div className="min-w-0 flex-1"><div className="text-[13.5px]">{pair(DOC_TYPES, r.type, locale)}{r.period && ` · ${monthLabel(r.period, locale)}`}</div><div className="text-[12px] text-ink-3">{L("נשלחה בקשה", "Request sent")} <span className="num">{date(r.createdAt)}</span> · {L("קישור ישיר להעלאה", "direct upload link")}{r.reminders ? ` · ${r.reminders === 1 ? L("תזכורת אחת", "1 reminder") : L(`${r.reminders} תזכורות`, `${r.reminders} reminders`)}` : ""}</div></div>
                    <Pill tone={r.status === "fulfilled" ? "ok" : r.status === "cancelled" ? "neutral" : "warn"} shape={r.status === "fulfilled" ? "solid" : "hollow"}>{r.status === "fulfilled" ? L("התקבל", "Received") : r.status === "cancelled" ? L("בוטל", "Cancelled") : L("ממתין", "Pending")}</Pill>
                    {r.status === "fulfilled" && r.documentId && <a className="btn btn-ghost btn-sm" href={`/api/files/${r.documentId}`} target="_blank" rel="noreferrer">{L("מסמך", "Document")}</a>}
                    {r.status === "pending" && (edit || canEdit(ctx, "receipts")) && <ActionButton action={remindDocRequestAction} fields={{ reqId: r.id }} size="sm" variant="ghost">{L("שליחה חוזרת", "Send again")}</ActionButton>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "budgets" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <Card title={L("הגשה מול תקציב מאושר", "Submission against an approved budget")} subtitle={L("כשהבקרה מופעלת, הספק יכול להגיש דרישת תשלום רק מול פרויקט וחודש שפתחתם לו, ועד גובה התקציב שנותר. דרישה שאינה חלק מההסכם נחסמת בהגשה.", "When control is on, the supplier can only submit against a project and month you opened, up to the remaining budget. Requests outside the agreement are blocked at submission.")}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="seg">
                  {([["system", L("לפי הגדרת מערכת", "System default")], ["on", L("מופעלת", "On")], ["off", L("כבויה", "Off")]] as const).map(([k, l]) => canBudget ? (
                    <ActionButton key={k} action={budgetModeAction} fields={{ id: s.id, mode: k }} variant="ghost" size="sm" className={s.budgetMode === k ? "!bg-surface !text-ink" : ""}>{l}</ActionButton>
                  ) : <button key={k} aria-pressed={s.budgetMode === k} disabled>{l}</button>)}
                </div>
                <Pill tone={effBudget ? "ok" : "neutral"} shape={effBudget ? "solid" : "hollow"}>{effBudget ? L("הבקרה פעילה", "Control active") : L("הבקרה כבויה", "Control off")}{s.budgetMode === "system" ? ` · ${L("הגדרת מערכת", "system setting")}` : ""}</Pill>
              </div>
              <div className="mt-3 text-[13px] text-ink-2">{L(`${openBudgets.length === 1 ? "תקציב אחד פתוח" : `${openBudgets.length} תקציבים פתוחים`} להגשה · סה״כ מאושר ל${monthLabel(ym(), "he")} ${money(s.budgets.filter((b) => b.month === ym()).reduce((a, b) => a + b.budget, 0), cur)}`, `${openBudgets.length} ${openBudgets.length === 1 ? "budget" : "budgets"} open for submission · total approved for ${monthLabel(ym(), "en")} ${money(s.budgets.filter((b) => b.month === ym()).reduce((a, b) => a + b.budget, 0), cur)}`)}</div>
            </Card>
            <Card title={L("תקציבי פרויקטים", "Project budgets")} actions={canBudget ? <OpenBudget id={s.id} month={ym()} clients={clients.map((c) => ({ value: c.id, label: `${c.name} · ${c.number}` }))} /> : undefined} pad={false}>
              {s.budgets.length === 0 ? <Empty title={L("אין תקציבים פתוחים", "No budgets")} body={effBudget ? L("הבקרה פעילה — הספק לא יוכל להגיש עד שייפתח תקציב.", "Control is on — the supplier can't submit until a budget is opened.") : undefined} /> : (
                <div className="scroll-x"><table className="tbl">
                  <thead><tr><th>{L("פרויקט", "Project")}</th><th>{L("חודש", "Month")}</th><th className="text-end">{L("תקציב", "Budget")}</th><th className="text-end">{L("נוצל", "Used")}</th><th className="w-40">{L("ניצול", "Utilisation")}</th><th className="text-end">{L("יתרה", "Remaining")}</th><th>{L("מצב", "State")}</th><th /></tr></thead>
                  <tbody>{s.budgets.map((b) => {
                    const p = b.budget ? (b.used / b.budget) * 100 : 0;
                    return (
                      <tr key={b.id}>
                        <td><div className="font-medium">{b.project}</div>{b.clientId && <div className="text-[12px] text-ink-3">{clientName.get(b.clientId) ?? "—"}</div>}</td>
                        <td>{monthLabel(b.month, locale)}</td>
                        <td className="text-end"><span className="num">{money(b.budget, cur)}</span></td>
                        <td className="text-end"><span className="num">{money(b.used, cur)}</span></td>
                        <td><div className="flex items-center gap-2"><div className="flex-1"><Bar value={p} tone={p >= 100 ? "bad" : p >= 85 ? "warn" : undefined} /></div><span className="num w-10 text-[12px] text-ink-3">{pct(p)}</span></div></td>
                        <td className="text-end"><span className={`num ${b.budget - b.used <= 0 ? "text-bad-ink" : ""}`}>{money(b.budget - b.used, cur)}</span></td>
                        <td><Pill tone={b.status === "open" ? "ok" : "neutral"} shape={b.status === "open" ? "solid" : "hollow"}>{b.status === "open" ? L("פתוח", "Open") : L("סגור", "Closed")}</Pill></td>
                        <td className="text-end">{canBudget && <ActionButton action={toggleBudgetAction} fields={{ budgetId: b.id }} size="sm" variant="ghost">{b.status === "open" ? L("סגירה", "Close") : L("פתיחה מחדש", "Reopen")}</ActionButton>}</td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              )}
            </Card>
          </div>
          <Card title={L("מה הספק רואה", "What the supplier sees")} subtitle={L("בפורטל, בעת הגשת דרישת תשלום", "In the portal, when submitting a payment request")}>
            <div className="rounded-xl border border-line bg-canvas p-3">
              <div className="mb-2 text-[12.5px] text-ink-3">{L("שיוך לפרויקט", "Assign to project")}</div>
              {!effBudget ? <div className="text-[13px] text-ink-2">{L("ללא בקרת תקציב — הספק מגיש חופשי, בכל סכום.", "No budget control — the supplier submits freely, any amount.")}</div>
                : openBudgets.length === 0 ? <div className="text-[13px] text-bad-ink">{L("אין פרויקט פתוח להגשה. פנו לאיש הקשר בחברה.", "No project open for submission. Contact your company representative.")}</div>
                : <ul className="space-y-1.5">{openBudgets.map((b) => (
                  <li key={b.id} className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-[13px]"><span>{b.project} · {monthLabel(b.month, locale)}</span><span className="num text-ink-2">{L("עד", "up to")} {money(b.budget - b.used, cur)}</span></li>
                ))}</ul>}
            </div>
          </Card>
        </div>
      )}

      {tab === "contracts" && (
        <Card title={L("חוזים", "Contracts")} actions={canEdit(ctx, "contracts") && ["active", "signature", "review", "hold", "missing", "onboarding"].includes(s.status) ? <ButtonLink href={`/contracts?new=${s.id}`} size="sm" variant="primary">{L("שליחת הסכם", "Send contract")}</ButtonLink> : undefined} pad={false}>
          {s.contracts.length === 0 ? <Empty title={L("אין חוזים", "No contracts")} body={L("העלו PDF או בחרו תבנית — הספק יחתום דיגיטלית לפי סדר החותמים.", "Upload a PDF or pick a template — the supplier signs digitally in signer order.")} /> : (
            <div className="scroll-x"><table className="tbl">
              <thead><tr><th>{L("מספר", "Number")}</th><th>{L("כותרת", "Title")}</th><th>{L("סטטוס", "Status")}</th><th>{L("תוקף", "Validity")}</th><th>{L("חתימות", "Signatures")}</th></tr></thead>
              <tbody>{s.contracts.map((c) => (
                <tr key={c.id}>
                  <td>{canView(ctx, "contracts") ? <Link href={`/contracts/${c.id}`} className="ltr font-medium hover:text-accent">{c.number}</Link> : <span className="ltr">{c.number}</span>}</td>
                  <td>{c.title}</td>
                  <td><StatusPill map={CONTRACT_STATUS} value={c.status} locale={locale} /></td>
                  <td><span className="num text-ink-2">{c.validFrom ? `${date(c.validFrom)} – ${date(c.validTo)}` : "—"}</span></td>
                  <td className="text-ink-2">{c.signatures.filter((x) => x.status === "signed").length}/{c.signatures.length} · {c.signatures.sort((a, b) => a.order - b.order).map((x) => `${x.name}${x.status === "signed" ? ` (${L("נחתם", "signed")})` : ""}`).join(" · ")}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {tab === "documents" && (
        <Card title={L("מסמכים", "Documents")} subtitle={L("אישורי מס, ביטוח ובעלות חשבון · מסמך חובה שפג חוסם תשלום · חשבוניות וקבלות נמצאות בטאב ״קבלות״", "Tax, insurance and account certificates · an expired required document blocks payment · invoices and receipts are in the Receipts tab")}
          actions={<>{edit && <RequestDoc id={s.id} types={supDocTypeOpts} defaultType={missingTypes[0] ?? ""} label={L("בקשה מהספק", "Request from supplier")} variant="ghost" />}{edit && <UploadDoc id={s.id} types={supDocTypeOpts} label={L("העלאת מסמך", "Upload document")} variant="primary" />}</>} pad={false}>
          {certDocs.length === 0 && missingTypes.length === 0 ? <Empty title={L("אין מסמכים", "No documents")} /> : (
            <div className="scroll-x"><table className="tbl">
              <thead><tr><th>{L("מסמך", "Document")}</th><th>{L("גרסה", "Version")}</th><th>{L("תוקף", "Validity")}</th><th>{L("סטטוס", "Status")}</th><th>{L("חובה", "Required")}</th><th>{L("הועלה", "Uploaded")}</th><th /></tr></thead>
              <tbody>
                {missingTypes.map((t) => {
                  const rq = pendingReq(t);
                  return (
                    <tr key={t}>
                      <td><div className="font-medium">{pair(DOC_TYPES, t, locale)}</div>{rq && <div className="text-[12px] text-ink-3">{L("נשלחה בקשה", "Request sent")} <span className="num">{date(rq.lastReminderAt ?? rq.createdAt)}</span></div>}</td>
                      <td>—</td><td>—</td><td><StatusPill map={DOC_STATUS} value="missing" locale={locale} /></td><td><Pill tone="info">{L("חובה", "Required")}</Pill></td><td>—</td>
                      <td className="text-end">{edit && (rq
                        ? <ActionButton action={remindDocRequestAction} fields={{ reqId: rq.id }} size="sm" variant="ghost">{L("שליחה חוזרת", "Send again")}</ActionButton>
                        : <RequestDoc id={s.id} types={supDocTypeOpts} defaultType={t} label={L("בקשה מהספק", "Request")} variant="ghost" />)}</td>
                    </tr>
                  );
                })}
                {certDocs.map((d) => (
                  <tr key={d.id}>
                    <td><a href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="font-medium hover:text-accent">{docName(d, locale)}</a><div className="text-[12px] text-ink-3">{docName(d, locale) === pair(DOC_TYPES, d.type, locale) ? <span className="ltr">{d.code}</span> : <>{pair(DOC_TYPES, d.type, locale)} · <span className="ltr">{d.code}</span></>}</div></td>
                    <td><span className="num">v{d.version}</span></td>
                    <td className="text-[12.5px] text-ink-2">{validityText(d, locale)}</td>
                    <td><StatusPill map={DOC_STATUS} value={docState(d)} locale={locale} /></td>
                    <td>{d.required ? <Pill tone="info">{L("חובה", "Required")}</Pill> : <Pill>{L("רשות", "Optional")}</Pill>}</td>
                    <td className="text-[12.5px] text-ink-3">{date(d.createdAt)}{d.uploadedBy ? ` · ${d.uploadedBy}` : ""}</td>
                    <td className="text-end whitespace-nowrap">
                      {edit && d.status === "pending" && s.status !== "review" && s.status !== "missing" && <ReviewDoc id={s.id} docId={d.id} />}
                      {edit && <ActionButton action={toggleRequiredAction} fields={{ id: s.id, docId: d.id }} size="sm" variant="ghost" confirm={d.required ? L(`להפוך את ״${d.name}״ למסמך רשות? פקיעתו לא תחסום תשלום.`, `Make “${docName(d, "en")}” optional? Its expiry will no longer block payment.`) : undefined}>{d.required ? L("סימון כרשות", "Mark optional") : L("סימון כחובה", "Mark required")}</ActionButton>}
                      {edit && <UploadDoc id={s.id} types={supDocTypeOpts} replace={{ id: d.id, name: docName(d, locale), validUntil: d.validUntil ? d.validUntil.toISOString().slice(0, 10) : "" }} label={L("גרסה חדשה", "New version")} variant="ghost" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Card>
      )}

      {tab === "recurring" && (
        <Card title={L("התחייבויות חוזרות", "Recurring commitments")} subtitle={L("ריטיינר חודשי מוליד דרישת תשלום צפויה; מה שלא הוגש מופיע כפער", "A monthly retainer creates an expected request; anything not submitted shows as a gap")}
          actions={edit ? <RecurringModal id={s.id} currency={cur} month={ym()} label={L("התחייבות חדשה", "New commitment")} variant="primary" /> : undefined} pad={false}>
          {s.recurring.length === 0 ? <Empty title={L("אין התחייבויות חוזרות", "No recurring commitments")} /> : (
            <div className="scroll-x"><table className="tbl">
              <thead><tr><th>{L("שם", "Name")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("יום בחודש", "Day")}</th><th>{L("תקופה", "Period")}</th><th>{L("מצב", "State")}</th><th /></tr></thead>
              <tbody>{s.recurring.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium">{r.name}</td>
                  <td className="text-end"><span className="num">{money(r.amount, r.currency)}</span></td>
                  <td><span className="num">{r.dayOfMonth}</span></td>
                  <td>{monthLabel(r.startMonth, locale)} – {r.endMonth ? monthLabel(r.endMonth, locale) : L("ללא סיום", "open-ended")}</td>
                  <td><Pill tone={r.active ? "ok" : "neutral"} shape={r.active ? "solid" : "hollow"}>{r.active ? L("פעיל", "Active") : L("מושהה", "Paused")}</Pill></td>
                  <td className="text-end whitespace-nowrap">{edit && <>
                    <RecurringModal id={s.id} r={r} currency={cur} month={ym()} label={L("עריכה", "Edit")} variant="ghost" />
                    <ActionButton action={recurringOpAction} fields={{ id: s.id, recId: r.id, op: "toggle" }} size="sm" variant="ghost">{r.active ? L("השהיה", "Pause") : L("הפעלה", "Activate")}</ActionButton>
                    <ActionButton action={recurringOpAction} fields={{ id: s.id, recId: r.id, op: "delete" }} size="sm" variant="ghost" confirm={L(`למחוק את ״${r.name}״?`, `Delete “${r.name}”?`)}>{L("מחיקה", "Delete")}</ActionButton>
                  </>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {tab === "activity" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <Card title={L("הערות פנימיות", "Internal notes")} subtitle={L("ההערות פנימיות ואינן נראות לספק", "Notes are internal and not visible to the supplier")}>
            <NoteForm id={s.id} />
            {messages.length === 0 ? <div className="mt-4 text-[13px] text-ink-3">{L("אין הערות עדיין.", "No notes yet.")}</div> : (
              <ul className="mt-4 space-y-3">
                {messages.map((m) => (
                  <li key={m.id} className="rounded-lg border border-line bg-fill/40 px-4 py-3">
                    <div className="mb-1 text-[12px] text-ink-3"><span className="font-medium text-ink-2">{m.authorName}</span> · {ago(m.createdAt, locale)}{m.fromSupplier && ` · ${L("מהספק", "from supplier")}`}</div>
                    <div className="whitespace-pre-wrap text-[13.5px]">{m.text}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={L("פעילות", "Activity")} subtitle={L("כל שינוי בספק, בדרישות, בבנק, במסמכים ובחוזים שלו", "Every change to the supplier, its requests, bank, documents and contracts")} pad={false}>
            {activity.length === 0 ? <Empty title={L("אין פעילות", "No activity")} /> : (
              <ul className="divide-y divide-[var(--line)]">
                {activity.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-start gap-x-3 gap-y-0.5 px-5 py-2.5">
                    <span className="num w-32 shrink-0 text-[12px] text-ink-3">{dateTime(a.createdAt)}</span>
                    <div className="min-w-0 flex-1 text-[13.5px]"><span className="font-medium">{a.actorName}</span> {auditLabel(a.action, locale)}{a.entityLabel && <span className="text-ink-3"> · <span className="ltr">{a.entityLabel}</span></span>}</div>
                    <Pill>{a.source}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
