import { hasMediaAccess } from "@/app/(app)/media-budgets/access";
import { myTurnSteps } from "@/lib/counts";
import { reqScope } from "@/lib/insight";
import Link from "next/link";
import { requireUser, canView, canEdit, can, sees, type Ctx } from "@/lib/auth";
import { redirect } from "next/navigation";
import { firstScreen } from "@/components/shell/resolve";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { money, monthLabel, ym, addMonths, ago, date, daysBetween } from "@/lib/format";
import { plural } from "@/lib/plural";
import { Card, Kpi, Pill, StatusPill, Empty, Avatar, PageHeader, ButtonLink } from "@/components/ui";
import { WelcomeCard } from "@/components/shell/WelcomeCard";
import { Bars, Share } from "@/components/charts";
import { REQUEST_STATUS, SEVERITY, DOC_TYPES, EXCEPTION_TYPES, catLabel, label, pair } from "@/lib/status";
import { parseFlags, validateMany, liveFlags } from "@/lib/engine/validation";
import { auditLabel } from "@/lib/auditLabels";
import { currentSigner } from "@/lib/contracts";
import { clientFinancials } from "@/lib/clients";
import { CERT_TYPES, latestPerType, requiredTypesByEntity } from "@/lib/docscan";
import { docName } from "@/app/(app)/suppliers/_lib/server";

const OPEN = ["submitted", "review", "manager", "finance", "approved", "scheduled", "exception", "changes"];
const IN_APPROVAL = ["submitted", "review", "manager", "finance"];
const READY = ["approved", "scheduled"];
const DUE = ["approved", "scheduled", "finance", "manager"];
const SEV_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Suppliers (active / on hold / signing) missing a required certificate: never submitted, or only a rejected one. */
async function missingDocs(O: string) {
  const [reqTypes, suppliers, docs] = await Promise.all([
    requiredTypesByEntity(O),
    db.supplier.findMany({ where: { organizationId: O, status: { in: ["active", "hold", "signature"] } }, select: { id: true, name: true, entityType: true } }),
    db.document.findMany({ where: { organizationId: O, supplierId: { not: null }, type: { in: [...CERT_TYPES] } }, select: { supplierId: true, type: true, version: true, createdAt: true, status: true } }),
  ]);
  const present = new Set(latestPerType(docs).filter((d) => d.status !== "rejected").map((d) => `${d.supplierId}:${d.type}`));
  return suppliers.map((s) => ({ ...s, missing: (reqTypes[s.entityType ?? ""] ?? []).filter((t) => !present.has(`${s.id}:${t}`)) })).filter((s) => s.missing.length);
}

/** Clients a client manager works with: their own when they own any, else all active ones. */
async function myClients(ctx: Ctx) {
  const all = await db.client.findMany({ where: { organizationId: ctx.org.id, status: { not: "inactive" } }, select: { id: true, name: true, ownerId: true } });
  const own = all.filter((c) => c.ownerId === ctx.user.id);
  return ctx.role === "clientmgr" && own.length ? own : all;
}

export default async function Dashboard() {
  const ctx = await requireUser();
  // a user whose dashboard is hidden starts on the first screen they may see
  if (!canView(ctx, "dashboard")) redirect(firstScreen(ctx) ?? "/settings/profile");
  const { L, locale } = await getI18n();
  const O = ctx.org.id;
  const rate = ctx.org.usdRate;
  const ils = (r: { total: number; currency: string }) => (r.currency === "USD" ? r.total * rate : r.total);
  const cur = ym();
  const now = new Date();
  const months = Array.from({ length: 9 }, (_, i) => addMonths(cur, i - 8));
  const in14 = new Date(Date.now() + 14 * 86400000);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  // what this user can act on
  const approver = can(ctx, "approve") && canView(ctx, "approvals");
  const exTypes = [...(canEdit(ctx, "exceptions") ? [{ type: { not: "bank_change" } }] : []), ...(can(ctx, "verifyBank") ? [{ type: "bank_change" }] : [])];
  const signer = can(ctx, "sign") && canView(ctx, "contracts");
  const reviewer = canEdit(ctx, "suppliers");
  const docGaps = (ctx.role === "vendor" || ctx.role === "legal") && canView(ctx, "documents");
  const assignsCampaigns = canEdit(ctx, "media");
  const payments = canView(ctx, "payments");
  const clientsView = canView(ctx, "clients");
  const isExec = ctx.role === "ceo" || ctx.role === "cfo";
  const isClientMgr = ctx.role === "clientmgr";
  const finance = canView(ctx, "finance");
  const media = canView(ctx, "media") && hasMediaAccess(ctx);
  const auditView = canView(ctx, "audit");
  const showTimes = approver || finance;

  const [mySteps, myEx, mySigs, review, pendingDocs, gaps, unassigned, openReqs, paidReqs, dueSoon, activity, expiring, approvedToday, clients, mediaCur] = await Promise.all([
    approver ? myTurnSteps(ctx) : Promise.resolve([]),
    exTypes.length ? db.exception.findMany({ where: { organizationId: O, status: "open", OR: exTypes }, include: { supplier: { select: { name: true } } }, orderBy: { createdAt: "asc" }, take: 60 }) : Promise.resolve([]),
    signer ? db.signature.findMany({ where: { userId: ctx.user.id, status: "pending", signerRole: { not: "supplier" }, contract: { organizationId: O, status: { in: ["pending_company", "pending_supplier"] } } }, include: { contract: { include: { supplier: { select: { name: true } }, signatures: true } } } }) : Promise.resolve([]),
    reviewer ? db.supplier.findMany({ where: { organizationId: O, status: "review" }, select: { id: true, name: true, number: true, ownerId: true, updatedAt: true }, orderBy: { updatedAt: "asc" }, take: 30 }) : Promise.resolve([]),
    reviewer ? db.document.findMany({ where: { organizationId: O, status: "pending", supplierId: { not: null }, type: { in: [...CERT_TYPES] } }, include: { supplier: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" }, take: 30 }) : Promise.resolve([]),
    docGaps ? missingDocs(O) : Promise.resolve([]),
    assignsCampaigns ? db.campaign.count({ where: { organizationId: O, clientId: null } }) : Promise.resolve(0),
    payments ? db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: OPEN } }, select: { total: true, currency: true, status: true, dueDate: true, kind: true } }) : Promise.resolve([]),
    // only what the charts need, from the earliest month any of them shows (9-month trend, year to date, 90 days)
    payments ? db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: "paid", paidAt: { gte: new Date(Math.min(new Date(now.getFullYear(), 0, 1).getTime(), new Date(now.getFullYear(), now.getMonth() - 8, 1).getTime())) } }, select: { paidAt: true, total: true, currency: true, supplier: { select: { category: true } } } }) : Promise.resolve([]),
    finance ? db.paymentRequest.findMany({ where: { ...reqScope(ctx), status: { in: DUE }, dueDate: { lte: in14 } }, include: { supplier: true }, orderBy: { dueDate: "asc" } }) : Promise.resolve([]),
    auditView ? db.auditEvent.findMany({ where: { organizationId: O, action: { notIn: ["seed", "auth.login"] } }, orderBy: { createdAt: "desc" }, take: 7 }) : Promise.resolve([]),
    canView(ctx, "documents") ? db.document.findMany({ where: { organizationId: O, required: true, validUntil: { lte: new Date(Date.now() + 30 * 86400000) } }, include: { supplier: true }, orderBy: { validUntil: "asc" }, take: 5 }) : Promise.resolve([]),
    approver ? db.approvalStep.count({ where: { decidedById: ctx.user.id, decision: "approved", decidedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } } }) : Promise.resolve(0),
    clientsView ? myClients(ctx) : Promise.resolve([]),
    media ? db.mediaBudget.findMany({ where: { organizationId: O, month: cur } }) : Promise.resolve([]),
  ]);

  // contracts where it is my signature's turn now
  const myContracts = mySigs.filter((s) => currentSigner(s.contract.signatures)?.id === s.id).map((s) => {
    const prev = s.contract.signatures.filter((x) => x.signedAt).map((x) => x.signedAt!.getTime());
    const since = new Date(prev.length ? Math.max(...prev) : (s.sentAt ?? s.contract.sentAt ?? s.contract.createdAt).getTime());
    return { id: s.contract.id, number: s.contract.number, title: s.contract.title, supplier: s.contract.supplier.name, days: Math.max(0, daysBetween(since, now)) };
  }).sort((a, b) => b.days - a.days);
  const exSorted = [...myEx].sort((a, b) => (SEV_RANK[a.severity] ?? 3) - (SEV_RANK[b.severity] ?? 3) || a.createdAt.getTime() - b.createdAt.getTime());
  const reviewSorted = [...review].sort((a, b) => Number(b.ownerId === ctx.user.id) - Number(a.ownerId === ctx.user.id));

  // client-manager figures
  const clientIds = clients.map((c) => c.id);
  const [fin, failedCharges] = isClientMgr && clientIds.length
    ? await Promise.all([
      sees(ctx, "profit") ? clientFinancials(O, cur, clientIds) : Promise.resolve({} as Awaited<ReturnType<typeof clientFinancials>>),
      db.cardcomTransaction.count({ where: { organizationId: O, status: "failed", clientId: { in: clientIds }, date: { gte: new Date(Date.now() - 30 * 86400000) } } }),
    ])
    : [{} as Awaited<ReturnType<typeof clientFinancials>>, 0];
  const lossClients = Object.values(fin).filter((f) => f.flag === "loss").length;
  const mediaOver = mediaCur.filter((b) => b.approved > 0 && b.spent > b.approved).length;

  // money figures
  const sum = (rs: { total: number; currency: string }[]) => rs.reduce((s, r) => s + ils(r), 0);
  const inApproval = openReqs.filter((r) => IN_APPROVAL.includes(r.status));
  const ready = openReqs.filter((r) => READY.includes(r.status));
  const overdue = openReqs.filter((r) => DUE.includes(r.status) && r.dueDate && r.dueDate < now);
  const myStepsTotal = mySteps.reduce((s, x) => s + ils(x.request), 0);
  const nReq = (n: number) => L(...plural(n, "דרישה אחת", "{n} דרישות", "1 request", "{n} requests"));
  // the rows shown under "awaiting your approval" carry the same live checks as /approvals (not the flags frozen at submission)
  const topReqs = mySteps.slice(0, 5).map((s) => s.request);
  const [live, topEx] = await Promise.all([
    validateMany(topReqs),
    topReqs.length ? db.exception.findMany({ where: { organizationId: O, status: "open", OR: [{ requestId: { in: topReqs.map((r) => r.id) } }, { supplierId: { in: topReqs.map((r) => r.supplierId) }, requestId: null }] }, select: { type: true, number: true, requestId: true, supplierId: true } }) : Promise.resolve([]),
  ]);

  type Tile = { key: string; label: string; value: React.ReactNode; sub?: string; tone?: "bad" | "warn" | "ok"; href?: string };
  const T = {
    mine: { key: "mine", label: L("ממתין לאישורך", "Awaiting your approval"), value: mySteps.length, sub: mySteps.length ? money(myStepsTotal) : L("אין דרישות בתור שלך", "Nothing in your queue"), tone: mySteps.length ? "warn" : undefined, href: "/approvals" } as Tile,
    ready: { key: "ready", label: L("מוכן לתשלום", "Ready to pay"), value: money(sum(ready)), sub: nReq(ready.length), href: finance ? "/finance" : "/payments" } as Tile,
    myEx: { key: "myEx", label: L("חריגות שלי", "My exceptions"), value: myEx.length, sub: myEx.length ? L(...plural(exSorted.filter((e) => e.severity === "high").length, "אחת בחומרה גבוהה", "{n} בחומרה גבוהה", "1 high severity", "{n} high severity")) : L("אין חריגות להחלטתך", "None for you to decide"), tone: myEx.some((e) => e.severity === "high") ? "bad" : undefined, href: "/exceptions" } as Tile,
    overdue: { key: "overdue", label: L("באיחור", "Overdue"), value: overdue.length, sub: overdue.length ? money(sum(overdue)) : L("אין תשלומים באיחור", "Nothing overdue"), tone: overdue.length ? "bad" : undefined, href: "/payments?view=overdue" } as Tile,
    inApproval: { key: "inApproval", label: L("בתהליך אישור (כל הארגון)", "In approval (whole organization)"), value: money(sum(inApproval)), sub: nReq(inApproval.length), href: "/payments?view=pending" } as Tile,
    flow: { key: "flow", label: L("תזרים 14 יום", "14-day outflow"), value: money(sum(openReqs.filter((r) => DUE.includes(r.status) && r.dueDate && r.dueDate <= in14))), href: canView(ctx, "analytics") ? "/calendar" : undefined } as Tile,
    openAll: { key: "openAll", label: L("סה״כ פתוח לספקים", "Total open to suppliers"), value: money(sum(openReqs)), sub: L(`מתוכו באיחור ${money(sum(overdue))}`, `of which overdue ${money(sum(overdue))}`), tone: overdue.length ? "warn" : undefined, href: "/payments" } as Tile,
    campaigns: { key: "campaigns", label: L("קמפיינים ללא לקוח", "Campaigns without a client"), value: unassigned, sub: unassigned ? L("לשיוך בחיבורי פרסום", "Assign in Ad connections") : L("הכל משויך", "All assigned"), tone: unassigned ? "warn" : undefined, href: "/ads?f=unassigned" } as Tile,
    mediaOver: { key: "mediaOver", label: L("חריגה מתקציב מדיה", "Media budget overrun"), value: mediaOver, sub: monthLabel(cur, locale), tone: mediaOver ? "bad" : undefined, href: "/media-budgets" } as Tile,
    loss: { key: "loss", label: L("לקוחות בהפסד", "Loss-making clients"), value: lossClients, sub: monthLabel(cur, locale), tone: lossClients ? "bad" : undefined, href: "/clients" } as Tile,
    failed: { key: "failed", label: L("חיובים שנכשלו", "Failed charges"), value: failedCharges, sub: L("30 הימים האחרונים", "Last 30 days"), tone: failedCharges ? "bad" : undefined, href: "/clients" } as Tile,
  };
  const tiles: Tile[] = isClientMgr
    ? [canView(ctx, "media") && T.campaigns, media && T.mediaOver, sees(ctx, "profit") && T.loss, T.failed].filter(Boolean) as Tile[]
    : !payments ? []
    : approver ? [T.mine, T.ready, exTypes.length > 0 && T.myEx, T.overdue, isExec && T.openAll].filter(Boolean) as Tile[]
    : finance ? [T.ready, T.inApproval, exTypes.length > 0 && T.myEx, T.overdue].filter(Boolean) as Tile[]
    : [T.inApproval, T.ready, T.flow, T.overdue];
  const paymentsBelow = ctx.role === "vendor" || ctx.role === "legal"; // their own work comes first, payment figures below

  // ── "ממתין לך": every row opens its action ──
  type Row = { key: string; href: string; title: React.ReactNode; meta: React.ReactNode; side?: React.ReactNode; action: string; avatar?: string };
  type Section = { key: string; title: string; total: number; all?: { href: string; label: string }; rows: Row[] };
  const sections: Section[] = [];
  if (mySteps.length) sections.push({
    key: "approvals", title: L("דרישות ממתינות לאישורך", "Requests awaiting your approval"), total: mySteps.length, all: { href: "/approvals", label: L("לכל התור", "Full queue") },
    rows: mySteps.slice(0, 5).map((s) => {
      const r = s.request;
      const checks = liveFlags(parseFlags(r.flags), live.get(r.id) ?? []);
      // as on /approvals: blocking checks, then open exceptions on the request or its supplier, then warnings
      const exs = topEx.filter((e) => e.requestId === r.id || (!e.requestId && e.supplierId === r.supplierId))
        .map((e) => ({ severity: "block" as const, he: `חריגה פתוחה: ${pair(EXCEPTION_TYPES, e.type, "he")} · ${e.number}`, en: `Open exception: ${pair(EXCEPTION_TYPES, e.type, "en")} · ${e.number}` }));
      const flags = [...checks.filter((x) => x.severity === "block"), ...exs, ...checks.filter((x) => x.severity !== "block")];
      const late = !!(s.slaDueAt && s.slaDueAt < now);
      const f = flags[0];
      return {
        key: s.id, href: `/payments/${r.id}`, avatar: r.supplier.name, action: L("לאישור", "Review"),
        title: (
          <span className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
            <bdi className="max-w-full truncate font-medium">{r.supplier.name}</bdi>
            {f && <span className={`pill ${f.severity === "block" ? "pill-bad" : "pill-warn"} min-w-0 max-w-full`} title={flags.length > 1 ? flags.map((x) => (locale === "en" ? x.en : x.he)).join(" · ") : undefined}><i className={`dot ${f.severity === "block" ? "dot-cross" : "dot-hollow"}`} /><span className="truncate">{locale === "en" ? f.en : f.he}</span>{flags.length > 1 && <span className="num shrink-0 opacity-70">+{flags.length - 1}</span>}</span>}
          </span>
        ),
        meta: <><span className="ltr">{r.number}</span> · {L("חשבונית", "Invoice")} <span className="ltr">{r.invoiceNumber}</span> · {ago(r.submittedAt, locale)}{late && s.slaDueAt && <span className="text-bad-ink"> · {L(...plural(Math.max(1, daysBetween(s.slaDueAt, now)), "באיחור של יום מיעד האישור", "באיחור של {n} ימים מיעד האישור", "1 day past the approval target", "{n} days past the approval target"))}</span>}</>,
        side: <span className="num font-medium">{money(r.total, r.currency)}</span>,
      };
    }),
  });
  // finance: what is approved and waiting to be paid, one row into the payment desk
  const payable = can(ctx, "pay") && finance ? ready.filter((r) => r.kind === "invoice") : [];
  if (payable.length) sections.push({
    key: "pay", title: L("תשלומים לביצוע", "Payments to make"), total: payable.length,
    rows: [{ key: "ready", href: "/finance", action: L("לביצוע", "Pay"),
      title: <span className="font-medium">{L("מוכן לתשלום", "Ready to pay")}</span>,
      meta: nReq(payable.length),
      side: <span className="num font-medium">{money(sum(payable))}</span> }],
  });
  if (exSorted.length) sections.push({
    key: "exceptions", title: L("חריגות להחלטתך", "Exceptions for you to decide"), total: exSorted.length, all: { href: "/exceptions", label: L("למרכז החריגות", "Exception center") },
    rows: exSorted.slice(0, 4).map((e) => ({
      key: e.id, href: `/exceptions/${e.id}`, action: e.type === "bank_change" ? L("לאימות", "Verify") : L("להחלטה", "Decide"),
      title: <span className="flex min-w-0 items-center gap-2"><span className={`dot shrink-0 ${e.severity === "high" ? "dot-cross text-bad" : e.severity === "medium" ? "dot-hollow text-warn" : "dot-hollow text-ink-3"}`} /><span className="truncate">{locale === "en" ? <>{pair(EXCEPTION_TYPES, e.type, "en")}{e.supplier && <> · <bdi>{e.supplier.name}</bdi></>}</> : e.title}</span></span>,
      meta: <>{label(SEVERITY, e.severity, locale)}{e.supplier ? <> · <bdi>{e.supplier.name}</bdi></> : ""} · {ago(e.createdAt, locale)}</>,
      side: e.amount != null ? <span className="num text-ink-2">{money(e.amount, e.currency)}</span> : undefined,
    })),
  });
  if (myContracts.length) sections.push({
    key: "contracts", title: L("חוזים ממתינים לחתימתך", "Contracts awaiting your signature"), total: myContracts.length, all: { href: "/contracts", label: L("לכל החוזים", "All contracts") },
    rows: myContracts.slice(0, 4).map((c) => ({
      key: c.id, href: `/contracts/${c.id}`, avatar: c.supplier, action: L("לחתימה", "Sign"),
      title: <span className="block truncate font-medium"><bdi>{c.supplier}</bdi> · {c.title}</span>,
      meta: <><span className="ltr">{c.number}</span> · <span className={c.days > 7 ? "text-bad-ink" : ""}>{c.days === 0 ? L("ממתין מהיום", "waiting since today") : L(...plural(c.days, "ממתין יום אחד", "ממתין {n} ימים", "waiting 1 day", "waiting {n} days"))}</span></>,
    })),
  });
  if (reviewSorted.length) sections.push({
    key: "suppliers", title: L("ספקים ממתינים לאישור הקליטה", "Suppliers awaiting onboarding approval"), total: reviewSorted.length, all: { href: "/suppliers", label: L("לכל הספקים", "All suppliers") },
    rows: reviewSorted.slice(0, 4).map((s) => ({
      key: s.id, href: `/suppliers/${s.id}`, avatar: s.name, action: L("לבדיקה ואישור", "Review"),
      title: <bdi className="block truncate font-medium">{s.name}</bdi>,
      meta: <><span className="ltr">{s.number}</span> · {L("סיים את הקליטה", "finished onboarding")} {ago(s.updatedAt, locale)}{s.ownerId === ctx.user.id ? ` · ${L("באחריותך", "yours")}` : ""}</>,
    })),
  });
  if (pendingDocs.length) sections.push({
    key: "docs", title: L("מסמכים ממתינים לבדיקה", "Documents awaiting review"), total: pendingDocs.length,
    rows: pendingDocs.slice(0, 4).map((d) => ({
      key: d.id, href: `/suppliers/${d.supplier!.id}?tab=documents`, avatar: d.supplier!.name, action: L("לבדיקה", "Review"),
      title: <bdi className="block truncate font-medium">{d.supplier!.name}</bdi>,
      meta: <>{pair(DOC_TYPES, d.type, locale)} · {L("הועלה", "uploaded")} {ago(d.createdAt, locale)}</>,
    })),
  });
  if (gaps.length) sections.push({
    key: "gaps", title: L("ספקים עם מסמכי חובה חסרים", "Suppliers missing required documents"), total: gaps.length, all: { href: "/documents?view=missing", label: L("לכל החוסרים", "All gaps") },
    rows: gaps.slice(0, 4).map((s) => ({
      key: s.id, href: `/suppliers/${s.id}?tab=documents`, avatar: s.name, action: L("לבקשת מסמך", "Request"),
      title: <bdi className="block truncate font-medium">{s.name}</bdi>,
      meta: <>{L("חסר", "Missing")}: {s.missing.map((t) => pair(DOC_TYPES, t, locale)).join(", ")}</>,
    })),
  });
  if (unassigned > 0) sections.push({
    key: "campaigns", title: L("קמפיינים לשיוך", "Campaigns to assign"), total: unassigned,
    rows: [{ key: "camp", href: "/ads?f=unassigned", action: L("לשיוך", "Assign"), title: <span className="font-medium">{L(...plural(unassigned, "קמפיין אחד ללא לקוח", "{n} קמפיינים ללא לקוח", "1 campaign without a client", "{n} campaigns without a client"))}</span>, meta: L("ההוצאה שלהם לא נספרת בתקציבי המדיה עד לשיוך", "Their spend isn't counted in media budgets until assigned") }],
  });
  const taskCount = sections.reduce((s, x) => s + x.total, 0);

  // ── charts and cards below (empty ones are not shown) ──
  const spendByMonth = months.map((m) => paidReqs.filter((r) => r.paidAt && ym(r.paidAt) === m).reduce((s, r) => s + ils(r), 0));
  const ytd = paidReqs.filter((r) => r.paidAt && r.paidAt.getFullYear() === now.getFullYear()).reduce((s, r) => s + ils(r), 0);
  const byCat: Record<string, number> = {};
  paidReqs.filter((r) => r.paidAt && Date.now() - r.paidAt.getTime() < 90 * 86400000).forEach((r) => { const k = catLabel(r.supplier.category, locale); byCat[k] = (byCat[k] ?? 0) + ils(r); });
  const sla = showTimes ? await (async () => {
    const decided = await db.approvalStep.findMany({ where: { decision: "approved", decidedAt: { gte: new Date(Date.now() - 60 * 86400000) }, request: { organizationId: O } }, select: { kind: true, decidedAt: true, request: { select: { submittedAt: true } } } });
    return ["manager", "finance", "cfo"].map((k) => {
      const xs = decided.filter((d) => d.kind === k && d.request.submittedAt && d.decidedAt).map((d) => Math.max(0, (d.decidedAt!.getTime() - d.request.submittedAt!.getTime()) / 86400000));
      return { k, avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, n: xs.length };
    });
  })() : [];
  const inVsOut = clientsView && sees(ctx, "profit") && payments;
  const [revenue, activeClients] = inVsOut ? await Promise.all([
    db.cardcomTransaction.aggregate({ where: { organizationId: O, status: "ok", date: { gte: monthStart } }, _sum: { amount: true } }).then((x) => x._sum.amount ?? 0),
    db.client.count({ where: { organizationId: O, status: { not: "inactive" } } }),
  ]) : [0, 0];
  const mediaApproved = mediaCur.reduce((s, b) => s + b.approved, 0), mediaSpent = mediaCur.reduce((s, b) => s + b.spent, 0);
  const hour = now.getHours();
  const greet = hour < 12 ? L("בוקר טוב", "Good morning") : hour < 18 ? L("צהריים טובים", "Good afternoon") : L("ערב טוב", "Good evening");

  const tileRow = tiles.length > 0 && (
    <div className="flex flex-wrap gap-3">
      {tiles.map((t) => <div key={t.key} className="min-w-0 flex-[1_1_160px]"><Kpi label={t.label} value={t.value} sub={t.sub} tone={t.tone} href={t.href} /></div>)}
    </div>
  );

  const waiting = (
    <Card title={L("ממתין לך", "Waiting for you")} subtitle={taskCount ? L(...plural(taskCount, "משימה אחת", "{n} משימות", "1 task", "{n} tasks")) : undefined} pad={false}>
      {sections.length === 0 ? (
        <Empty tone="positive" title={L("אין משימות שלך היום", "No tasks for you today")}
          body={approver && approvedToday > 0 ? L(...plural(approvedToday, "אישרת היום דרישה אחת. משימה חדשה תופיע כאן מיד.", "אישרת היום {n} דרישות. משימה חדשה תופיע כאן מיד.", "You approved 1 request today. A new task will show up here right away.", "You approved {n} requests today. A new task will show up here right away.")) : L("כשמשהו ידרוש את הטיפול שלך הוא יופיע כאן.", "Anything that needs you will show up here.")} />
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {sections.map((sec) => (
            <section key={sec.key} aria-label={sec.title}>
              <div className="flex items-center gap-3 px-5 pb-1 pt-3">
                <h4 className="flex-1 text-[12.5px] font-medium text-ink-2">{sec.title} <span className="num text-ink-3">· {sec.total}</span></h4>
                {sec.all && sec.total > sec.rows.length && <Link href={sec.all.href} className="text-[12.5px] text-accent hover:underline">{sec.all.label}</Link>}
              </div>
              {sec.rows.map((r, i) => (
                // phone: name (and its warning under it) on top, amount and the action button on a line of their own
                <Link key={r.key} href={r.href} className="group flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5 hover:bg-fill/60 sm:flex-nowrap">
                  {r.avatar ? <span aria-hidden><Avatar name={r.avatar} tone={i} /></span> : null}
                  <div className="min-w-0 flex-1">
                    <div className="min-w-0 text-[13.5px]">{r.title}</div>
                    <div className="line-clamp-2 text-[12.5px] text-ink-3 sm:line-clamp-none sm:truncate">{r.meta}</div>
                  </div>
                  <div className={`flex w-full items-center gap-3 sm:w-auto sm:shrink-0 ${r.avatar ? "ps-11 sm:ps-0" : ""}`}>
                    {r.side && <div className="min-w-0">{r.side}</div>}
                    <span className="btn btn-sm ms-auto shrink-0 sm:ms-0">{r.action}</span>
                  </div>
                </Link>
              ))}
            </section>
          ))}
        </div>
      )}
    </Card>
  );

  const box = "min-w-0 flex-[1_1_380px]";
  const charts = payments && !isClientMgr && paidReqs.length > 0 && (
    <div className="flex flex-wrap gap-4">
      <div className="min-w-0 flex-[1.6_1_420px]">
        <Card title={L("הוצאה על ספקים", "Supplier spend")} subtitle={`${L("שולם בפועל לפי חודש", "Actually paid, by month")} · ${L("מתחילת השנה", "Year to date")} ${money(ytd)}`}>
          <Bars labels={months.map((m) => monthLabel(m, locale).split(" ")[0].slice(0, 3))} series={[{ name: L("שולם", "Paid"), values: spendByMonth, color: "var(--series-1)" }]} unit="ils-compact" highlightLast />
        </Card>
      </div>
      {Object.keys(byCat).length > 0 && (
        <div className={box}>
          <Card title={L("פילוח לפי קטגוריה", "By category")} subtitle={L("90 הימים האחרונים", "Last 90 days")}>
            <Share parts={Object.entries(byCat).map(([label, value]) => ({ label, value }))} unit="ils" otherLabel={L("אחר", "Other")} />
          </Card>
        </div>
      )}
    </div>
  );

  const cards = [
    finance && dueSoon.length > 0 && (
      <div key="outflow" className={box}>
        <Card title={L("תזרים תשלומים", "Payment outflow")} subtitle={L("14 הימים הקרובים", "Next 14 days")} actions={canView(ctx, "analytics") ? <ButtonLink href="/calendar" size="sm" variant="ghost">{L("יומן פיננסי", "Financial calendar")}</ButtonLink> : undefined} pad={false}>
          <ul className="divide-y divide-[var(--line)]">
            {dueSoon.slice(0, 6).map((r) => {
              const d = r.dueDate ? daysBetween(now, r.dueDate) : 0;
              return (
                <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className={`num w-14 text-[12px] ${d < 0 ? "text-bad-ink" : "text-ink-3"}`}>{date(r.dueDate).slice(0, 5)}</span>
                  <Link href={`/payments/${r.id}`} className="min-w-0 flex-1 truncate text-[13px] hover:text-accent">{r.supplier.name}</Link>
                  <StatusPill map={REQUEST_STATUS} value={d < 0 ? "exception" : r.status} locale={locale} />
                  <span className="num text-[13px]">{money(r.total, r.currency)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    ),
    showTimes && sla.some((s) => s.n > 0) && (
      <div key="times" className={box}>
        <Card title={L("מהגשה עד אישור", "From submission to approval")} subtitle={L(`ממוצע 60 יום · יעד אישור ${ctx.org.slaDays} ימים`, `60-day average · approval target ${ctx.org.slaDays} days`)}>
          <ul className="space-y-3">
            {sla.map((s) => {
              const name = { manager: L("אישור מנהל", "Manager approval"), finance: L("אישור צוות הכספים", "Finance approval"), cfo: L("אישור סמנכ״ל כספים", "CFO approval") }[s.k];
              const over = s.avg != null && s.avg > ctx.org.slaDays;
              return (
                <li key={s.k}>
                  <div className="mb-1 flex justify-between text-[13px]"><span className="text-ink-2">{name}</span><span className={`num ${over ? "text-warn-ink" : ""}`}>{s.avg == null ? "—" : `${s.avg.toFixed(1)} ${L("ימים", "days")}`}</span></div>
                  <div className="h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${Math.min(100, ((s.avg ?? 0) / (ctx.org.slaDays * 2)) * 100)}%`, background: over ? "var(--warn)" : "var(--series-1)" }} /></div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    ),
    !isClientMgr && expiring.length > 0 && (
      <div key="expiring" className={box}>
        <Card title={L("מסמכים לקראת פקיעה", "Expiring documents")} actions={<ButtonLink href="/documents" size="sm" variant="ghost">{L("הכל", "All")}</ButtonLink>} pad={false}>
          <ul className="divide-y divide-[var(--line)]">
            {expiring.map((d) => {
              const days = d.validUntil ? daysBetween(now, d.validUntil) : 0;
              return (
                <li key={d.id}>
                  <Link href={d.supplier ? `/suppliers/${d.supplier.id}?tab=documents` : "/documents"} className="flex items-center gap-3 px-5 py-2.5 hover:bg-fill/60">
                    <div className="min-w-0 flex-1"><div className="truncate text-[13px]">{d.supplier?.name}</div><div className="truncate text-[12px] text-ink-3">{docName(d, locale)}</div></div>
                    <Pill tone={days < 0 ? "bad" : "warn"} shape={days < 0 ? "cross" : "hollow"}>{days < 0 ? L(...plural(-days, "פג אתמול", "פג לפני {n} ימים", "expired yesterday", "expired {n} days ago")) : days === 0 ? L("פג היום", "expires today") : L(...plural(days, "עוד יום אחד", "עוד {n} ימים", "in 1 day", "in {n} days"))}</Pill>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    ),
    inVsOut && (
      <div key="inout" className={box}>
        <Card title={L("כניסות מול יציאות", "In vs out")} subtitle={monthLabel(cur, locale)}>
          <div className="grid grid-cols-3 gap-4">
            <div><div className="text-[12px] text-ink-3">{L("נכנס מלקוחות", "From clients")}</div><div className="num mt-1 text-[20px] font-semibold">{money(revenue)}</div><div className="text-[12px] text-ink-3">{L(...plural(activeClients, "לקוח פעיל אחד", "{n} לקוחות פעילים", "1 active client", "{n} active clients"))}</div></div>
            <div><div className="text-[12px] text-ink-3">{L("יצא לספקים", "To suppliers")}</div><div className="num mt-1 text-[20px] font-semibold">{money(spendByMonth[spendByMonth.length - 1])}</div></div>
            <div><div className="text-[12px] text-ink-3">{L("פער", "Gap")}</div><div className={`num mt-1 text-[20px] font-semibold ${revenue - spendByMonth[spendByMonth.length - 1] < 0 ? "text-bad-ink" : "text-ok-ink"}`}>{money(revenue - spendByMonth[spendByMonth.length - 1])}</div></div>
          </div>
          {media && mediaApproved > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <div className="mb-1.5 flex justify-between text-[13px]"><span className="text-ink-2">{L("תקציב מדיה שנוצל · כספי לקוח", "Media budget used · client money")}</span><span className="num">{money(mediaSpent)} / {money(mediaApproved)}</span></div>
              <div className="h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${Math.min(100, (mediaSpent / mediaApproved) * 100)}%`, background: mediaSpent > mediaApproved ? "var(--bad)" : "var(--series-1)" }} /></div>
            </div>
          )}
        </Card>
      </div>
    ),
    auditView && activity.length > 0 && (
      <div key="activity" className={box}>
        <Card title={L("פעילות אחרונה", "Recent activity")} actions={<ButtonLink href="/audit" size="sm" variant="ghost">{L("יומן הביקורת", "Audit log")}</ButtonLink>} pad={false}>
          <ul className="divide-y divide-[var(--line)]">
            {activity.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                <span className="shrink-0 font-medium">{a.actorName}</span>
                <span className="min-w-0 flex-1 truncate text-ink-2">{auditLabel(a.action, locale)}{a.entityLabel ? <> · <span className="ltr">{a.entityLabel}</span></> : null}</span>
                <span className="shrink-0 text-[12px] text-ink-3">{ago(a.createdAt, locale)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    ),
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`${L("לוח בקרה", "Dashboard")} · ${monthLabel(cur, locale)}`}
        title={`${greet}, ${ctx.user.name.split(" ")[0]}`}
        actions={isClientMgr ? <ButtonLink href="/clients" variant="primary">{L("לקוחות", "Clients")}</ButtonLink> : payments ? <ButtonLink href="/payments" variant="primary">{L("כל הדרישות", "All requests")}</ButtonLink> : undefined}
      />
      <WelcomeCard userKey={ctx.user.id} role={ctx.role} />
      {waiting}
      {!paymentsBelow && tileRow}
      {cards.length > 0 && <div className="flex flex-wrap gap-4">{cards}</div>}
      {paymentsBelow && tileRow}
      {charts}
    </div>
  );
}
