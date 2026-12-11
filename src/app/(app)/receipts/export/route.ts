import { NextResponse } from "next/server";
import { getCtx, canView, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale } from "@/i18n";
import { date } from "@/lib/format";
import { audit } from "@/lib/audit";
import { csvBody } from "@/lib/csv";

// Accounting export: every paid transfer with its tax invoice / receipt status.
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("unauthorized", { status: 401 });
  if (!canView(ctx, "receipts") || !can(ctx, "export")) return new NextResponse("forbidden", { status: 403 });
  const he = (await getLocale()) !== "en";
  const view = new URL(req.url).searchParams.get("view") ?? "all";
  const pays = await db.payment.findMany({
    where: { organizationId: ctx.org.id, status: "paid", ...(view === "missing" ? { receiptStatus: "missing" } : view === "received" ? { receiptStatus: "received" } : view === "escalated" ? { receiptStatus: "missing", receiptReminders: { gte: 3 } } : {}) },
    include: { request: { include: { supplier: true } } }, orderBy: { paidAt: "desc" },
  });
  const head = he
    ? ["ספק", "מספר ספק", "ח.פ / ע.מ", "תשלום", "דרישה", "חשבונית", "חודש חיוב", "תאריך תשלום", "סכום", "מטבע", "שער", "אסמכתא", "סטטוס קבלה", "מספר מסמך", "תאריך מסמך", "סכום מסמך", "תזכורות"]
    : ["Supplier", "Supplier no.", "Legal id", "Payment", "Request", "Invoice", "Billing month", "Paid on", "Amount", "Currency", "Rate", "Reference", "Receipt status", "Document no.", "Document date", "Document amount", "Reminders"];
  const st = (s: string) => (he ? { missing: "חסרה", received: "התקבלה", not_required: "לא נדרש" }[s] : { missing: "Missing", received: "Received", not_required: "Not required" }[s]) ?? s;
  const rows = pays.map((p) => [p.request.supplier.name, p.request.supplier.number, p.request.supplier.legalId, p.number, p.request.number, p.request.invoiceNumber, p.request.billingMonth, date(p.paidAt), p.amount, p.currency, p.rate ?? "", p.reference, st(p.receiptStatus), p.receiptDocNo, date(p.receiptDate), p.receiptAmount ?? "", p.receiptReminders]);
  await audit(ctx, { action: "report.export", entityType: "Payment", entityLabel: `receipts.csv (${rows.length})`, after: { view } });
  return new NextResponse(csvBody([head, ...rows]), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="receipts-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
}
