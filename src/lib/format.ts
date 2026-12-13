// Formatting helpers. Numbers, ids and amounts are always Latin digits (spec §12).
import type { Locale } from "@/i18n";

const SYM: Record<string, string> = { ILS: "₪", USD: "$", EUR: "€", GBP: "£" };

export function money(n: number | null | undefined, cur = "ILS", opts: { decimals?: boolean } = {}) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const neg = n < 0;
  const v = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: opts.decimals ? 2 : 0, maximumFractionDigits: opts.decimals ? 2 : 0 });
  return (neg ? "-" : "") + (SYM[cur] ?? cur + " ") + v;
}

export function num(n: number | null | undefined, d = 0) {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
}

export function pct(n: number | null | undefined, d = 0) {
  if (n === null || n === undefined || !isFinite(n)) return "—";
  return num(n, d) + "%";
}

const MONTHS_HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthNames = (l: Locale) => (l === "en" ? MONTHS_EN : MONTHS_HE);

/** "2026-09" → "ספטמבר 2026" / "September 2026" */
export function monthLabel(ym: string | null | undefined, l: Locale) {
  if (!ym) return "—";
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return `${monthNames(l)[m - 1]} ${y}`;
}

export function ym(d: Date = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function addMonths(ymStr: string, n: number) {
  const [y, m] = ymStr.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return ym(d);
}

export function date(d: Date | string | null | undefined) {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  if (isNaN(x.getTime())) return "—";
  return `${String(x.getDate()).padStart(2, "0")}.${String(x.getMonth() + 1).padStart(2, "0")}.${x.getFullYear()}`;
}

export function dateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  return `${date(x)} ${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
}

/** Relative time: "לפני 3 ימים" / "3 days ago" */
export function ago(d: Date | string | null | undefined, l: Locale) {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  const s = Math.round((Date.now() - x.getTime()) / 1000);
  const fut = s < 0;
  const a = Math.abs(s);
  const he = l !== "en";
  const fmt = (n: number, heU: string, heP: string, enU: string) => {
    if (he) return fut ? `בעוד ${n === 1 ? heU : n + " " + heP}` : `לפני ${n === 1 ? heU : n + " " + heP}`;
    return fut ? `in ${n} ${enU}${n === 1 ? "" : "s"}` : `${n} ${enU}${n === 1 ? "" : "s"} ago`;
  };
  if (a < 60) return he ? "עכשיו" : "just now";
  if (a < 3600) return fmt(Math.round(a / 60), "דקה", "דקות", "minute");
  if (a < 86400) return fmt(Math.round(a / 3600), "שעה", "שעות", "hour");
  if (a < 86400 * 30) return fmt(Math.round(a / 86400), "יום", "ימים", "day");
  return date(x);
}

export function daysBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function initials(name: string) {
  const parts = name.replace(/["׳'״]/g, "").split(/\s+/).filter((w) => w.length > 1);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || name.slice(0, 2);
}

export function termsLabel(days: number, l: Locale) {
  if (!days) return l === "en" ? "Immediate" : "מיידי";
  return l === "en" ? `Net ${days}` : `שוטף+${days}`;
}
