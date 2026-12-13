// Invoice reading (src/lib/extract.ts) against realistic text layouts — no server needed:  node scripts/qa/extract.test.js
// Fixtures are the text a PDF yields for common Israeli invoicing tools (Morning / Green Invoice, iCount, Rivhit) in the
// three shapes extraction produces: logical order, logical order with the number LEFT of the label (RTL tables read
// left to right), and visual order (Hebrew words reversed, numbers intact).
const path = require("path");
const { spawnSync } = require("child_process");

// extract.ts is TypeScript and imports "server-only": re-run under tsx with the react-server condition.
if (!process.execArgv.some((a) => a.includes("react-server"))) {
  const r = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", __filename], { stdio: "inherit", cwd: path.resolve(__dirname, "../..") });
  process.exit(r.status ?? 1);
}

const { parseInvoiceText } = require(path.resolve(__dirname, "../../src/lib/extract.ts"));

// visual order as a glyph-by-glyph PDF delivers it: word order reversed, Hebrew letters reversed, numbers intact
const HEB = /[֐-׿]/;
const visual = (t) => t.split("\n").map((l) => l.split(" ").reverse().map((w) => (HEB.test(w) ? [...w].reverse().join("") : w)).join(" ")).join("\n");

const FIX = [
  {
    name: "Chromium/HTML invoice (number left of label, ₪ prefix)",
    text: `אורבן מדיה בע"מ
, תל אביב3 · רח' הברזל 514123456 ח.פ.
24017 חשבונית מס מספר
10/12/2026 תאריך:
לכבוד: סבטייר גרופ בע"מ
תיאורסכום
ניהול קמפיין דיגיטלי - דצמבר4,000.00
₪ 4,000.00 סה"כ לפני מע"מ:
₪ 720.00 :18% מע"מ
₪ 4,720.00 סה"כ לתשלום:`,
    want: { invoiceNumber: "24017", invoiceDate: "2026-12-10", amountBeforeVat: 4000, vatAmount: 720, total: 4720, currency: "ILS" },
  },
  {
    name: "Table export (label and amount glued)",
    text: `24030 חשבונית מס
תאריך11/12/2026
סה"כ לפני מע"מ3,000.00
מע"מ540.00
סה"כ לתשלום3,540.00`,
    want: { invoiceNumber: "24030", invoiceDate: "2026-12-11", amountBeforeVat: 3000, vatAmount: 540, total: 3540 },
  },
  {
    name: "Morning / Green Invoice — logical order",
    text: `סטודיו לומן
עוסק מורשה 201884772
חשבונית מס 20145
מקור
תאריך: 08/12/2026
לכבוד: סבטייר גרופ בע"מ
פירוט כמות מחיר סה"כ
ניהול סושיאל דצמבר 1 6,500.00 6,500.00
סה"כ לפני מע"מ 6,500.00
מע"מ 18% 1,170.00
סה"כ לתשלום ₪7,670.00
הופק ע"י מורנינג`,
    want: { invoiceNumber: "20145", invoiceDate: "2026-12-08", amountBeforeVat: 6500, vatAmount: 1170, total: 7670, currency: "ILS" },
  },
  {
    name: "Morning / Green Invoice — visual order",
    text: visual(`חשבונית מס 20146
תאריך: 09/12/2026
סה"כ לפני מע"מ 2,250.00
מע"מ 18% 405.00
סה"כ לתשלום ₪2,655.00`),
    want: { invoiceNumber: "20146", invoiceDate: "2026-12-09", amountBeforeVat: 2250, vatAmount: 405, total: 2655, currency: "ILS" },
  },
  {
    name: "iCount — number left of label",
    text: `iCount
30022 :חשבונית מס/קבלה מס'
03.12.2026 :תאריך הפקה
₪ 12,000.00 סכום ביניים
₪ 2,160.00 (18%) מע"מ
₪ 14,160.00 סה"כ כולל מע"מ`,
    want: { invoiceNumber: "30022", invoiceDate: "2026-12-03", amountBeforeVat: 12000, vatAmount: 2160, total: 14160, currency: "ILS" },
  },
  {
    name: "iCount — visual order",
    text: visual(`חשבונית מס / קבלה מס' 30023
תאריך הפקה: 04/12/2026
סכום ביניים: 1,000.00 ₪
מע"מ (18%): 180.00 ₪
סה"כ כולל מע"מ: 1,180.00 ₪`),
    want: { invoiceNumber: "30023", invoiceDate: "2026-12-04", amountBeforeVat: 1000, vatAmount: 180, total: 1180, currency: "ILS" },
  },
  {
    name: "Rivhit — label column, amounts on the next line",
    text: `רווחית
חשבונית מס מספר: 5012
העתק
תאריך
11/12/2026
סה"כ חייב במע"מ
3,200.00
מע"מ 18%
576.00
סה"כ לתשלום
3,776.00`,
    want: { invoiceNumber: "5012", invoiceDate: "2026-12-11", amountBeforeVat: 3200, vatAmount: 576, total: 3776 },
  },
  {
    name: "Rivhit — 'סה\"כ מע\"מ' line and due date that must not be read as the invoice date",
    text: `חשבונית מס 7781 מקור
לתשלום עד: 31/01/2027
תאריך: 15/12/2026
סה"כ לפני מע"מ: 10,000.00
סה"כ מע"מ: 1,800.00
סה"כ לתשלום: 11,800.00`,
    want: { invoiceNumber: "7781", invoiceDate: "2026-12-15", amountBeforeVat: 10000, vatAmount: 1800, total: 11800 },
  },
  {
    name: "Receipt (קבלה) — number left of label",
    text: `R-777 קבלה מספר
12/12/2026 תאריך:
₪ 18,746.78 סה"כ לפני מע"מ:
₪ 3,374.42 :18% מע"מ
₪ 22,121.20 סה"כ לתשלום:`,
    want: { invoiceNumber: "R-777", invoiceDate: "2026-12-12", amountBeforeVat: 18746.78, vatAmount: 3374.42, total: 22121.2 },
  },
  {
    name: "English invoice",
    text: `Urban Media Ltd
Tax Invoice No. INV-5521
Date: 11/12/2026
Subtotal: 2,500.00
VAT 18%: 450.00
Total: 2,950.00`,
    want: { invoiceNumber: "INV-5521", invoiceDate: "2026-12-11", amountBeforeVat: 2500, vatAmount: 450, total: 2950 },
  },
  {
    name: "Foreign USD invoice without VAT",
    text: `NorthWind Data Inc.
Invoice # NW-4410
Invoice date: 2026-12-01
Total due: $8,600.00 USD`,
    want: { invoiceNumber: "NW-4410", invoiceDate: "2026-12-01", total: 8600, currency: "USD" },
  },
];

let fail = 0;
for (const f of FIX) {
  const got = parseInvoiceText(f.text);
  const bad = Object.entries(f.want).filter(([k, v]) => (typeof v === "number" ? Math.abs((got[k] ?? NaN) - v) > 0.005 : got[k] !== v));
  if (bad.length) fail++;
  console.log(`${bad.length ? "FAIL" : "PASS"}  ${f.name}${bad.length ? `  — ${bad.map(([k, v]) => `${k}: want ${v}, got ${got[k]}`).join("; ")}` : ""}`);
}
console.log(`\nextract: ${FIX.length - fail}/${FIX.length} passed${fail ? ` · ${fail} FAILED` : ""}`);
process.exit(fail ? 1 : 0);
