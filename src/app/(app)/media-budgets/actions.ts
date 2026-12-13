"use server";
import { db, j } from "@/lib/db";
import { getCtx, PermissionError, type Ctx } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { run, str, numv, type ActionResult } from "@/lib/action";
import { getI18n } from "@/i18n";
import { money, monthLabel } from "@/lib/format";
import { openMediaMonth, isMonthClosed, importCampaignCsv, recomputeMediaSpent, parseCsv, toNumber } from "@/lib/clients";
import { logIntegration } from "@/lib/integrations";
import { hasMediaAccess, canManageMediaAccess, MEDIA_SLOTS } from "./access";

type R = Promise<ActionResult>;

async function requireMedia(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) throw new PermissionError("not signed in");
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) throw new PermissionError("mfa required");
  if (!hasMediaAccess(ctx)) throw new PermissionError("restricted area: you are not an authorized media-budget user");
  return ctx;
}
const validMonth = (m: string) => { if (!/^\d{4}-\d{2}$/.test(m)) throw new Error("bad month"); return m; };
async function assertOpen(orgId: string, month: string, L: (h: string, e: string) => string) {
  if (await isMonthClosed(orgId, month)) throw new Error(L("החודש נסגר ונעול לשינויים", "This month is closed and locked"));
}

export async function openMonth(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireMedia();
    const { L, locale } = await getI18n();
    const month = validMonth(str(fd, "month"));
    await assertOpen(ctx.org.id, month, L);
    const n = await openMediaMonth(ctx.org.id, month);
    await audit(ctx, { action: "media.month_opened", entityType: "media_month", entityLabel: month, after: { rows: n } });
    return { ok: true, message: n ? L(`${monthLabel(month, locale)} נפתח עם ${n} לקוחות`, `${monthLabel(month, locale)} opened with ${n} clients`) : L("כל הלקוחות הפעילים כבר בחודש", "All active clients are already in the month") };
  });
}

export async function closeMonth(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireMedia();
    const { L, locale } = await getI18n();
    const month = validMonth(str(fd, "month"));
    await assertOpen(ctx.org.id, month, L);
    const rows = await db.mediaBudget.findMany({ where: { organizationId: ctx.org.id, month } });
    if (!rows.length) return { ok: false, error: L("אין שורות בחודש — פתחו אותו קודם", "The month has no rows — open it first") };
    const pending = rows.filter((r) => r.spentSource === "pending").length;
    if (pending && str(fd, "force") !== "1") return { ok: false, error: L(`${pending} שורות עדיין ממתינות להזנת ניצול. מלאו אותן (או אשרו סגירה בכל זאת).`, `${pending} rows are still pending spend. Fill them (or confirm closing anyway).`) };
    await db.mediaMonthClose.create({ data: { organizationId: ctx.org.id, month, byName: ctx.user.name } });
    await audit(ctx, { action: "media.month_closed", entityType: "media_month", entityLabel: month, after: { rows: rows.length, approved: rows.reduce((s, r) => s + r.approved, 0), spent: rows.reduce((s, r) => s + r.spent, 0), pending } });
    return { ok: true, message: L(`${monthLabel(month, locale)} אושר ונסגר · הנתונים נעולים`, `${monthLabel(month, locale)} approved and closed · data is locked`) };
  });
}

export async function bulkFill(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireMedia();
    const { L } = await getI18n();
    const month = validMonth(str(fd, "month"));
    await assertOpen(ctx.org.id, month, L);
    const mode = str(fd, "mode") === "fixed" ? "fixed" : "pct";
    const v = numv(fd, "value");
    if (!isFinite(v) || v < 0 || (mode === "pct" && v > 500)) return { ok: false, fieldErrors: { value: L("ערך לא תקין", "Invalid value") } };
    const ids = str(fd, "ids").split(",").filter(Boolean);
    const rows = await db.mediaBudget.findMany({ where: { organizationId: ctx.org.id, month, ...(ids.length ? { id: { in: ids } } : { spentSource: "pending" }) } });
    const target = rows.filter((r) => r.spentSource !== "auto"); // synced spend is locked
    if (!target.length) return { ok: false, error: ids.length ? L("השורות שנבחרו מסונכרנות אוטומטית ונעולות", "The selected rows are auto-synced and locked") : L("אין שורות שממתינות להזנה", "No rows are pending input") };
    for (const r of target) {
      const spent = Math.round((mode === "pct" ? (r.approved * v) / 100 : v) * 100) / 100;
      await db.mediaBudget.update({ where: { id: r.id }, data: { spent, spentSource: "manual" } });
    }
    await audit(ctx, { action: "media.bulk_fill", entityType: "media_month", entityLabel: month, after: { mode, value: v, rows: target.length } });
    return { ok: true, message: L(`עודכנו ${target.length} שורות${rows.length > target.length ? ` · ${rows.length - target.length} מסונכרנות דולגו` : ""}`, `${target.length} rows filled${rows.length > target.length ? ` · ${rows.length - target.length} synced rows skipped` : ""}`) };
  });
}

export async function editRow(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireMedia();
    const { L } = await getI18n();
    const row = await db.mediaBudget.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!row) throw new Error("row not found");
    await assertOpen(ctx.org.id, row.month, L);
    const field = str(fd, "field") === "approved" ? "approved" : "spent";
    const v = numv(fd, "value");
    if (!isFinite(v) || v < 0) return { ok: false, fieldErrors: { value: L("סכום לא תקין", "Invalid amount") } };
    const note = str(fd, "note") || null;
    const from = field === "approved" ? row.approved : row.spent;
    await db.mediaBudget.update({ where: { id: row.id }, data: field === "approved" ? { approved: v, approvedSource: "pm" } : { spent: v, spentSource: "manual" } });
    await db.mediaBudgetLog.create({ data: { organizationId: ctx.org.id, clientId: row.clientId, month: row.month, from, to: v, byName: ctx.user.name, note, scope: field === "approved" ? "month" : "spent" } });
    const client = await db.client.findUnique({ where: { id: row.clientId }, select: { name: true } });
    await audit(ctx, { action: field === "approved" ? "media.budget_updated" : "media.spent_updated", entityType: "client", entityId: row.clientId, entityLabel: client?.name, before: { [field]: from }, after: { [field]: v, month: row.month, note } });
    return { ok: true, message: field === "approved" ? L(`התקציב המאושר עודכן ל־${money(v)}`, `Approved budget set to ${money(v)}`) : L(`הניצול עודכן ל־${money(v)} (ידני)`, `Spend set to ${money(v)} (manual)`) };
  });
}

export async function resetToAuto(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireMedia();
    const { L } = await getI18n();
    const row = await db.mediaBudget.findFirst({ where: { id: str(fd, "id"), organizationId: ctx.org.id } });
    if (!row) throw new Error("row not found");
    await assertOpen(ctx.org.id, row.month, L);
    await db.mediaBudget.update({ where: { id: row.id }, data: { spentSource: "pending", spent: 0 } });
    await recomputeMediaSpent(ctx.org.id, row.month);
    await audit(ctx, { action: "media.spent_updated", entityType: "client", entityId: row.clientId, before: { spent: row.spent, source: row.spentSource }, after: { source: "auto/pending" } });
    return { ok: true, message: L("השורה חזרה לסנכרון מהפלטפורמות", "Row returned to platform sync") };
  });
}

/** Platform file: campaign CSV (platform,account,campaign,spend[,month]) or a per-client file (client,spent). */
export async function importMediaFile(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await requireMedia();
    const { L } = await getI18n();
    const O = ctx.org.id;
    const month = validMonth(str(fd, "month"));
    await assertOpen(O, month, L);
    const f = fd.get("file");
    if (!(f instanceof File) || f.size === 0) return { ok: false, fieldErrors: { file: L("יש לבחור קובץ CSV", "Choose a CSV file") } };
    const text = await f.text();
    const head = (parseCsv(text)[0] ?? []).map((h) => h.toLowerCase());
    if (head.includes("campaign")) {
      const r = await importCampaignCsv(O, text, month);
      await logIntegration(O, "CSV · פלטפורמות", f.name, `${r.created + r.updated} קמפיינים · ${r.assigned} שויכו`, r.skipped ? "warn" : "ok");
      await audit(ctx, { action: "ads.csv_import", entityType: "media_month", entityLabel: month, after: r });
      return { ok: true, message: L(`נקלטו ${r.created + r.updated} קמפיינים · ${r.assigned} שויכו · הניצול עודכן אוטומטית`, `Imported ${r.created + r.updated} campaigns · ${r.assigned} assigned · spend updated automatically`) };
    }
    const iC = head.findIndex((h) => ["client", "לקוח", "client_number", "number"].includes(h));
    const iS = head.findIndex((h) => ["spent", "spend", "נוצל", "amount"].includes(h));
    if (iC < 0 || iS < 0) return { ok: false, error: L("פורמט לא מוכר: נדרשות עמודות campaign+spend או client+spent", "Unknown format: needs campaign+spend or client+spent columns") };
    const rows = parseCsv(text).slice(1);
    const clients = await db.client.findMany({ where: { organizationId: O } });
    let ok = 0; const bad: string[] = [];
    for (const x of rows) {
      const key = x[iC]; const v = toNumber(x[iS]);
      const c = clients.find((c) => c.number === key || c.name === key);
      const mb = c ? await db.mediaBudget.findUnique({ where: { clientId_month: { clientId: c.id, month } } }) : null;
      if (!c || !mb || !isFinite(v)) { bad.push(key || "?"); continue; }
      await db.mediaBudget.update({ where: { id: mb.id }, data: { spent: v, spentSource: "manual" } }); // a file import is a reported figure: campaign re-sync must not overwrite it
      ok++;
    }
    await logIntegration(O, "CSV · ניצול מדיה", f.name, `${ok} שורות עודכנו${bad.length ? ` · ${bad.length} נדחו` : ""}`, bad.length ? "warn" : "ok");
    await audit(ctx, { action: "media.file_import", entityType: "media_month", entityLabel: month, after: { ok, rejected: bad } });
    return { ok: true, message: L(`${ok} שורות עודכנו מהקובץ${bad.length ? ` · נדחו: ${bad.slice(0, 4).join(", ")}` : ""}`, `${ok} rows updated from the file${bad.length ? ` · rejected: ${bad.slice(0, 4).join(", ")}` : ""}`) };
  });
}

export async function setAuthorized(_: ActionResult, fd: FormData): R {
  return run(async (): Promise<ActionResult> => {
    const ctx = await getCtx();
    if (!ctx || !canManageMediaAccess(ctx)) throw new PermissionError("only the account owner (admin) can change authorized users");
    const { L } = await getI18n();
    const O = ctx.org.id;
    const list = j<string[]>((await db.organization.findUniqueOrThrow({ where: { id: O } })).mediaAccess, []);
    const slot = Number(str(fd, "slot"));
    const userId = str(fd, "userId");
    if (!Number.isInteger(slot) || slot < 0 || slot >= MEDIA_SLOTS) throw new Error("bad slot");
    if (userId && !(await db.user.findFirst({ where: { id: userId, organizationId: O, status: "active" } }))) throw new Error("user not found");
    if (userId && list.includes(userId) && list[slot] !== userId) return { ok: false, error: L("המשתמש כבר מורשה", "User is already authorized") };
    const before = [...list];
    const next = [...list];
    while (next.length <= slot) next.push("");
    next[slot] = userId;
    const clean = next.filter(Boolean);
    await db.organization.update({ where: { id: O }, data: { mediaAccess: JSON.stringify(clean) } });
    const names = Object.fromEntries((await db.user.findMany({ where: { id: { in: [...before, ...clean] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    await audit(ctx, { action: "media.access_replaced", entityType: "organization", entityId: O, entityLabel: L("מורשי תקציבי מדיה", "Media budget access"), before: { users: before.map((x) => names[x] ?? x) }, after: { users: clean.map((x) => names[x] ?? x) } });
    return { ok: true, message: L("רשימת המורשים עודכנה ונרשמה ביומן הביקורת", "Authorized users updated and recorded in the audit log") };
  });
}
