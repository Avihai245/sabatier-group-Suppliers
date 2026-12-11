import { NextResponse } from "next/server";
import { getCtx, canView, can } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale } from "@/i18n";
import { REQUEST_STATUS, deptLabel, label } from "@/lib/status";
import { date } from "@/lib/format";
import { audit } from "@/lib/audit";
import { csvCell } from "@/lib/csv";
import { buildWhere, orderBy, type ListParams } from "../query";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("unauthorized", { status: 401 });
  if (!canView(ctx, "payments") || !can(ctx, "export")) return new NextResponse("forbidden", { status: 403 });
  const locale = await getLocale();
  const he = locale !== "en";
  const p = Object.fromEntries(new URL(req.url).searchParams) as ListParams;
  const rows = await db.paymentRequest.findMany({ where: await buildWhere(ctx, p), include: { supplier: true, steps: { where: { decision: "pending" }, orderBy: { order: "asc" }, take: 1 } }, orderBy: orderBy(p.sort), take: 20000 });
  const head = he
    ? ["דרישה", "סוג", "ספק", "מספר ספק", "חשבונית", "תאריך חשבונית", "חודש חיוב", "לפני מע״מ", "מע״מ", "סה״כ", "ניכוי במקור", "נטו", "שולם", "מטבע", "מחלקה", "סטטוס", "ממתין אצל", "הוגשה", "מועד תשלום", "שולם בתאריך"]
    : ["Request", "Kind", "Supplier", "Supplier no.", "Invoice", "Invoice date", "Billing month", "Before VAT", "VAT", "Total", "Withholding", "Net", "Paid", "Currency", "Department", "Status", "Waiting on", "Submitted", "Due", "Paid on"];
  const lines = [head.map(csvCell).join(",")];
  for (const r of rows) {
    lines.push([
      r.number, r.kind, r.supplier.name, r.supplier.number, r.invoiceNumber, date(r.invoiceDate), r.billingMonth, r.amountBeforeVat, r.vatAmount, r.total, r.withholding, r.netAmount, r.paidAmount, r.currency,
      deptLabel(r.department, locale), label(REQUEST_STATUS, r.status, locale), r.steps[0]?.approverName ?? "", date(r.submittedAt), date(r.dueDate), date(r.paidAt),
    ].map(csvCell).join(","));
  }
  await audit(ctx, { action: "report.export", entityType: "PaymentRequest", entityLabel: `payments.csv (${rows.length})`, after: p });
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="payment-requests-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
