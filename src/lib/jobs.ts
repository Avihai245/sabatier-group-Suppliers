// Scheduled jobs (spec §7/§8/§9). Implemented by the settings/automation module.
// Run daily via POST /api/cron (header x-cron-secret) or manually from Settings → Jobs.
// Every job is idempotent: one-off side effects (reminders, exceptions, digests) are guarded by
// IdempotencyKey markers ("job:<org>:<kind>:<ref>"), so running the jobs twice never duplicates them.
import "server-only";
import crypto from "crypto";
import { db, j } from "./db";
import { notify } from "./notify";
import { sendMail, appUrl, btn, esc } from "./mail";
import { token } from "./auth";
import { audit } from "./audit";
import { nextNumber } from "./numbering";
import { ym } from "./format";
import * as webhooks from "./webhooks";
import { closeSettledExceptions } from "./engine/exceptions";

export type JobReport = { name: string; affected: number; note?: string }[];

const DAY = 86400000;

/** Claim a one-off marker. Returns true the first time only. */
async function once(orgId: string, kind: string, ref: string) {
  const key = `job:${orgId}:${kind}:${ref}`;
  const hit = await db.idempotencyKey.findUnique({ where: { key } });
  if (hit) return false;
  try {
    await db.idempotencyKey.create({ data: { key, response: new Date().toISOString() } });
    return true;
  } catch {
    return false; // concurrent run claimed it
  }
}

/** Exception opened at most once per marker (even after it was closed). */
async function exceptionOnce(orgId: string, marker: string, e: { type: string; severity?: "high" | "medium" | "low"; title: string; detail?: string; titleEn?: string; detailEn?: string; supplierId?: string | null; requestId?: string | null; amount?: number | null; currency?: string }) {
  if (!(await once(orgId, "exception", marker))) return false;
  const open = await db.exception.findFirst({ where: { organizationId: orgId, type: e.type, status: "open", requestId: e.requestId ?? undefined, supplierId: e.supplierId ?? undefined, title: e.title } });
  if (open) return false;
  const owner = await db.user.findFirst({ where: { organizationId: orgId, role: "finmgr", status: "active" }, orderBy: { createdAt: "asc" } });
  const ex = await db.exception.create({
    data: {
      organizationId: orgId, number: await nextNumber(orgId, "EXC"), type: e.type, severity: e.severity ?? "medium", title: e.title, detail: e.detail,
      supplierId: e.supplierId ?? null, requestId: e.requestId ?? null, amount: e.amount ?? null, currency: e.currency ?? "ILS", ownerId: owner?.id ?? null,
    },
  });
  await notify([owner?.id], { kind: "exception", title: `חריגה חדשה · ${ex.title}`, titleEn: `New exception · ${e.titleEn ?? ex.title}`, body: e.detail ?? "", bodyEn: e.detailEn, link: `/exceptions/${ex.id}` });
  await audit(null, { orgId, action: "exception.opened", entityType: "Exception", entityId: ex.id, entityLabel: ex.number, after: { type: ex.type, title: ex.title }, source: "system", actorName: "system" });
  return true;
}

const NEXT_ROLE: Record<string, string> = { dept: "finmgr", legal: "finmgr", finmgr: "cfo", cfo: "ceo" };

// (a) SLA reminders and escalation ────────────────────────────────────────────
async function slaJob(orgId: string, slaDays: number) {
  const now = new Date();
  const steps = await db.approvalStep.findMany({
    where: { decision: "pending", slaDueAt: { lt: now }, request: { organizationId: orgId, status: { in: ["manager", "finance", "submitted", "review"] } } },
    include: { request: { include: { supplier: true } } },
  });
  let reminded = 0, escalated = 0;
  for (const s of steps) {
    // only the current (first pending) step of the request
    const cur = await db.approvalStep.findFirst({ where: { requestId: s.requestId, decision: "pending" }, orderBy: { order: "asc" } });
    if (cur?.id !== s.id) continue;
    const r = s.request;
    if (s.approverId && (await once(orgId, "sla-reminder", `${s.id}:${s.approverId}`))) {
      const u = await db.user.findUnique({ where: { id: s.approverId } });
      // in-app notification + an explicit email (the SLA reminder is always emailed, digest users get it in the digest)
      await db.notification.create({ data: { userId: s.approverId, kind: "approval", title: `תזכורת: ${r.number} ממתינה לאישורך מעבר ליעד · Past the approval deadline`, body: `${r.supplier.name} · ${r.total.toLocaleString("en-US")} ${r.currency}`, link: `/payments/${r.id}` } });
      if (u && !u.digest) {
        await sendMail(orgId, u.email, `תזכורת: עבר יעד האישור · ${r.number}`, `<p>${esc(r.supplier.name)} · ${esc(r.invoiceNumber)} · ${r.total.toLocaleString("en-US")} ${r.currency}</p><p>הדרישה ממתינה לאישורך מעבר לזמן היעד · This request is waiting for your approval past its SLA.</p>${s.emailToken ? btn(appUrl(`/approve/${s.emailToken}`), "צפייה ואישור · Review & approve") : btn(appUrl(`/payments/${r.id}`), "פתיחה · Open")}`, "sla-reminder");
      }
      reminded++;
    }
    // escalate when waiting more than 2× SLA (slaDueAt + one more SLA period)
    const overdueBy = now.getTime() - (s.slaDueAt?.getTime() ?? now.getTime());
    if (!s.escalated && overdueBy > slaDays * DAY) {
      const from = s.approverId ? await db.user.findUnique({ where: { id: s.approverId } }) : null;
      let to = null as Awaited<ReturnType<typeof db.user.findFirst>>;
      if (from?.delegateId) {
        const d = await db.user.findUnique({ where: { id: from.delegateId } });
        if (d && d.status === "active" && d.organizationId === orgId && !(d.awayUntil && d.awayUntil > now)) to = d;
      }
      let nextRole = NEXT_ROLE[s.approverRole] ?? "admin";
      while (!to && nextRole) {
        to = await db.user.findFirst({ where: { organizationId: orgId, role: nextRole, status: "active", id: { not: s.approverId ?? undefined } }, orderBy: { createdAt: "asc" } });
        if (!to) nextRole = NEXT_ROLE[nextRole] ?? (nextRole === "admin" ? "" : "admin");
      }
      await db.approvalStep.update({
        where: { id: s.id },
        // a fresh e-mail token: the link already sent to the previous approver stops working the moment the step is reassigned
        data: { escalated: true, emailToken: token(18), approverId: to?.id ?? s.approverId, approverName: to?.name ?? s.approverName, slaDueAt: new Date(now.getTime() + slaDays * DAY), reason: `${s.reason ?? ""} · escalated${from ? `:${from.name}` : ""}`.replace(/^ · /, "") },
      });
      if (to) await notify([to.id], { kind: "approval", title: `הסלמה: ${r.number} הועברה אליך`, titleEn: `Escalated: ${r.number} was reassigned to you`, body: `${r.supplier.name} · ${from ? `${from.name} ` : ""}לא אישר/ה בזמן`, bodyEn: `${r.supplier.name} · ${from ? `${from.name} ` : ""}did not approve in time`, link: `/payments/${r.id}` });
      await exceptionOnce(orgId, `sla:${s.id}`, { type: "sla", severity: "medium", title: `חריגה מיעד האישור · ${r.number}`, titleEn: `Approval deadline missed · ${r.number}`, detail: `${r.supplier.name} · ממתינה מעל פי 2 מזמן היעד אצל ${from?.name ?? "—"} · הועברה ל${to?.name ?? "—"}`, detailEn: `${r.supplier.name} · waiting more than twice the target time with ${from?.name ?? "?"} · reassigned to ${to?.name ?? "?"}`, supplierId: r.supplierId, requestId: r.id, amount: r.total, currency: r.currency });
      await audit(null, { orgId, action: "approval.escalated", entityType: "PaymentRequest", entityId: r.id, entityLabel: r.number, before: { approver: from?.name ?? null }, after: { approver: to?.name ?? null, step: s.kind }, source: "system", actorName: "system" });
      escalated++;
    }
  }
  return { name: "sla", affected: reminded + escalated, note: `reminders ${reminded} · escalated ${escalated}` };
}

// (b) Document expiry ──────────────────────────────────────────────────────────
async function documentsJob(orgId: string) {
  const now = new Date(), soon = new Date(now.getTime() + 30 * DAY);
  const docs = await db.document.findMany({ where: { organizationId: orgId, validUntil: { not: null }, status: { in: ["valid", "expiring", "expired"] } }, include: { supplier: true } });
  let changed = 0, notified = 0;
  for (const d of docs) {
    const want = d.validUntil! < now ? "expired" : d.validUntil! <= soon ? "expiring" : "valid";
    if (want === d.status) continue;
    await db.document.update({ where: { id: d.id }, data: { status: want } });
    changed++;
    if (want === "valid" || !d.required || !d.supplier) continue;
    if (!(await once(orgId, `doc-${want}`, `${d.id}:${d.validUntil!.toISOString().slice(0, 10)}`))) continue;
    const s = d.supplier;
    const until = d.validUntil!.toLocaleDateString("en-GB");
    const subj = want === "expired" ? `מסמך פג תוקף · ${d.name}` : `מסמך יפוג בקרוב · ${d.name}`;
    const subjEn = want === "expired" ? `Document expired · ${d.name}` : `Document expiring soon · ${d.name}`;
    if (s.email && ["active", "hold", "missing", "review", "signature"].includes(s.status)) {
      await sendMail(orgId, s.email, subj, `<p>${esc(s.name)}: ${want === "expired" ? "תוקף המסמך פג ב" : "תוקף המסמך יפוג ב"}־${until}. נא להעלות מסמך מעודכן דרך פורטל הספקים.</p><p>${esc(d.name)} · ${want === "expired" ? "expired on" : "expires on"} ${until}. Please upload an updated document in the supplier portal.</p>${btn(appUrl("/portal"), "לפורטל הספקים · Supplier portal")}`, "doc-expiry");
    }
    await notify([s.ownerId], { kind: "doc", title: `${subj} · ${s.name}`, titleEn: `${subjEn} · ${s.name}`, body: `${until}`, link: `/suppliers/${s.id}` });
    notified++;
  }
  return { name: "documents", affected: changed, note: `status changed ${changed} · notified ${notified}` };
}

// (c) Receipts after payment ─────────────────────────────────────────────────
const RECEIPT_DAYS = [3, 7, 14];
async function receiptsJob(orgId: string) {
  const now = new Date();
  const pays = await db.payment.findMany({ where: { organizationId: orgId, status: "paid", receiptStatus: "missing", paidAt: { not: null } }, include: { request: { include: { supplier: true } } } });
  let sent = 0, escalated = 0;
  for (const p of pays) {
    const age = (now.getTime() - p.paidAt!.getTime()) / DAY;
    const n = p.receiptReminders;
    if (n < RECEIPT_DAYS.length && age >= RECEIPT_DAYS[n]) {
      if (await once(orgId, "receipt-reminder", `${p.id}:${n + 1}`)) {
        const s = p.request.supplier;
        let dr = await db.documentRequest.findFirst({ where: { organizationId: orgId, paymentId: p.id, status: "pending" } });
        if (!dr) dr = await db.documentRequest.create({ data: { organizationId: orgId, supplierId: s.id, type: "tax_invoice_receipt", period: ym(p.paidAt!), paymentId: p.id, token: token(18), note: p.request.number } });
        await db.documentRequest.update({ where: { id: dr.id }, data: { reminders: { increment: 1 }, lastReminderAt: now } });
        if (s.email) {
          await sendMail(orgId, s.email, `תזכורת: חסרה קבלה לתשלום ${p.number} · Receipt reminder`, `<p>${esc(s.name)}, שילמנו ${p.amount.toLocaleString("en-US")} ${p.currency} בתאריך ${p.paidAt!.toLocaleDateString("en-GB")} (${p.request.number}). נא להעלות חשבונית מס / קבלה.</p><p>We paid ${p.amount.toLocaleString("en-US")} ${p.currency} on ${p.paidAt!.toLocaleDateString("en-GB")}. Please upload the tax invoice / receipt.</p>${btn(appUrl(`/upload/${dr.token}`), "העלאת קבלה · Upload receipt")}`, "receipt-reminder");
        }
        const next = RECEIPT_DAYS[n + 1];
        await db.payment.update({ where: { id: p.id }, data: { receiptReminders: n + 1, receiptNextAt: next ? new Date(p.paidAt!.getTime() + next * DAY) : null } });
        sent++;
      }
    } else if (n < RECEIPT_DAYS.length && !p.receiptNextAt) {
      await db.payment.update({ where: { id: p.id }, data: { receiptNextAt: new Date(p.paidAt!.getTime() + RECEIPT_DAYS[n] * DAY) } });
    }
    // escalation: the run after the 3rd reminder (reminders were already exhausted when this run started)
    if (n >= RECEIPT_DAYS.length) {
      if (await exceptionOnce(orgId, `receipt:${p.id}`, { type: "missing_doc", severity: "medium", title: `קבלה חסרה אחרי 3 תזכורות · ${p.number}`, titleEn: `Receipt missing after 3 reminders · ${p.number}`, detail: `${p.request.supplier.name} · ${p.request.number} · ${p.amount.toLocaleString("en-US")} ${p.currency}`, supplierId: p.request.supplierId, requestId: p.requestId, amount: p.amount, currency: p.currency })) escalated++;
    }
  }
  return { name: "receipts", affected: sent + escalated, note: `reminders ${sent} · exceptions ${escalated}` };
}

// (d) Supplier invitations ────────────────────────────────────────────────────
async function invitationsJob(orgId: string) {
  const now = new Date();
  const invs = await db.invitation.findMany({ where: { organizationId: orgId, status: { in: ["sent", "opened"] } }, include: { supplier: true } });
  let reminded = 0, expired = 0;
  for (const i of invs) {
    if (i.expiresAt && i.expiresAt < now) {
      await db.invitation.update({ where: { id: i.id }, data: { status: "expired" } });
      if (i.supplier && ["invited", "onboarding", "missing"].includes(i.supplier.status)) {
        await db.supplier.update({ where: { id: i.supplier.id }, data: { status: "expired", statusNote: "ההזמנה פגה · Invitation expired" } });
      }
      await notify([i.sentById, i.ownerId], { kind: "system", title: `הזמנת ספק פגה · ${i.name ?? i.email}`, titleEn: `Supplier invitation expired · ${i.name ?? i.email}`, body: i.code, link: i.supplierId ? `/suppliers/${i.supplierId}` : "/suppliers" });
      await audit(null, { orgId, action: "invitation.expired", entityType: "Invitation", entityId: i.id, entityLabel: i.code, before: { status: i.status }, after: { status: "expired" }, source: "system", actorName: "system" });
      expired++;
      continue;
    }
    const age = (now.getTime() - i.createdAt.getTime()) / DAY;
    const due = i.remindersSent === 0 && age >= 3 ? 1 : i.remindersSent === 1 && age >= 7 ? 2 : 0;
    if (!due || !(await once(orgId, "invite-reminder", `${i.id}:${due}`))) continue;
    await sendMail(orgId, i.email, `תזכורת: השלמת הקליטה כספק · Reminder to complete onboarding`, `<p>${esc(i.name ?? "")} — טרם הושלם טופס הקליטה. אפשר להמשיך מהמקום שבו עצרתם.</p><p>Your supplier onboarding is not complete yet — you can continue where you left off.</p>${btn(appUrl(`/onboard/${i.token}`), "המשך מילוי · Continue")}${i.expiresAt ? `<p>הקישור בתוקף עד ${i.expiresAt.toLocaleDateString("en-GB")} · Link valid until ${i.expiresAt.toLocaleDateString("en-GB")}</p>` : ""}`, "invite-reminder");
    await db.invitation.update({ where: { id: i.id }, data: { remindersSent: due } });
    reminded++;
  }
  return { name: "invitations", affected: reminded + expired, note: `reminders ${reminded} · expired ${expired}` };
}

// (e) Recurring commitments without a request this month ─────────────────────
async function recurringJob(orgId: string) {
  const now = new Date(), month = ym(now);
  const list = await db.recurringCommitment.findMany({ where: { organizationId: orgId, active: true }, include: { supplier: true } });
  let gaps = 0;
  for (const c of list) {
    if (c.startMonth > month || (c.endMonth && c.endMonth < month)) continue;
    if (now.getDate() <= c.dayOfMonth + 5) continue;
    const has = await db.paymentRequest.count({ where: { organizationId: orgId, supplierId: c.supplierId, billingMonth: month, status: { notIn: ["cancelled", "rejected"] } } });
    if (has) continue;
    if (await exceptionOnce(orgId, `recurring:${c.id}:${month}`, { type: "other", severity: "low", title: `פער בהתחייבות חוזרת · ${c.name} · ${month}`, titleEn: `Recurring commitment gap · ${c.name} · ${month}`, detail: `${c.supplier.name} · לא הוגשה דרישה לחודש ${month} (יום ${c.dayOfMonth}+5) · recurring gap`, detailEn: `${c.supplier.name} · no request submitted for ${month} (day ${c.dayOfMonth}+5)`, supplierId: c.supplierId, amount: c.amount, currency: c.currency })) gaps++;
  }
  return { name: "recurring", affected: gaps };
}

// (f) Overdue approved / scheduled requests ───────────────────────────────────
async function overdueJob(orgId: string) {
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const reqs = await db.paymentRequest.findMany({ where: { organizationId: orgId, status: { in: ["approved", "scheduled"] }, dueDate: { lt: today } }, include: { supplier: true } });
  let n = 0;
  // first: overdue / approval-deadline exceptions whose request has since been paid, cancelled, rejected or credited
  const closed = await closeSettledExceptions(orgId);
  for (const r of reqs) {
    if (await exceptionOnce(orgId, `overdue:${r.id}`, { type: "overdue", severity: "high", title: `תשלום באיחור · ${r.number}`, titleEn: `Overdue payment · ${r.number}`, detail: `${r.supplier.name} · מועד תשלום ${r.dueDate!.toLocaleDateString("en-GB")}`, detailEn: `${r.supplier.name} · due ${r.dueDate!.toLocaleDateString("en-GB")}`, supplierId: r.supplierId, requestId: r.id, amount: r.total, currency: r.currency })) n++;
  }
  return { name: "overdue", affected: n + closed, note: `opened ${n} · closed automatically ${closed}` };
}

// (g) Contracts renewal / expiry ──────────────────────────────────────────────
async function contractsJob(orgId: string) {
  const now = new Date(), soon = new Date(now.getTime() + 30 * DAY);
  const list = await db.contract.findMany({ where: { organizationId: orgId, status: { in: ["active", "renew"] }, validTo: { not: null } }, include: { supplier: true } });
  let renew = 0, expired = 0;
  for (const c of list) {
    const want = c.validTo! < now ? "expired" : c.validTo! <= soon ? "renew" : c.status;
    if (want === c.status) continue;
    await db.contract.update({ where: { id: c.id }, data: { status: want } });
    await audit(null, { orgId, action: "contract.status", entityType: "Contract", entityId: c.id, entityLabel: c.number, before: { status: c.status }, after: { status: want }, source: "system", actorName: "system" });
    await notify([c.supplier.ownerId, c.createdById], { kind: "contract", title: want === "expired" ? `חוזה פג · ${c.number} · ${c.supplier.name}` : `חוזה לחידוש · ${c.number} · ${c.supplier.name}`, titleEn: want === "expired" ? `Contract expired · ${c.number} · ${c.supplier.name}` : `Contract up for renewal · ${c.number} · ${c.supplier.name}`, body: c.validTo!.toLocaleDateString("en-GB"), link: `/contracts/${c.id}` });
    if (want === "expired") expired++; else renew++;
  }
  return { name: "contracts", affected: renew + expired, note: `renew ${renew} · expired ${expired}` };
}

// (h) Daily digest of unread notifications ────────────────────────────────────
async function digestJob(orgId: string) {
  const users = await db.user.findMany({ where: { organizationId: orgId, status: "active", digest: true } });
  const day = new Date().toISOString().slice(0, 10);
  let n = 0;
  for (const u of users) {
    const unread = await db.notification.findMany({ where: { userId: u.id, read: false }, orderBy: { createdAt: "desc" }, take: 30 });
    if (!unread.length) continue;
    if (!(await once(orgId, "digest", `${u.id}:${day}`))) continue;
    const items = unread.map((x) => `<li style="margin:6px 0">${x.link ? `<a href="${appUrl(x.link)}" style="color:#9cc2e6">${esc(x.title)}</a>` : esc(x.title)}${x.body ? ` <span style="color:#78838f">· ${esc(x.body)}</span>` : ""}</li>`).join("");
    await sendMail(orgId, u.email, `סיכום יומי · ${unread.length} התראות שלא נקראו · Daily digest`, `<ul style="padding-inline-start:18px">${items}</ul>${btn(appUrl("/notifications"), "למרכז ההתראות · Notifications")}`, "digest");
    n++;
  }
  return { name: "digest", affected: n };
}

// (i) Webhook retries (implemented by the integrations module, if present) ────
async function webhooksJob(): Promise<{ name: string; affected: number; note?: string }> {
  const fn = (webhooks as unknown as Record<string, unknown>).retryDueWebhooks;
  if (typeof fn !== "function") return { name: "webhooks", affected: 0, note: "retryDueWebhooks not available" };
  const r = await (fn as () => Promise<unknown>)();
  const affected = typeof r === "number" ? r : r && typeof r === "object" && "retried" in r ? Number((r as { retried: number }).retried) || 0 : 0;
  return { name: "webhooks", affected };
}

// (j) Query-planner statistics (SQLite): ANALYZE what changed, so the planner keeps choosing the right indexes ────
async function optimizeJob(): Promise<{ name: string; affected: number; note?: string }> {
  if (!(process.env.DATABASE_URL ?? "").startsWith("file:")) return { name: "database", affected: 0, note: "not SQLite" };
  await db.$queryRawUnsafe("PRAGMA optimize;");
  return { name: "database", affected: 1, note: "statistics refreshed" };
}

const LEASE_MS = 30 * 60 * 1000;
/** One run at a time per organization: an atomic lease row (expires on its own if a run dies). */
async function takeLease(orgId: string, holder: string) {
  const now = Date.now(), until = now + LEASE_MS;
  const rows = await db.$queryRaw<{ holder: string }[]>`INSERT INTO "JobLease" ("organizationId", "name", "holder", "until") VALUES (${orgId}, 'daily', ${holder}, ${until})
    ON CONFLICT ("organizationId", "name") DO UPDATE SET "holder" = excluded."holder", "until" = excluded."until" WHERE "JobLease"."until" < ${now} RETURNING "holder"`;
  return rows.length > 0 && rows[0].holder === holder;
}
async function releaseLease(orgId: string, holder: string) {
  await db.$executeRaw`DELETE FROM "JobLease" WHERE "organizationId" = ${orgId} AND "name" = 'daily' AND "holder" = ${holder}`;
}

/**
 * Run all daily jobs for an org. Each job is isolated: a failure is reported and the others still run. Overlapping
 * calls (two schedulers, a manual run during the nightly one) do not run twice: the second reports "already running".
 */
export async function runDailyJobs(orgId: string): Promise<JobReport> {
  const holder = crypto.randomUUID();
  if (!(await takeLease(orgId, holder))) return [{ name: "lock", affected: 0, note: "already running — skipped" }];
  try {
    return await runJobsLocked(orgId);
  } finally {
    await releaseLease(orgId, holder).catch(() => {});
  }
}

async function runJobsLocked(orgId: string): Promise<JobReport> {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const jobs: [string, () => Promise<{ name: string; affected: number; note?: string }>][] = [
    ["sla", () => slaJob(orgId, org.slaDays || 2)],
    ["documents", () => documentsJob(orgId)],
    ["receipts", () => receiptsJob(orgId)],
    ["invitations", () => invitationsJob(orgId)],
    ["recurring", () => recurringJob(orgId)],
    ["overdue", () => overdueJob(orgId)],
    ["contracts", () => contractsJob(orgId)],
    ["digest", () => digestJob(orgId)],
    ["webhooks", () => webhooksJob()],
    ["database", () => optimizeJob()],
  ];
  const report: JobReport = [];
  for (const [name, fn] of jobs) {
    try {
      report.push(await fn());
    } catch (e) {
      report.push({ name, affected: 0, note: `error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) });
    }
  }
  return report;
}

/** Persist the run in the audit trail (Settings → Jobs shows the last report). */
export async function recordJobRun(orgId: string, report: JobReport, by: { id?: string | null; name: string; source: "UI" | "API" | "system" }) {
  await db.auditEvent.create({
    data: { organizationId: orgId, actorId: by.id ?? null, actorName: by.name, action: "jobs.run", entityType: "Job", entityLabel: "daily", after: JSON.stringify(report), source: by.source },
  });
}

export const parseReport = (s: string | null | undefined) => j<JobReport>(s, []);
