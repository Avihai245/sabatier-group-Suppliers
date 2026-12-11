// Client-safe helpers for supplier onboarding forms: field types, validation, conditional logic, labels.
// Used by the internal suppliers module and the public onboarding wizard.
import { ENTITY_TYPES } from "@/lib/status";

export type FieldOption = string | { value: string; label?: string; labelEn?: string };
export type ShowIf =
  | string // "entityType=foreign" | "entityType!=foreign"
  | { key?: string; field?: string; value?: unknown; eq?: unknown; equals?: unknown; neq?: unknown; notEquals?: unknown; in?: unknown[]; notIn?: unknown[]; filled?: boolean };
export type FormField = { key: string; label: string; labelEn?: string; type?: string; required?: boolean; options?: FieldOption[]; showIf?: ShowIf | null; placeholder?: string; hint?: string; hintEn?: string };
export type FormStep = { key: string; title: string; titleEn?: string; fields?: FormField[] };
export type Answers = Record<string, string>;

export const SPECIAL_STEPS = ["documents", "agreement", "review"];

/** Israeli ID / company number check digit (9 digits, Luhn variant). */
export function israeliIdValid(raw: string) {
  const v = String(raw ?? "").replace(/\D/g, "");
  if (!v || v.length > 9 || v.length < 5) return false;
  const id = v.padStart(9, "0");
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(id[i]) * ((i % 2) + 1);
    if (d > 9) d -= 9;
    sum += d;
  }
  return sum % 10 === 0 && /[1-9]/.test(id);
}

export const emailValid = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v ?? "").trim());
export const phoneValid = (v: string) => {
  const s = String(v ?? "").trim();
  if (!/^\+?[\d\s\-().]+$/.test(s)) return false;
  const d = s.replace(/\D/g, "");
  return d.length >= 9 && d.length <= 15;
};
export const numberValid = (v: string) => /^-?\d+(\.\d+)?$/.test(String(v ?? "").replace(/[,\s]/g, ""));

function readCond(c: ShowIf): { key: string; op: "eq" | "neq" | "in" | "notIn" | "filled"; val: unknown } | null {
  if (typeof c === "string") {
    const m = c.match(/^\s*([\w.]+)\s*(!=|==|=)\s*(.*)$/);
    if (!m) return { key: c.trim(), op: "filled", val: true };
    const vals = m[3].split("|").map((x) => x.trim());
    if (m[2] === "!=") return { key: m[1], op: vals.length > 1 ? "notIn" : "neq", val: vals.length > 1 ? vals : vals[0] };
    return { key: m[1], op: vals.length > 1 ? "in" : "eq", val: vals.length > 1 ? vals : vals[0] };
  }
  const key = c.key ?? c.field;
  if (!key) return null;
  if (c.in) return { key, op: "in", val: c.in };
  if (c.notIn) return { key, op: "notIn", val: c.notIn };
  if (c.neq !== undefined || c.notEquals !== undefined) return { key, op: "neq", val: c.neq ?? c.notEquals };
  if (c.filled !== undefined) return { key, op: "filled", val: c.filled };
  const v = c.value ?? c.eq ?? c.equals;
  if (Array.isArray(v)) return { key, op: "in", val: v };
  return { key, op: "eq", val: v };
}

/** Conditional display: a field with showIf is shown only when the condition on another answer holds. */
export function visible(f: FormField, a: Answers) {
  if (!f.showIf) return true;
  const c = readCond(f.showIf);
  if (!c) return true;
  const cur = String(a[c.key] ?? "");
  switch (c.op) {
    case "eq": return cur === String(c.val ?? "");
    case "neq": return cur !== String(c.val ?? "");
    case "in": return (c.val as unknown[]).map(String).includes(cur);
    case "notIn": return !(c.val as unknown[]).map(String).includes(cur);
    case "filled": return c.val ? cur.trim() !== "" : cur.trim() === "";
  }
}

/** Validate one field. Returns a bilingual error or null. */
export function fieldError(f: FormField, value: string | undefined, a: Answers, L: (he: string, en: string) => string): string | null {
  if (!visible(f, a)) return null;
  const v = String(value ?? "").trim();
  if (!v) return f.required ? L("שדה חובה", "Required") : null;
  switch (f.type) {
    case "email": return emailValid(v) ? null : L("כתובת אימייל לא תקינה", "Invalid email address");
    case "phone": return phoneValid(v) ? null : L("מספר טלפון לא תקין", "Invalid phone number");
    case "number": return numberValid(v) ? null : L("יש להזין ספרות בלבד", "Digits only");
    case "israeli_id":
      if (a.entityType === "foreign") return null;
      return israeliIdValid(v) ? null : L("מספר ח.פ / ע.מ / ת.ז לא תקין (ספרת ביקורת)", "Invalid Israeli ID (check digit)");
    case "date": return isNaN(new Date(v).getTime()) ? L("תאריך לא תקין", "Invalid date") : null;
    case "select": {
      const opts = (f.options ?? []).map(optValue);
      return opts.length && !opts.includes(v) ? L("יש לבחור מהרשימה", "Choose from the list") : null;
    }
  }
  return null;
}

export function stepErrors(step: FormStep, a: Answers, L: (he: string, en: string) => string) {
  const out: Record<string, string> = {};
  for (const f of step.fields ?? []) {
    const e = fieldError(f, a[f.key], a, L);
    if (e) out[f.key] = e;
  }
  return out;
}

export const optValue = (o: FieldOption) => (typeof o === "string" ? o : o.value);
export function optLabel(f: FormField, o: FieldOption, locale: "he" | "en") {
  if (typeof o !== "string") return (locale === "en" ? o.labelEn || o.label : o.label) || o.value;
  if (f.key === "entityType" && ENTITY_TYPES[o]) return locale === "en" ? ENTITY_TYPES[o][1] : ENTITY_TYPES[o][0];
  if (f.key === "withholdingRate" && /^\d+(\.\d+)?$/.test(o)) return `${o}%`;
  return o;
}
export const fieldLabel = (f: FormField, locale: "he" | "en") => (locale === "en" ? f.labelEn || f.label : f.label);
export const stepTitle = (s: FormStep, locale: "he" | "en") => (locale === "en" ? s.titleEn || s.title : s.title);

/** Display value of an answer (select labels resolved). */
export function answerText(f: FormField, v: string | undefined, locale: "he" | "en") {
  if (!v) return "—";
  if (f.options?.length) {
    const o = f.options.find((x) => optValue(x) === v);
    if (o) return optLabel(f, o, locale);
  }
  return v;
}

export function countFields(steps: FormStep[]) {
  return steps.reduce((n, s) => n + (s.fields?.length ?? 0), 0);
}

export function parseSteps(json: string | null | undefined): FormStep[] {
  try {
    const v = JSON.parse(json || "[]");
    return Array.isArray(v) ? (v as FormStep[]) : [];
  } catch {
    return [];
  }
}

/** Bank code from a label like "לאומי (10)" → "10". */
export function bankCodeOf(name: string | undefined | null) {
  const m = String(name ?? "").match(/\((\d{1,3})\)/);
  return m ? m[1] : null;
}
export const bankNameOf = (name: string | undefined | null) => String(name ?? "").replace(/\s*\(\d{1,3}\)\s*$/, "").trim();

export type AltForm = { steps: FormStep[]; docs: string[] } | null;

/**
 * The form the supplier actually fills. A foreign supplier (no Israeli ID) answering a domestic template — or the
 * reverse — gets the matching template's business/tax/bank fields and documents. Special steps are always present;
 * the agreement step only when a contract template is attached, the documents step only when documents are required.
 */
export function effectiveForm(o: { steps: FormStep[]; entity: string | null; docs: string[]; foreign: AltForm; domestic: AltForm; hasContract: boolean; answers: Answers }) {
  const wantForeign = o.answers.entityType ? o.answers.entityType === "foreign" : o.entity === "foreign";
  const isForeign = o.entity === "foreign";
  let steps = o.steps, docs = o.docs;
  const alt = wantForeign !== isForeign ? (wantForeign ? o.foreign : o.domestic) : null;
  if (alt) {
    steps = o.steps.map((s) => alt.steps.find((x) => x.key === s.key && !SPECIAL_STEPS.includes(s.key)) ?? s);
    const keep = o.docs.filter((d) => ["insurance", "other", "bank_ownership"].includes(d));
    docs = [...new Set([...alt.docs, ...keep])];
  }
  const fieldSteps = steps.filter((s) => !SPECIAL_STEPS.includes(s.key));
  const out: FormStep[] = [...fieldSteps];
  const title = (k: string) => o.steps.find((s) => s.key === k);
  if (docs.length) out.push(title("documents") ?? { key: "documents", title: "מסמכים", titleEn: "Documents", fields: [] });
  if (o.hasContract) out.push(title("agreement") ?? { key: "agreement", title: "הסכם", titleEn: "Agreement", fields: [] });
  out.push(title("review") ?? { key: "review", title: "סקירה ושליחה", titleEn: "Review & submit", fields: [] });
  return { steps: out, docs };
}

/** Document types whose certificate must carry a validity date. */
export const DATED_DOCS = ["books", "withholding", "insurance", "w8"];
