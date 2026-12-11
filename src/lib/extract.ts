// Invoice data extraction. INTERFACE OWNED BY THE SUPPLIER PORTAL MODULE (implement body there).
// Text PDFs: real text extraction (unpdf) + bilingual regexes. Hebrew may come out in logical order or in
// visual order (PDFs drawn glyph-by-glyph left→right, like ours), so every line is read in both directions.
// Images: no OCR → confidence 0 and the supplier types the fields manually.
import "server-only";

export type Extracted = { invoiceNumber?: string; invoiceDate?: string; amountBeforeVat?: number; vatAmount?: number; total?: number; currency?: "ILS" | "USD"; confidence: number; text?: string };

const VAT_RATE = 18;
const HEB = /[֐-׿]/;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Extract invoice fields from a PDF/image buffer (text PDFs: real extraction; images: best effort / empty). */
export async function extractInvoice(buf: Buffer, mime: string): Promise<Extracted> {
  const isPdf = mime === "application/pdf" || buf.subarray(0, 5).toString("latin1") === "%PDF-";
  if (!isPdf) return { confidence: 0 };
  let text = "";
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const out = await extractText(pdf, { mergePages: true });
    text = Array.isArray(out.text) ? out.text.join("\n") : out.text;
  } catch {
    return { confidence: 0 };
  }
  if (!text.trim()) return { confidence: 0, text: "" };
  return { ...parseInvoiceText(text), text: text.slice(0, 4000) };
}

// ───────────── parsing (pure, exported for testing) ─────────────

const reverse = (s: string) => [...s].reverse().join("");
/** Normalise Hebrew punctuation variants (geresh/gershayim, quotes) so labels match consistently. */
const norm = (s: string) => s.replace(/[׳'`’]/g, "׳").replace(/[״"“”]/g, "״").replace(/[‎‏‪-‮]/g, "").replace(/\s+/g, " ").trim();

/** A number like 24,068.00 / 24068 / 1.234,50 → 24068 */
function parseAmount(raw: string): number | undefined {
  let s = raw.replace(/[^\d.,-]/g, "");
  if (!s) return undefined;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); // European
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return isFinite(n) && n >= 0 && n < 1e10 ? r2(n) : undefined;
}

const AMT = String.raw`(?:[₪$]|ILS|USD|NIS|ש״ח)?\s*(-?\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|-?\d+(?:\.\d{1,2})?)(?![\d.,]*\d)`;

/** Each candidate line in its readable orientation(s). Visual-order Hebrew lines are reversed back. */
function candidates(text: string) {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = norm(raw);
    if (!l) continue;
    out.push(l);
    if (HEB.test(l)) out.push(reverse(l));
  }
  return out;
}

function validDate(y: number, m: number, d: number) {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function findDate(s: string): string | null {
  let m = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) { const v = validDate(+m[1], +m[2], +m[3]); if (v) return v; }
  m = s.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](20\d{2}|\d{2})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const v = validDate(y, +m[2], +m[1]); // Israeli / European: day first
    if (v) return v;
  }
  return null;
}

// Labels (logical order). Order matters: "before VAT" is tested before "VAT", "total" lines that say "before" are excluded.
const L_BEFORE = /(סה״כ\s*לפני\s*מע״מ|לפני\s*מע״מ|סכום\s*לפני\s*מע״מ|סכום\s*ביניים|subtotal|sub-total|amount\s*before\s*vat|net\s*amount|total\s*before\s*vat|total\s*excl(?:uding|\.)?\s*vat)/i;
const L_VAT = /(מע״מ|\bvat\b|\btax\b)/i;
const L_TOTAL = /(סה״כ\s*לתשלום|סה״כ\s*כולל\s*מע״מ|סך\s*הכל|סה״כ|total\s*due|amount\s*due|grand\s*total|total\s*incl(?:uding|\.)?\s*vat|balance\s*due|\btotal\b)/i;
const L_DATE = /(תאריך(?:\s*(?:חשבונית|הפקה|מסמך))?|invoice\s*date|date\s*of\s*issue|issue\s*date|\bdate\b)/i;
const L_INVNO = [
  /invoice\s*(?:number|no\.?|num\.?|#)\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{0,24})/i,
  /tax\s*invoice\s*#?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{0,24})/i,
  /invoice\s*#\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{0,24})/i,
  /חשבונית(?:\s*מס)?(?:\s*\/\s*קבלה)?\s*(?:מס(?:׳|פר)?\.?)?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{0,24})/,
  /מספר\s*חשבונית\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{0,24})/,
];

/** Amount on a line after its label (the last number on the line that is not a percentage). */
function amountAfter(line: string, label: RegExp): number | undefined {
  const m = line.match(label);
  if (!m || m.index === undefined) return undefined;
  let rest = line.slice(m.index + m[0].length).replace(/\d+(?:\.\d+)?\s*%/g, " ");
  rest = rest.replace(/^[^\d₪$A-Z-]*/i, "");
  const re = new RegExp(AMT, "g");
  let last: number | undefined;
  for (const x of rest.matchAll(re)) { const v = parseAmount(x[1]); if (v !== undefined) last = v; }
  return last;
}

export function parseInvoiceText(text: string): Omit<Extracted, "text"> {
  const lines = candidates(text);
  const all = lines.join("\n");
  const out: Omit<Extracted, "text"> = { confidence: 0 };

  // invoice number
  for (const re of L_INVNO) {
    for (const l of lines) {
      const m = l.match(re);
      if (m && /\d/.test(m[1]) && !findDate(m[1])) { out.invoiceNumber = m[1].replace(/[.\-/]+$/, ""); break; }
    }
    if (out.invoiceNumber) break;
  }

  // date: labelled first, then any date in the document
  for (const l of lines) {
    if (L_DATE.test(l) && !/(due|valid|תוקף|לתשלום\s*עד|פירעון)/i.test(l)) { const d = findDate(l); if (d) { out.invoiceDate = d; break; } }
  }
  if (!out.invoiceDate) for (const l of lines) { const d = findDate(l); if (d) { out.invoiceDate = d; break; } }

  // amounts
  for (const l of lines) {
    if (out.amountBeforeVat === undefined && L_BEFORE.test(l)) { const v = amountAfter(l, L_BEFORE); if (v !== undefined) { out.amountBeforeVat = v; continue; } }
    if (L_BEFORE.test(l)) continue;
    if (out.total === undefined && L_TOTAL.test(l) && !/(לפני|before|excl)/i.test(l)) {
      const v = amountAfter(l, L_TOTAL);
      if (v !== undefined) { out.total = v; continue; }
    }
    if (out.vatAmount === undefined && L_VAT.test(l) && !L_TOTAL.test(l.replace(/מע״מ|vat/gi, ""))) {
      const v = amountAfter(l, L_VAT);
      if (v !== undefined) out.vatAmount = v;
    }
  }

  // currency
  // currency: the total line decides when it names one; otherwise whichever the document mentions
  const USD = /\bUSD\b|\$|US\s*Dollars?|דולר/i, ILS = /₪|\bILS\b|\bNIS\b|ש״ח|שקל/i;
  const totalLine = lines.find((l) => L_TOTAL.test(l) && !L_BEFORE.test(l) && (USD.test(l) || ILS.test(l)));
  if (totalLine) out.currency = ILS.test(totalLine) ? "ILS" : "USD";
  else if (USD.test(all) && !ILS.test(all)) out.currency = "USD";
  else if (ILS.test(all)) out.currency = "ILS";

  return reconcile(out);
}

/** If two of the three amounts are known, compute the third (at 18%); then score confidence. */
function reconcile(e: Omit<Extracted, "text">): Omit<Extracted, "text"> {
  const { amountBeforeVat: b, vatAmount: v, total: t } = e;
  let consistent = false;
  if (b !== undefined && v !== undefined && t !== undefined) consistent = Math.abs(b + v - t) <= 1;
  else if (b !== undefined && t !== undefined) { e.vatAmount = r2(t - b); consistent = true; }
  else if (b !== undefined && v !== undefined) { e.total = r2(b + v); consistent = true; }
  else if (v !== undefined && t !== undefined) { e.amountBeforeVat = r2(t - v); consistent = true; }
  else if (t !== undefined && e.currency !== "USD") { e.amountBeforeVat = r2(t / (1 + VAT_RATE / 100)); e.vatAmount = r2(t - e.amountBeforeVat); }
  else if (b !== undefined && e.currency !== "USD") { e.vatAmount = r2(b * VAT_RATE / 100); e.total = r2(b + e.vatAmount); }

  // If all three were read but disagree, trust before-VAT + total (most prominent on invoices).
  if (!consistent && b !== undefined && v !== undefined && t !== undefined && Math.abs(b + v - t) > 1) e.vatAmount = r2(t - b);

  let score = 0;
  if (e.invoiceNumber) score += 0.2;
  if (e.invoiceDate) score += 0.15;
  const found = [b, v, t].filter((x) => x !== undefined).length;
  score += found * 0.15;
  if (consistent) score += 0.15;
  if (e.currency) score += 0.05;
  e.confidence = Math.min(1, r2(score));
  return e;
}
