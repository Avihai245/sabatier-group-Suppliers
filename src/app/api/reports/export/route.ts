// Report export: CSV (UTF-8 BOM), Excel (exceljs, RTL sheet in Hebrew, typed columns) and PDF (Hebrew-aware).
import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { rgb } from "pdf-lib";
import { getCtx, canView, can } from "@/lib/auth";
import { getLocale } from "@/i18n";
import { audit } from "@/lib/audit";
import { allowedTypes, parseParams, buildReport, cellText, type Report, type Col } from "@/lib/reports";
import { newPdf, drawLine } from "@/lib/pdf";
import { date } from "@/lib/format";
import type { Locale } from "@/i18n";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) return NextResponse.json({ error: "mfa required" }, { status: 401 });
  const locale = await getLocale();
  const L = (he: string, en: string) => (locale === "en" ? en : he);
  if (!canView(ctx, "reports")) return NextResponse.json({ error: L("אין הרשאה לדוחות", "No access to reports") }, { status: 403 });
  if (!can(ctx, "export")) return NextResponse.json({ error: L("אין הרשאת ייצוא", "Missing export permission") }, { status: 403 });
  const url = new URL(req.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  const allowed = allowedTypes(ctx);
  if (sp.type && !allowed.includes(sp.type as never)) return NextResponse.json({ error: L("אין הרשאה לסוג דוח זה", "No access to this report type") }, { status: 403 });
  const format = (["csv", "xlsx", "pdf"].includes(sp.format) ? sp.format : "csv") as "csv" | "xlsx" | "pdf";
  const params = parseParams(sp, allowed);
  const rep = await buildReport(ctx, params, locale);
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `payrail-${params.type}-${stamp}`;

  let body: Uint8Array, type: string;
  if (format === "csv") { body = csv(rep, locale); type = "text/csv; charset=utf-8"; }
  else if (format === "xlsx") { body = await xlsx(rep, locale, ctx.org.name); type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"; }
  else { body = await pdf(rep, locale, locale === "en" ? ctx.org.nameEn || ctx.org.name : ctx.org.name); type = "application/pdf"; }

  await audit(ctx, { action: "report.exported", entityType: "report", entityLabel: `${rep.title} · ${rep.rangeLabel} · ${format.toUpperCase()}`, after: { ...params, format, rows: rep.rows.length } });
  return new NextResponse(body as unknown as BodyInit, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${base}.${format}"; filename*=UTF-8''${encodeURIComponent(`${rep.title} ${stamp}.${format}`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}

const head = (c: Col, l: Locale) => (l === "en" ? c.en : c.he);

function csv(rep: Report, l: Locale) {
  const esc = (v: string) => {
    const s = /^[\s]*[=+@]|^[\s]*-(?![\d.]+$)/.test(v) ? "'" + v : v; // formula injection guard (negative numbers stay numbers)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // numbers stay raw (no currency symbol) so spreadsheets can sum them; amt columns get a currency column
  const cols = rep.cols.flatMap((c) => (c.kind === "amt" ? [c, { ...c, key: c.key + "__cur", he: "מטבע", en: "Currency", kind: "ltr" as const }] : [c]));
  const raw = (c: Col, r: Record<string, unknown>) => {
    const v = r[c.key];
    if (v === null || v === undefined) return "";
    return String(v);
  };
  const lines = [cols.map((c) => esc(head(c, l))).join(","), ...rep.rows.map((r) => cols.map((c) => esc(raw(c, r))).join(","))];
  if (Object.keys(rep.totals).length) lines.push(cols.map((c) => esc(rep.totals[c.key] == null ? "" : String(rep.totals[c.key]))).join(","));
  return new TextEncoder().encode("﻿" + lines.join("\r\n") + "\r\n");
}

async function xlsx(rep: Report, l: Locale, org: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Payrail"; wb.created = new Date();
  const ws = wb.addWorksheet(rep.title.slice(0, 31), { views: [{ rightToLeft: l !== "en", state: "frozen", ySplit: 4 }] });
  const n = rep.cols.length;
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${rep.title} · ${org}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, n);
  ws.getCell(2, 1).value = `${rep.rangeLabel} · ${rep.summary}${rep.note ? ` · ${rep.note}` : ""}`;
  ws.getCell(2, 1).font = { color: { argb: "FF666666" }, size: 10 };
  const hdr = ws.getRow(4);
  rep.cols.forEach((c, i) => {
    const cell = hdr.getCell(i + 1);
    cell.value = head(c, l);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2F4F6F" } };
    cell.alignment = { horizontal: l === "en" ? "left" : "right", vertical: "middle" };
    ws.getColumn(i + 1).width = c.width ?? 14;
  });
  hdr.height = 20;
  const fmtFor = (c: Col, cur?: string) => c.kind === "ils" ? '"₪"#,##0' : c.kind === "amt" ? (cur === "USD" ? '"$"#,##0.00' : cur === "EUR" ? '"€"#,##0.00' : '"₪"#,##0.00') : c.kind === "pct" ? '0"%"' : c.kind === "days" ? "0.0" : c.kind === "num" ? "#,##0" : c.kind === "date" ? "dd.mm.yyyy" : undefined;
  rep.rows.forEach((r, ri) => {
    const row = ws.getRow(5 + ri);
    rep.cols.forEach((c, i) => {
      const v = r[c.key];
      const cell = row.getCell(i + 1);
      if (v === null || v === undefined) return;
      if (c.kind === "date") cell.value = new Date(String(v) + "T00:00:00Z");
      else if (["ils", "amt", "num", "pct", "days"].includes(c.kind)) cell.value = Number(v);
      else cell.value = String(v);
      const f = fmtFor(c, String(r[c.key + "__cur"] ?? "ILS"));
      if (f) cell.numFmt = f;
      if (c.kind === "status") {
        const tone = String(r[c.key + "__tone"] ?? "");
        const color = tone === "bad" ? "FFB3261E" : tone === "warn" ? "FF9A6700" : tone === "ok" ? "FF1E7B34" : undefined;
        if (color) cell.font = { color: { argb: color } };
      }
    });
  });
  if (Object.keys(rep.totals).length) {
    const row = ws.getRow(5 + rep.rows.length);
    rep.cols.forEach((c, i) => {
      const v = rep.totals[c.key];
      if (v === null || v === undefined) return;
      const cell = row.getCell(i + 1);
      cell.value = typeof v === "number" ? v : String(v);
      const f = fmtFor(c); if (f && typeof v === "number") cell.numFmt = f;
      cell.font = { bold: true };
      cell.border = { top: { style: "thin" } };
    });
  }
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rep.rows.length, column: n } };
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

async function pdf(rep: Report, l: Locale, org: string) {
  const { doc, regular, bold } = await newPdf();
  const W = 842, H = 595, M = 36; // A4 landscape
  const rtl = l !== "en";
  const totalW = rep.cols.reduce((a, c) => a + (c.width ?? 14), 0);
  const widths = rep.cols.map((c) => ((c.width ?? 14) / totalW) * (W - 2 * M));
  // in RTL the first column sits at the right edge
  const xs: number[] = [];
  let acc = 0;
  for (const w of widths) { xs.push(rtl ? W - M - acc - w : M + acc); acc += w; }
  const size = 8.5, rowH = 17;
  const fit = (s: string, w: number, f = regular) => {
    if (f.widthOfTextAtSize(s, size) <= w - 6) return s;
    let t = s;
    while (t.length > 1 && f.widthOfTextAtSize(t + "…", size) > w - 6) t = t.slice(0, -1);
    return t + "…";
  };
  const isNum = (c: Col) => ["ils", "amt", "num", "pct", "days", "date"].includes(c.kind);
  let page = doc.addPage([W, H]);
  let y = H - M;
  let pageNo = 1;
  const header = () => {
    drawLine(page, `${rep.title} · ${org}`, { x: M, y: y - 12, width: W - 2 * M, font: bold, size: 15, rtl });
    y -= 30;
    drawLine(page, `${rep.rangeLabel} · ${rep.summary}`, { x: M, y, width: W - 2 * M, font: regular, size: 9.5, rtl, color: [0.35, 0.4, 0.46] });
    y -= 22;
    page.drawRectangle({ x: M, y: y - 5, width: W - 2 * M, height: rowH, color: rgb(0.18, 0.31, 0.43) });
    rep.cols.forEach((c, i) => drawLine(page, fit(head(c, l), widths[i], bold), { x: xs[i] + 3, y, width: widths[i] - 6, font: bold, size, rtl: rtl && !isNum(c), color: [1, 1, 1] }));
    y -= rowH;
  };
  const footer = () => drawLine(page, `Payrail · ${date(new Date())} · ${pageNo}`, { x: M, y: M - 18, width: W - 2 * M, font: regular, size: 7.5, rtl: false, color: [0.5, 0.5, 0.5] });
  header();
  const drawRow = (r: Record<string, unknown>, f = regular) => {
    if (y < M + 10) { footer(); page = doc.addPage([W, H]); pageNo++; y = H - M; header(); }
    rep.cols.forEach((c, i) => {
      const t = cellText(c, r as never, l);
      if (!t) return;
      const tone = c.kind === "status" ? String(r[c.key + "__tone"] ?? "") : "";
      const color: [number, number, number] = tone === "bad" ? [0.7, 0.15, 0.12] : tone === "warn" ? [0.6, 0.4, 0] : tone === "ok" ? [0.12, 0.48, 0.2] : [0.1, 0.12, 0.15];
      drawLine(page, fit(t, widths[i], f), { x: xs[i] + 3, y, width: widths[i] - 6, font: f, size, rtl: rtl && !isNum(c) && c.kind !== "ltr", color });
    });
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.4, color: rgb(0.85, 0.87, 0.9) });
    y -= rowH;
  };
  if (!rep.rows.length) drawLine(page, l === "en" ? "No rows in this range." : "אין שורות בטווח זה.", { x: M, y, width: W - 2 * M, font: regular, size: 10, rtl });
  for (const r of rep.rows) drawRow(r);
  if (Object.keys(rep.totals).length && rep.rows.length) drawRow(rep.totals, bold);
  footer();
  return await doc.save();
}
