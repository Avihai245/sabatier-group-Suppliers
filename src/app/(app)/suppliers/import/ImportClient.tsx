"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { checkImportAction, runImportAction, type ImportRow, type RowCheck } from "../actions";

type Field = keyof ImportRow;
const FIELDS: { key: Field; he: string; en: string; req?: boolean; hints: string[] }[] = [
  { key: "name", he: "שם הספק", en: "Supplier name", req: true, hints: ["name", "supplier", "vendor", "company", "שם", "ספק", "שם ספק", "שם הספק", "שם העסק"] },
  { key: "legalId", he: "ח.פ / ע.מ", en: "Company ID", hints: ["legalid", "legal id", "company id", "vat", "tax id", "reg", "ח.פ", "חפ", "ע.מ", "עמ", "מספר עוסק", "ח.פ / ע.מ"] },
  { key: "entityType", he: "סוג ישות", en: "Entity type", hints: ["type", "entity", "סוג", "סוג ישות", "סוג עסק"] },
  { key: "email", he: "אימייל", en: "Email", hints: ["email", "e-mail", "mail", "אימייל", "מייל", "דוא\"ל", "דואל"] },
  { key: "phone", he: "טלפון", en: "Phone", hints: ["phone", "tel", "mobile", "טלפון", "נייד"] },
  { key: "contactName", he: "איש קשר", en: "Contact name", hints: ["contact", "איש קשר", "שם איש קשר"] },
  { key: "address", he: "כתובת", en: "Address", hints: ["address", "כתובת"] },
  { key: "category", he: "קטגוריה", en: "Category", hints: ["category", "קטגוריה"] },
  { key: "department", he: "מחלקה", en: "Department", hints: ["department", "dept", "מחלקה"] },
  { key: "terms", he: "תנאי תשלום", en: "Payment terms", hints: ["terms", "payment terms", "net", "שוטף", "תנאי תשלום", "תנאים"] },
  { key: "currency", he: "מטבע", en: "Currency", hints: ["currency", "cur", "מטבע"] },
  { key: "bankName", he: "בנק", en: "Bank", hints: ["bank", "bank name", "בנק", "שם בנק"] },
  { key: "bankCode", he: "קוד בנק", en: "Bank code", hints: ["bank code", "קוד בנק", "מספר בנק"] },
  { key: "branch", he: "סניף", en: "Branch", hints: ["branch", "סניף"] },
  { key: "accountNumber", he: "מספר חשבון", en: "Account number", hints: ["account", "account number", "acct", "חשבון", "מספר חשבון"] },
  { key: "iban", he: "IBAN", en: "IBAN", hints: ["iban"] },
  { key: "swift", he: "SWIFT", en: "SWIFT", hints: ["swift", "bic"] },
  { key: "holderName", he: "שם בעל החשבון", en: "Account holder", hints: ["holder", "account holder", "בעל החשבון", "שם בעל החשבון", "שם בעל חשבון"] },
];

/** RFC-4180-ish CSV parser (quotes, escaped quotes, CRLF) with delimiter sniffing. */
function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const firstLine = t.split(/\r?\n/)[0] ?? "";
  const delim = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x));
}

const BANK_KEYS: Field[] = ["bankName", "bankCode", "branch", "accountNumber", "iban", "swift", "holderName"];
type Outcome = { created: number; skipped: number; bankImported: number; bankSkipped: number; mode: "active" | "invited" };

const norm = (s: string) => s.toLowerCase().replace(/["'״׳_\-.]/g, "").replace(/\s+/g, " ").trim();
const SAMPLE = "שם הספק,ח.פ / ע.מ,סוג ישות,אימייל,טלפון,איש קשר,קטגוריה,תנאי תשלום,מטבע,בנק,סניף,מספר חשבון,שם בעל החשבון\nדוגמה בע״מ,514882350,company,ap@example.co.il,03-5550000,ישראל ישראלי,marketing,30,ILS,לאומי (10),800,123456,דוגמה בע״מ\n";

export function ImportClient({ forms, canInvite, canBank }: { forms: { id: string; name: string }[]; canInvite: boolean; canBank: boolean }) {
  const { L, locale } = useI18n();
  const [file, setFile] = useState("");
  const [grid, setGrid] = useState<string[][]>([]);
  const [map, setMap] = useState<Partial<Record<Field, number>>>({});
  const [checks, setChecks] = useState<RowCheck[] | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [mode, setMode] = useState<"active" | "invited">("active");
  const [tpl, setTpl] = useState(forms[0]?.id ?? "");
  type ReportRow = { idx: number; ok: boolean; number?: string; id?: string; reason?: string };
  const [report, setReport] = useState<ReportRow[] | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const showBank = canBank && mode === "active";
  const bankNote = L("פרטי בנק יושלמו על ידי הספק בפורטל", "Bank details will be completed by the supplier in the portal");
  const [readErr, setReadErr] = useState("");
  const head = grid[0] ?? [];
  const body = grid.slice(1);
  const rows: ImportRow[] = useMemo(() => body.map((r) => Object.fromEntries(Object.entries(map).filter(([k, i]) => i !== undefined && i >= 0 && (showBank || !BANK_KEYS.includes(k as Field))).map(([k, i]) => [k, r[i!] ?? ""])) as ImportRow), [body, map, showBank]);

  const load = async (f: File | null) => {
    setReadErr(""); setChecks(null); setReport(null); setSel([]);
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setReadErr(L("הקובץ גדול מ־5MB", "File larger than 5MB")); return; }
    const buf = await f.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) text = new TextDecoder("windows-1255").decode(buf); // legacy Hebrew Excel export
    const g = parseCsv(text);
    if (g.length < 2) { setReadErr(L("לא נמצאו שורות נתונים בקובץ", "No data rows found in the file")); return; }
    setFile(f.name); setGrid(g);
    const h = g[0].map(norm);
    const m: Partial<Record<Field, number>> = {};
    for (const fd of FIELDS) {
      const i = h.findIndex((x) => fd.hints.some((hint) => norm(hint) === x)) ;
      const j = i >= 0 ? i : h.findIndex((x) => fd.hints.some((hint) => norm(hint).length > 3 && x.includes(norm(hint))));
      if (j >= 0 && !Object.values(m).includes(j)) m[fd.key] = j;
    }
    setMap(m);
  };

  const statusOf = (i: number) => {
    const c = checks?.find((x) => x.idx === i);
    if (!c) return null;
    if (c.errors.length) return { tone: "bad", text: c.errors.join(" · ") };
    if (c.dups.length) return { tone: "bad", text: L("כפילות מול ספק קיים", "Duplicate of an existing supplier"), dups: c.dups };
    if (c.inFile !== null) return { tone: "warn", text: L(`כפילות בקובץ (שורה ${c.inFile + 2})`, `Duplicate in file (row ${c.inFile + 2})`) };
    return { tone: "ok", text: L("תקין", "Valid") };
  };

  if (report) {
    const ok = report.filter((r) => r.ok);
    return (
      <div className="space-y-4">
        <div className={`notice ${ok.length ? "notice-ok" : "notice-warn"}`} data-testid="import-result"><div>
          <div className="font-medium">{L(`יובאו ${ok.length} מתוך ${report.length} שורות שנבחרו`, `Imported ${ok.length} of ${report.length} selected rows`)}{report.length - ok.length > 0 && L(` · ${report.length - ok.length} דולגו`, ` · ${report.length - ok.length} skipped`)}</div>
          <ul className="mt-1 list-disc space-y-0.5 ps-5 opacity-90">
            <li>{outcome?.mode === "invited" || mode === "invited"
              ? (ok.length === 1 ? L("נשלחה הזמנה לשאלון הקליטה לספק שנוצר.", "An onboarding invitation was sent to the new supplier.") : L(`נשלחו ${ok.length} הזמנות לשאלון הקליטה.`, `${ok.length} onboarding invitations were sent.`))
              : (ok.length === 1 ? L("הספק נוצר כפעיל.", "The supplier was created as active.") : L(`${ok.length} ספקים נוצרו כפעילים.`, `${ok.length} suppliers were created as active.`))}</li>
            {outcome && outcome.bankImported > 0 && <li>{outcome.bankImported === 1 ? L("חשבון בנק אחד יובא וממתין לאימות במרכז החריגות. לא ניתן לשלם לפני האימות.", "One bank account was imported and awaits verification in the exception center. No payment before verification.") : L(`${outcome.bankImported} חשבונות בנק יובאו וממתינים לאימות במרכז החריגות. לא ניתן לשלם לפני האימות.`, `${outcome.bankImported} bank accounts were imported and await verification in the exception center. No payment before verification.`)}</li>}
            {outcome && outcome.bankSkipped > 0 && <li>{L(`פרטי בנק לא יובאו (אין לך הרשאה לעריכת בנק). ${bankNote}.`, `Bank details were not imported (you don't have bank-edit permission). ${bankNote}.`)}</li>}
            {outcome && outcome.mode === "active" && outcome.bankImported === 0 && outcome.bankSkipped === 0 && ok.length > 0 && <li>{L("לא יובאו פרטי בנק. אפשר להוסיף אותם בפרופיל הספק או לבקש מהספק להשלים בפורטל.", "No bank details were imported. Add them on the supplier profile or ask the supplier to complete them in the portal.")}</li>}
          </ul>
        </div></div>
        <div className="card"><div className="scroll-x"><table className="tbl">
          <thead><tr><th>{L("שורה", "Row")}</th><th>{L("ספק", "Supplier")}</th><th>{L("תוצאה", "Result")}</th></tr></thead>
          <tbody>{report.map((r) => (
            <tr key={r.idx}><td className="num">{r.idx + 2}</td><td>{rows[r.idx]?.name}</td>
              <td>{r.ok ? <Link href={`/suppliers/${r.id}`} className="pill pill-ok"><i className="dot dot-solid" /><span className="ltr">{r.number}</span></Link> : <span className="text-[12.5px] text-bad-ink">{r.reason}</span>}</td></tr>
          ))}</tbody>
        </table></div></div>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => { setReport(null); setOutcome(null); setChecks(null); setGrid([]); setFile(""); }}>{L("ייבוא קובץ נוסף", "Import another file")}</button><Link href="/suppliers" className="btn btn-primary">{L("לרשימת הספקים", "Go to suppliers")}</Link></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="card card-pad">
        <div className="mb-3 flex items-center gap-3"><h3 className="flex-1 text-[15px]"><span className="num me-1.5 text-ink-3">1</span>{L("העלאת קובץ", "Upload file")}</h3>
          <a className="btn btn-ghost btn-sm" download="suppliers-sample.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent("﻿" + SAMPLE)}`}>{L("קובץ לדוגמה", "Sample file")}</a></div>
        <label className="drop block">
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => load(e.target.files?.[0] ?? null)} data-testid="csv" />
          {file ? <span className="text-ink"><span className="font-medium">{file}</span> · {L(`${body.length} שורות`, `${body.length} rows`)} · {L("לחיצה להחלפה", "click to replace")}</span>
            : <><div className="font-medium text-ink">{L("בחרו קובץ CSV", "Choose a CSV file")}</div><div className="mt-1 text-[12px] text-ink-3">{L("שורת כותרות בשורה הראשונה · UTF-8 או ייצוא Excel בעברית · עד 5,000 שורות", "Header row first · UTF-8 or Hebrew Excel export · up to 5,000 rows")}</div></>}
        </label>
        {readErr && <div className="err">{readErr}</div>}
      </section>

      {grid.length > 1 && (
        <section className="card card-pad">
          <h3 className="mb-3 text-[15px]"><span className="num me-1.5 text-ink-3">2</span>{L("מיפוי עמודות לשדות", "Map columns to fields")}</h3>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {FIELDS.filter((f) => showBank || !BANK_KEYS.includes(f.key)).map((f) => (
              <label key={f.key} className="block">
                <span className="lbl">{locale === "en" ? f.en : f.he}{f.req && " *"}</span>
                <select className="sel" value={map[f.key] ?? -1} onChange={(e) => { setMap((m) => ({ ...m, [f.key]: Number(e.target.value) })); setChecks(null); }}>
                  <option value={-1}>{L("— לא לייבא —", "— don't import —")}</option>
                  {head.map((h, i) => <option key={i} value={i}>{h || `${L("עמודה", "Column")} ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          {!showBank && (
            <div className="mt-3 rounded-lg border border-dashed border-line px-3 py-2.5 text-[12.5px] text-ink-3" data-testid="bank-note">
              <span className="font-medium text-ink-2">{L("פרטי בנק", "Bank details")}</span> · {bankNote}
              {!canBank && <span className="block">{L("אין לך הרשאה לייבא פרטי בנק, ולכן עמודות הבנק בקובץ לא ייובאו.", "You don't have permission to import bank details, so bank columns in the file are not imported.")}</span>}
            </div>
          )}
          {(map.name ?? -1) < 0 && <div className="err mt-2">{L("יש למפות לפחות את עמודת שם הספק", "Map at least the supplier name column")}</div>}
          <ActionForm action={checkImportAction} className="mt-4 flex justify-end" onDone={(r) => { const c = (r.data as { checks: RowCheck[] }).checks; setChecks(c); setSel(c.filter((x) => !x.errors.length && !x.dups.length && x.inFile === null).map((x) => x.idx)); }}>
            <input type="hidden" name="rows" value={JSON.stringify(rows)} />
            <SubmitButton disabled={(map.name ?? -1) < 0}>{L("בדיקת שורות וכפילויות", "Check rows & duplicates")}</SubmitButton>
          </ActionForm>
        </section>
      )}

      {checks && (
        <section className="card">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
            <h3 className="flex-1 text-[15px]"><span className="num me-1.5 text-ink-3">3</span>{L("תצוגה מקדימה", "Preview")}</h3>
            <span className="pill pill-ok">{checks.filter((c) => statusOf(c.idx)?.tone === "ok").length} {L("תקינות", "valid")}</span>
            <span className="pill pill-bad">{checks.filter((c) => statusOf(c.idx)?.tone === "bad").length} {L("חסומות", "blocked")}</span>
            <span className="pill pill-neutral">{sel.length} {L("נבחרו", "selected")}</span>
          </div>
          <div className="scroll-x max-h-[480px] overflow-y-auto"><table className="tbl">
            <thead><tr><th className="w-10" /><th>{L("שורה", "Row")}</th><th>{L("שם", "Name")}</th><th>{L("ח.פ", "ID")}</th><th>{L("אימייל", "Email")}</th>{showBank && <th>{L("בנק", "Bank")}</th>}<th>{L("בדיקה", "Check")}</th></tr></thead>
            <tbody>{rows.map((r, i) => {
              const s = statusOf(i);
              const blocked = s?.tone === "bad";
              return (
                <tr key={i} className={sel.includes(i) ? "sel-row" : ""}>
                  <td><input type="checkbox" className="chk" disabled={blocked} checked={sel.includes(i)} onChange={() => setSel((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))} /></td>
                  <td className="num text-ink-3">{i + 2}</td>
                  <td className="font-medium">{r.name || "—"}</td>
                  <td><span className="ltr">{r.legalId || "—"}</span></td>
                  <td><span className="ltr">{r.email || "—"}</span></td>
                  {showBank && <td className="text-[12.5px] text-ink-2">{r.accountNumber || r.iban ? `${r.bankName ?? ""} ${r.branch ?? ""} ••••${(r.accountNumber || r.iban || "").slice(-4)}` : "—"}</td>}
                  <td className="text-[12.5px]">
                    <span className={s?.tone === "ok" ? "text-ok-ink" : s?.tone === "warn" ? "text-warn-ink" : "text-bad-ink"}>{s?.text}</span>
                    {s && "dups" in s && s.dups?.map((d) => <Link key={d.id} href={`/suppliers/${d.id}`} target="_blank" className="ms-1.5 underline"><span className="ltr">{d.number}</span></Link>)}
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
          <ActionForm action={runImportAction} className="flex flex-wrap items-end gap-3 border-t border-line px-5 py-4" onDone={(r) => {
            const d = r.data as { report: ReportRow[] } & Outcome;
            const rep = d.report.map((x) => ({ ...x, idx: sel[x.idx] ?? x.idx }));
            // bank columns the user may not import were left out on purpose: count the created suppliers whose row had them
            const col = (k: Field) => { const i = map[k]; return i !== undefined && i >= 0 ? i : -1; };
            const dropped = !canBank && mode === "active" ? rep.filter((x) => x.ok && [col("accountNumber"), col("iban")].some((i) => i >= 0 && body[x.idx]?.[i])).length : 0;
            setOutcome({ ...d, bankSkipped: d.bankSkipped || dropped }); setReport(rep);
          }}>
            <input type="hidden" name="rows" value={JSON.stringify(sel.map((i) => rows[i]))} />
            <input type="hidden" name="mode" value={mode} />
            <div>
              <span className="lbl">{L("לייבא בתור", "Import as")}</span>
              <div className="seg">
                <button type="button" aria-pressed={mode === "active"} onClick={() => setMode("active")}>{L("ספקים פעילים", "Active suppliers")}</button>
                <button type="button" aria-pressed={mode === "invited"} disabled={!canInvite} onClick={() => setMode("invited")}>{L("הזמנה לשאלון קליטה", "Invite to onboarding")}</button>
              </div>
            </div>
            {mode === "invited" && <label className="block w-64"><span className="lbl">{L("תבנית שאלון", "Form template")}</span><select name="templateId" className="sel" value={tpl} onChange={(e) => setTpl(e.target.value)}>{forms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
            <span className="flex-1" />
            <SubmitButton disabled={!sel.length}>{L(`ייבוא ${sel.length} שורות`, `Import ${sel.length} rows`)}</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
