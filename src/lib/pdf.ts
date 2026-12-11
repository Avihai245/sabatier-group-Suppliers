import "server-only";
import fs from "fs/promises";
import path from "path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

const FONT_DIR = path.resolve(process.cwd(), "assets/fonts");

/**
 * fontkit (pdf-lib's layout engine for custom fonts) reverses the whole glyph run when the first strong-script letter
 * of a string is RTL, which scrambles the visual order produced by `visual()` (fully reversed Hebrew lines, reversed
 * Latin/number runs in mixed lines). Text drawn here is already in visual order, so force left-to-right layout.
 */
function ltrLayout(font: PDFFont) {
  const f = (font as unknown as { embedder?: { font?: { layout: (...a: unknown[]) => unknown; __ltr?: boolean } } }).embedder?.font;
  if (!f || f.__ltr) return font;
  const orig = f.layout.bind(f);
  f.layout = (str: unknown, features?: unknown) => orig(str, features ?? [], undefined, undefined, "ltr");
  f.__ltr = true;
  return font;
}

export async function newPdf() {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = ltrLayout(await doc.embedFont(await fs.readFile(path.join(FONT_DIR, "DejaVuSans.ttf")), { subset: true }));
  const bold = ltrLayout(await doc.embedFont(await fs.readFile(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")), { subset: true }));
  return { doc, regular, bold };
}

export async function loadPdf(bytes: Uint8Array | Buffer) {
  const doc = await PDFDocument.load(bytes);
  doc.registerFontkit(fontkit);
  const regular = ltrLayout(await doc.embedFont(await fs.readFile(path.join(FONT_DIR, "DejaVuSans.ttf")), { subset: true }));
  const bold = ltrLayout(await doc.embedFont(await fs.readFile(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")), { subset: true }));
  return { doc, regular, bold };
}

const HEB = /[֐-׿]/;
const STRONG_LTR = /[A-Za-z0-9@]/;

/**
 * pdf-lib draws glyphs left→right. For Hebrew lines we produce the visual order:
 * runs are reversed, Hebrew characters inside a run are reversed, Latin/number runs keep their order.
 */
export function visual(text: string) {
  if (!HEB.test(text)) return text;
  const runs: { rtl: boolean; s: string }[] = [];
  for (const ch of text) {
    const isR = HEB.test(ch), isL = STRONG_LTR.test(ch);
    const last = runs[runs.length - 1];
    if (!last) { runs.push({ rtl: !isL, s: ch }); continue; }
    if (isR && !last.rtl) runs.push({ rtl: true, s: ch });
    else if (isL && last.rtl) {
      // keep trailing neutrals with the RTL run, start a new LTR run
      runs.push({ rtl: false, s: ch });
    } else last.s += ch;
  }
  // neutrals at the end of an LTR run that precede Hebrew (or end the line) belong to the RTL flow,
  // e.g. the full stop in "עד 11.12.2027." must sit to the left of the date
  if (runs.length && !runs[runs.length - 1].rtl) runs.push({ rtl: true, s: "" });
  for (let i = 0; i < runs.length - 1; i++) {
    if (!runs[i].rtl && runs[i + 1].rtl) {
      const m = runs[i].s.match(/[^A-Za-z0-9@%/-]+$/);
      if (m) { runs[i].s = runs[i].s.slice(0, -m[0].length); runs[i + 1].s = m[0] + runs[i + 1].s; }
    }
    // a currency sign directly before a number stays attached to it ("₪8,500")
    if (runs[i].rtl && !runs[i + 1].rtl && /^[0-9]/.test(runs[i + 1].s)) {
      const m = runs[i].s.match(/[₪$€£]$/);
      if (m) { runs[i].s = runs[i].s.slice(0, -1); runs[i + 1].s = m[0] + runs[i + 1].s; }
    }
  }
  const mirror: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "<": ">", ">": "<", "«": "»", "»": "«" };
  return runs.filter((r) => r.s).reverse().map((r) => (r.rtl ? [...r.s].reverse().map((c) => mirror[c] ?? c).join("") : r.s)).join("");
}

/** Draw a line aligned to the right edge for Hebrew (RTL) or left for Latin text. */
export function drawLine(page: PDFPage, text: string, o: { x: number; y: number; width: number; font: PDFFont; size: number; rtl?: boolean; color?: [number, number, number] }) {
  const rtl = o.rtl ?? HEB.test(text);
  const t = visual(text);
  const w = o.font.widthOfTextAtSize(t, o.size);
  page.drawText(t, { x: rtl ? o.x + o.width - w : o.x, y: o.y, size: o.size, font: o.font, color: rgb(...(o.color ?? [0.1, 0.12, 0.15])) });
}

/** Word-wrap a paragraph to a width; returns logical lines. */
export function wrap(text: string, font: PDFFont, size: number, width: number) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const t = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** Simple one-page document (certificates, demo invoices, generated agreements). */
export async function simpleDoc(o: { title: string; lines: string[]; footer?: string; rtl?: boolean }) {
  const { doc, regular, bold } = await newPdf();
  let page = doc.addPage([595, 842]);
  const M = 56, W = 595 - M * 2;
  let y = 842 - M - 10;
  drawLine(page, o.title, { x: M, y, width: W, font: bold, size: 18, rtl: o.rtl });
  y -= 34;
  for (const raw of o.lines) {
    for (const ln of wrap(raw, regular, 11, W)) {
      if (y < M + 30) { page = doc.addPage([595, 842]); y = 842 - M; }
      drawLine(page, ln, { x: M, y, width: W, font: regular, size: 11, rtl: o.rtl });
      y -= 18;
    }
    y -= 6;
  }
  if (o.footer) drawLine(page, o.footer, { x: M, y: M - 20, width: W, font: regular, size: 8, rtl: o.rtl, color: [0.45, 0.5, 0.56] });
  return Buffer.from(await doc.save());
}
