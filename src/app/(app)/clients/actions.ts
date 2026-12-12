"use server";
import { hasMediaAccess } from "@/app/(app)/media-budgets/access";
import { headers } from "next/headers";
import { db, j } from "@/lib/db";
import { requireAction } from "@/lib/auth";
import { audit, diff } from "@/lib/audit";
import { run, str, numv, type ActionResult } from "@/lib/action";
import { getI18n } from "@/i18n";
import { ym, money, monthLabel } from "@/lib/format";
import { emitWebhook } from "@/lib/webhooks";
import { syncCardcom } from "@/lib/integrations";
import { FIELD_CATALOG, FIELD_TYPES, FIELD_GROUPS, nextClientNumber, checkClientLoss, isMonthClosed } from "@/lib/clients";

type R = Promise<ActionResult>;

async function loadClient(orgId: string, id: string) {
  const c = await db.client.findFirst({ where: { id, organizationId: orgId } });
  if (!c) throw new Error("client not found");
  return c;
}

export async function createClient(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const name = str(fd, "name");
    const fe: Record<string, string> = {};
    if (!name) fe.name = L("שם הלקוח הוא שדה חובה", "Client name is required");
    const retainer = numv(fd, "retainer"), media = numv(fd, "mediaBudget");
    if (str(fd, "retainer") && (!isFinite(retainer) || retainer < 0)) fe.retainer = L("סכום לא תקין", "Invalid amount");
    if (str(fd, "mediaBudget") && (!isFinite(media) || media < 0)) fe.mediaBudget = L("סכום לא תקין", "Invalid amount");
    const ownerId = str(fd, "ownerId") || null;
    if (ownerId && !(await db.user.findFirst({ where: { id: ownerId, organizationId: O } }))) fe.ownerId = L("משתמש לא נמצא", "User not found");
    const partnerId = str(fd, "partnerId") || null;
    if (partnerId && !(await db.partner.findFirst({ where: { id: partnerId, organizationId: O } }))) fe.partnerId = L("שותף לא נמצא", "Partner not found");
    const cardcomId = str(fd, "cardcomId") || null;
    if (cardcomId && (await db.client.findFirst({ where: { organizationId: O, cardcomId } }))) fe.cardcomId = L("מזהה קארדקום כבר משויך ללקוח אחר", "Cardcom id already belongs to another client");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות המסומנים", "Please fix the highlighted fields") };
    const number = await nextClientNumber(O);
    const values: Record<string, string> = {};
    for (const k of ["legal", "contact", "email", "phone"]) if (str(fd, k)) values[k] = str(fd, k);
    const fee = numv(fd, "fee");
    const c = await db.client.create({
      data: {
        organizationId: O, number, name, status: "active", ownerId, since: new Date(), cardcomId,
        partnerId, partnerDir: partnerId ? str(fd, "partnerDir") || "in" : null,
        feeType: partnerId && isFinite(fee) ? str(fd, "feeType") || "pct" : null, fee: partnerId && isFinite(fee) ? fee : null,
        retainer: isFinite(retainer) ? retainer : 0, mediaBudget: isFinite(media) ? media : 0, currency: str(fd, "currency") || "ILS", values: JSON.stringify(values),
      },
    });
    await db.clientStatusLog.create({ data: { clientId: c.id, status: "active", byName: ctx.user.name } });
    await audit(ctx, { action: "client.created", entityType: "client", entityId: c.id, entityLabel: c.name, after: { number, name, retainer: c.retainer, mediaBudget: c.mediaBudget } });
    await emitWebhook(O, "client.created", { id: c.id, number, name, retainer: c.retainer, media_budget: c.mediaBudget, source: "UI" });
    return { ok: true, message: L(`הלקוח ${number} נוצר · קשרו ספקים כדי לראות רווחיות`, `Client ${number} created · link suppliers to see profitability`), redirect: `/clients/${c.id}` };
  });
}

export async function updateClient(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const c = await loadClient(ctx.org.id, str(fd, "id"));
    const name = str(fd, "name");
    if (!name) return { ok: false, fieldErrors: { name: L("שדה חובה", "Required") } };
    const retainer = numv(fd, "retainer");
    if (!isFinite(retainer) || retainer < 0) return { ok: false, fieldErrors: { retainer: L("סכום לא תקין", "Invalid amount") } };
    const cardcomId = str(fd, "cardcomId") || null;
    if (cardcomId && (await db.client.findFirst({ where: { organizationId: ctx.org.id, cardcomId, id: { not: c.id } } }))) return { ok: false, fieldErrors: { cardcomId: L("מזהה קארדקום כבר משויך ללקוח אחר", "Cardcom id already belongs to another client") } };
    const ownerId = str(fd, "ownerId") || null;
    if (ownerId && !(await db.user.findFirst({ where: { id: ownerId, organizationId: ctx.org.id } }))) return { ok: false, fieldErrors: { ownerId: L("משתמש לא נמצא", "User not found") } };
    const next = { name, retainer, cardcomId, ownerId, currency: str(fd, "currency") || c.currency };
    const d = diff(c as unknown as Record<string, unknown>, next);
    if (!d.changed) return { ok: true, message: L("לא היו שינויים", "No changes") };
    await db.client.update({ where: { id: c.id }, data: next });
    await audit(ctx, { action: "client.updated", entityType: "client", entityId: c.id, entityLabel: name, before: d.before, after: d.after });
    return { ok: true, message: L("פרטי הלקוח עודכנו", "Client details updated") };
  });
}

export async function setClientStatus(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const c = await loadClient(ctx.org.id, str(fd, "id"));
    const status = str(fd, "status");
    if (!["active", "hold", "inactive"].includes(status)) throw new Error("bad status");
    if (status === c.status) return { ok: true };
    await db.client.update({ where: { id: c.id }, data: { status } });
    await db.clientStatusLog.create({ data: { clientId: c.id, status, byName: ctx.user.name } });
    await audit(ctx, { action: "client.status", entityType: "client", entityId: c.id, entityLabel: c.name, before: { status: c.status }, after: { status } });
    return { ok: true, message: L("סטטוס הלקוח עודכן ונרשם בהיסטוריה", "Client status updated and logged") };
  });
}

export async function setPartner(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const c = await loadClient(ctx.org.id, str(fd, "id"));
    const partnerId = str(fd, "partnerId") || null;
    if (partnerId && !(await db.partner.findFirst({ where: { id: partnerId, organizationId: ctx.org.id } }))) throw new Error("partner not found");
    const dir = str(fd, "partnerDir");
    const feeType = str(fd, "feeType") === "fixed" ? "fixed" : "pct";
    const feeS = str(fd, "fee");
    const fee = feeS ? numv(fd, "fee") : null;
    if (fee !== null && (!isFinite(fee) || fee < 0 || (feeType === "pct" && fee > 100))) return { ok: false, fieldErrors: { fee: L("עמלה לא תקינה", "Invalid fee") } };
    const next = partnerId
      ? { partnerId, partnerDir: ["in", "out", "joint"].includes(dir) ? dir : "in", feeType: fee !== null ? feeType : null, fee }
      : { partnerId: null, partnerDir: null, feeType: null, fee: null };
    const d = diff(c as unknown as Record<string, unknown>, next);
    await db.client.update({ where: { id: c.id }, data: next });
    await audit(ctx, { action: "client.partner", entityType: "client", entityId: c.id, entityLabel: c.name, before: d.before, after: d.after });
    return { ok: true, message: partnerId ? L("מקור שיתוף הפעולה נשמר", "Partnership source saved") : L("הלקוח סומן כלקוח ישיר", "Client marked as direct") };
  });
}

export async function addClientField(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const existing = await db.clientField.findMany({ where: { organizationId: O } });
    const catKey = str(fd, "catalog");
    let def: { key: string; label: string; labelEn: string | null; type: string; group: string; options: string | null };
    if (catKey) {
      const f = FIELD_CATALOG.find((x) => x.key === catKey);
      if (!f) throw new Error("unknown catalog field");
      def = { key: f.key, label: f.label, labelEn: f.labelEn, type: f.type, group: f.group, options: f.options ? JSON.stringify(f.options) : null };
    } else {
      const label = str(fd, "label");
      const type = str(fd, "type");
      const group = str(fd, "group");
      const fe: Record<string, string> = {};
      if (!label) fe.label = L("שם השדה הוא חובה", "Field name is required");
      if (!FIELD_TYPES[type]) fe.type = L("סוג לא תקין", "Invalid type");
      if (!FIELD_GROUPS[group]) fe.group = L("קבוצה לא תקינה", "Invalid group");
      const options = str(fd, "options").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
      if (type === "select" && !options.length) fe.options = L("יש להזין לפחות אפשרות אחת", "Enter at least one option");
      if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
      const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field";
      let key = `cf_${base}`.slice(0, 40), i = 2;
      while (existing.some((x) => x.key === key)) key = `cf_${base}_${i++}`;
      def = { key, label, labelEn: str(fd, "labelEn") || null, type, group, options: type === "select" ? JSON.stringify(options) : null };
    }
    if (existing.some((x) => x.key === def.key || x.label === def.label)) return { ok: false, error: L("שדה בשם הזה כבר קיים", "A field with this name already exists") };
    const order = Math.max(0, ...existing.map((x) => x.order)) + 1;
    const f = await db.clientField.create({ data: { organizationId: O, ...def, order } });
    const clientId = str(fd, "clientId");
    const value = str(fd, "value");
    if (clientId && value) {
      const c = await loadClient(O, clientId);
      await db.client.update({ where: { id: c.id }, data: { values: JSON.stringify({ ...j<Record<string, string>>(c.values, {}), [f.key]: value }) } });
    }
    await audit(ctx, { action: "client.field_added", entityType: "client_field", entityId: f.id, entityLabel: f.label, after: def });
    return { ok: true, message: L(`השדה "${f.label}" נוסף וזמין לכל הלקוחות`, `Field "${f.labelEn || f.label}" added for all clients`) };
  });
}

export async function saveClientValues(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const c = await loadClient(ctx.org.id, str(fd, "id"));
    const defs = await db.clientField.findMany({ where: { organizationId: ctx.org.id } });
    const before = j<Record<string, string>>(c.values, {});
    const after = { ...before };
    const fe: Record<string, string> = {};
    for (const d of defs) {
      if (!fd.has(`f_${d.key}`)) continue;
      let v = str(fd, `f_${d.key}`);
      if (d.type === "bool") v = fd.getAll(`f_${d.key}`).includes("on") ? "true" : "false";
      if (v && ["number", "currency", "percent"].includes(d.type)) {
        const n = Number(v.replace(/[₪$%,\s]/g, ""));
        if (!isFinite(n)) { fe[`f_${d.key}`] = L("מספר לא תקין", "Invalid number"); continue; }
        v = String(n);
      }
      if (v && d.type === "email" && !/^\S+@\S+\.\S+$/.test(v)) { fe[`f_${d.key}`] = L("אימייל לא תקין", "Invalid email"); continue; }
      if (v) after[d.key] = v; else delete after[d.key];
    }
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe, error: L("יש לתקן את השדות המסומנים", "Please fix the highlighted fields") };
    const dd = diff(before, after);
    if (!dd.changed && Object.keys(before).length === Object.keys(after).length) return { ok: true, message: L("לא היו שינויים", "No changes") };
    await db.client.update({ where: { id: c.id }, data: { values: JSON.stringify(after) } });
    await audit(ctx, { action: "client.updated", entityType: "client", entityId: c.id, entityLabel: c.name, before: dd.before, after: dd.after });
    return { ok: true, message: L("השדות נשמרו", "Fields saved") };
  });
}

export async function updateMediaBudget(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L, locale } = await getI18n();
    if (!hasMediaAccess(ctx)) return { ok: false, error: L("תקציבי המדיה פתוחים רק למשתמשים המורשים", "Media budgets are open to the authorized users only") };
    const O = ctx.org.id;
    const c = await loadClient(O, str(fd, "id"));
    const amount = numv(fd, "amount");
    if (!isFinite(amount) || amount < 0) return { ok: false, fieldErrors: { amount: L("סכום לא תקין", "Invalid amount") } };
    const scope = str(fd, "scope") === "onward" ? "onward" : "month";
    const note = str(fd, "note") || null;
    const month = ym();
    if (await isMonthClosed(O, month)) return { ok: false, error: L(`החודש ${monthLabel(month, locale)} נסגר בתקציבי המדיה — אי אפשר לשנות אותו`, `${monthLabel(month, locale)} is closed in media budgets and can't be changed`) };
    const row = await db.mediaBudget.findUnique({ where: { clientId_month: { clientId: c.id, month } } });
    const from = row?.approved ?? c.mediaBudget;
    if (row) await db.mediaBudget.update({ where: { id: row.id }, data: { approved: amount, approvedSource: "pm" } });
    else await db.mediaBudget.create({ data: { organizationId: O, clientId: c.id, month, approved: amount, approvedSource: "pm", spentSource: "pending", feePct: Number(j<Record<string, string>>(c.values, {}).mgmtPct) || 0 } });
    if (scope === "onward") {
      await db.client.update({ where: { id: c.id }, data: { mediaBudget: amount } });
      // future months that were already opened and are not closed follow the new budget
      const closed = new Set((await db.mediaMonthClose.findMany({ where: { organizationId: O } })).map((x) => x.month));
      const future = await db.mediaBudget.findMany({ where: { organizationId: O, clientId: c.id, month: { gt: month } } });
      for (const f of future) if (!closed.has(f.month)) await db.mediaBudget.update({ where: { id: f.id }, data: { approved: amount, approvedSource: "pm" } });
    }
    await db.mediaBudgetLog.create({ data: { organizationId: O, clientId: c.id, month, from, to: amount, byName: ctx.user.name, note, scope } });
    await audit(ctx, { action: "media.budget_updated", entityType: "client", entityId: c.id, entityLabel: c.name, before: { approved: from }, after: { approved: amount, scope, note } });
    return { ok: true, message: scope === "onward" ? L(`התקציב עודכן ל־${money(amount)} מהחודש והלאה`, `Budget set to ${money(amount)} from this month onward`) : L(`התקציב לחודש עודכן ל־${money(amount)}`, `This month's budget set to ${money(amount)}`) };
  });
}

export async function linkSupplier(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const c = await loadClient(O, str(fd, "clientId"));
    const fe: Record<string, string> = {};
    const sup = await db.supplier.findFirst({ where: { id: str(fd, "supplierId"), organizationId: O } });
    if (!sup) fe.supplierId = L("יש לבחור ספק", "Choose a supplier");
    const project = str(fd, "project");
    if (!project) fe.project = L("שם פרויקט הוא חובה", "Project name is required");
    const month = str(fd, "month") || ym();
    if (!/^\d{4}-\d{2}$/.test(month)) fe.month = L("חודש לא תקין", "Invalid month");
    const cost = numv(fd, "cost");
    if (!isFinite(cost) || cost <= 0) fe.cost = L("עלות חודשית חייבת להיות גדולה מ־0", "Monthly cost must be above 0");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const b = await db.supplierBudget.create({ data: { organizationId: O, supplierId: sup!.id, clientId: c.id, project, month, budget: cost, status: "open" } });
    await audit(ctx, { action: "client.supplier_linked", entityType: "client", entityId: c.id, entityLabel: c.name, after: { supplier: sup!.name, project, month, budget: cost, budgetId: b.id } });
    const ex = await checkClientLoss(O, c.id, month);
    return { ok: true, message: ex ? L(`הספק קושר · הלקוח בהפסד, נפתחה חריגה ${ex.number}`, `Supplier linked · client now at a loss, exception ${ex.number} opened`) : L(`${sup!.name} קושר ללקוח · העלות נכנסה לחישוב הרווחיות`, `${sup!.name} linked · cost now counts in profitability`) };
  });
}

export async function unlinkSupplier(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const b = await db.supplierBudget.findFirst({ where: { id: str(fd, "budgetId"), organizationId: ctx.org.id, clientId: { not: null } }, include: { supplier: true } });
    if (!b) throw new Error("link not found");
    await db.supplierBudget.update({ where: { id: b.id }, data: { status: "closed" } });
    await audit(ctx, { action: "client.supplier_unlinked", entityType: "client", entityId: b.clientId, entityLabel: b.supplier.name, before: { status: b.status, project: b.project, month: b.month }, after: { status: "closed" } });
    return { ok: true, message: L("הקישור נסגר · התקציב הפרויקטלי נסגר להגשות", "Link closed · the project budget no longer accepts requests") };
  });
}

export async function postClientMessage(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null);
    if (ctx.screens.clients === "none") throw new Error("no access");
    const { L } = await getI18n();
    const c = await loadClient(ctx.org.id, str(fd, "clientId"));
    const text = str(fd, "text");
    if (!text) return { ok: false, fieldErrors: { text: L("ההודעה ריקה", "Message is empty") } };
    await db.message.create({ data: { organizationId: ctx.org.id, entityType: "client", entityId: c.id, channel: "internal", authorName: ctx.user.name, authorUserId: ctx.user.id, text: text.slice(0, 4000) } });
    await audit(ctx, { action: "client.message", entityType: "client", entityId: c.id, entityLabel: c.name });
    return { ok: true, message: L("ההודעה נשמרה בתיק", "Message saved to the file") };
  });
}

export async function saveReminder(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const c = await loadClient(ctx.org.id, str(fd, "clientId"));
    const fe: Record<string, string> = {};
    const label = str(fd, "label");
    if (!label) fe.label = L("תיאור הוא חובה", "Description is required");
    const when = new Date(str(fd, "when"));
    if (isNaN(when.getTime())) fe.when = L("תאריך לא תקין", "Invalid date");
    const amountS = str(fd, "amount");
    const amount = amountS ? numv(fd, "amount") : null;
    if (amount !== null && !isFinite(amount)) fe.amount = L("סכום לא תקין", "Invalid amount");
    if (Object.keys(fe).length) return { ok: false, fieldErrors: fe };
    const data = { label, when, amount, kind: str(fd, "kind") || "future_charge", ownerName: str(fd, "ownerName") || ctx.user.name };
    const id = str(fd, "reminderId");
    if (id) {
      const r = await db.clientReminder.findFirst({ where: { id, organizationId: ctx.org.id, clientId: c.id } });
      if (!r) throw new Error("reminder not found");
      await db.clientReminder.update({ where: { id }, data });
      await audit(ctx, { action: "client.reminder", entityType: "client", entityId: c.id, entityLabel: c.name, before: { label: r.label, when: r.when }, after: data });
      return { ok: true, message: L("התזכורת עודכנה", "Reminder updated") };
    }
    await db.clientReminder.create({ data: { organizationId: ctx.org.id, clientId: c.id, ...data } });
    await audit(ctx, { action: "client.reminder", entityType: "client", entityId: c.id, entityLabel: c.name, after: data });
    return { ok: true, message: L("התזכורת נוספה", "Reminder added") };
  });
}

export async function reminderOp(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const r = await db.clientReminder.findFirst({ where: { id: str(fd, "reminderId"), organizationId: ctx.org.id } });
    if (!r) throw new Error("reminder not found");
    const op = str(fd, "op");
    if (op === "delete") {
      await db.clientReminder.delete({ where: { id: r.id } });
      await audit(ctx, { action: "client.reminder_deleted", entityType: "client", entityId: r.clientId, entityLabel: r.label, before: { label: r.label } });
      return { ok: true, message: L("התזכורת נמחקה", "Reminder deleted") };
    }
    await db.clientReminder.update({ where: { id: r.id }, data: { done: !r.done } });
    await audit(ctx, { action: "client.reminder", entityType: "client", entityId: r.clientId, entityLabel: r.label, before: { done: r.done }, after: { done: !r.done } });
    return { ok: true, message: r.done ? L("התזכורת נפתחה מחדש", "Reminder reopened") : L("סומן כבוצע", "Marked done") };
  });
}

export async function syncCardcomNow(_: ActionResult, _fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireAction(null, "clients");
    const { L } = await getI18n();
    const h = await headers();
    const base = `${h.get("x-forwarded-proto") || "http"}://${h.get("host")}`;
    let r: Awaited<ReturnType<typeof syncCardcom>>;
    try {
      r = await syncCardcom(ctx.org.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const c = (e as { cause?: { code?: string } }).cause?.code;
      return { ok: false, error: L(`הסנכרון מול קארדקום נכשל: ${msg}${c ? " · " + c : ""}`, `Cardcom sync failed: ${msg}${c ? " · " + c : ""}`) };
    }
    if (!r.configured) {
      return { ok: false, error: L(`חיבור API לקארדקום לא הוגדר (CARDCOM_TERMINAL, CARDCOM_API_NAME). עסקאות נקלטות דרך ה־Webhook: ${base}/api/webhooks/cardcom?org=${ctx.org.code}`, `Cardcom API is not configured (CARDCOM_TERMINAL, CARDCOM_API_NAME). Transactions arrive via the webhook: ${base}/api/webhooks/cardcom?org=${ctx.org.code}`) };
    }
    await audit(ctx, { action: "cardcom.sync", entityType: "integration", entityLabel: "Cardcom", after: r });
    return { ok: true, message: L(`סנכרון קארדקום: ${r.added} חדשות · ${r.dup} קיימות · ${r.bad} נדחו`, `Cardcom sync: ${r.added} new · ${r.dup} existing · ${r.bad} rejected`) };
  });
}
