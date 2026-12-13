// Condition / action vocabulary for the rule builder (shared by server and client).
import { CATEGORIES, DEPARTMENTS, ENTITY_TYPES, DOC_TYPES } from "@/lib/status";
import { ROLE_LABELS, type Role } from "@/lib/perms";

export type FieldType = "number" | "enum" | "bool";
export type FieldDef = { key: string; he: string; en: string; type: FieldType; options?: { value: string; he: string; en: string }[]; unitHe?: string; unitEn?: string };

export const FIELDS: FieldDef[] = [
  { key: "total_amount", he: "סכום כולל (₪)", en: "Total amount (₪)", type: "number", unitHe: "₪ · דולר מומר לפי שער", unitEn: "₪ · USD converted at rate" },
  { key: "amount_before_vat", he: "סכום לפני מע״מ", en: "Amount before VAT", type: "number" },
  { key: "currency", he: "מטבע", en: "Currency", type: "enum", options: ["ILS", "USD", "EUR"].map((c) => ({ value: c, he: c, en: c })) },
  { key: "department", he: "מחלקה", en: "Department", type: "enum", options: DEPARTMENTS.map(([v, he, en]) => ({ value: v, he, en })) },
  { key: "supplier.category", he: "קטגוריית ספק", en: "Supplier category", type: "enum", options: CATEGORIES.map(([v, he, en]) => ({ value: v, he, en })) },
  { key: "supplier.entityType", he: "סוג ישות", en: "Entity type", type: "enum", options: Object.entries(ENTITY_TYPES).map(([v, [he, en]]) => ({ value: v, he, en })) },
  { key: "supplier.age_days", he: "ותק ספק (ימים)", en: "Supplier age (days)", type: "number" },
  { key: "supplier.foreign", he: "ספק חו״ל", en: "Foreign supplier", type: "bool" },
];

export const OPS: Record<FieldType, { value: string; he: string; en: string }[]> = {
  number: [
    { value: "gt", he: "גדול מ־", en: "greater than" }, { value: "gte", he: "גדול או שווה ל־", en: "at least" },
    { value: "lt", he: "קטן מ־", en: "less than" }, { value: "lte", he: "קטן או שווה ל־", en: "at most" },
    { value: "eq", he: "שווה ל־", en: "equals" }, { value: "neq", he: "שונה מ־", en: "not equal" },
  ],
  enum: [
    { value: "eq", he: "שווה ל־", en: "is" }, { value: "neq", he: "שונה מ־", en: "is not" },
    { value: "in", he: "אחד מ־", en: "is one of" }, { value: "not_in", he: "אף אחד מ־", en: "is none of" },
  ],
  bool: [{ value: "eq", he: "הוא", en: "is" }],
};

export const APPROVER_ROLES = [
  { value: "legal", he: "יועץ משפטי", en: "Legal counsel" },
  { value: "cfo", he: "סמנכ״ל כספים", en: "CFO" },
  { value: "ceo", he: "מנכ״ל", en: "CEO" },
];
export const STEPS = [
  { value: "manager", he: "מנהל מחלקה", en: "Department manager" },
  { value: "legal", he: "יועץ משפטי", en: "Legal counsel" },
  { value: "finance", he: "מנהל כספים", en: "Finance manager" },
  { value: "cfo", he: "סמנכ״ל כספים", en: "CFO" },
  { value: "ceo", he: "מנכ״ל", en: "CEO" },
];
export const POSITIONS = [
  { value: "before_finance", he: "לפני כספים", en: "Before finance" },
  { value: "after_finance", he: "אחרי כספים", en: "After finance" },
  { value: "end", he: "בסוף השרשרת", en: "At the end" },
];
export const ACTION_TYPES = [
  { value: "add_approver", he: "הוספת מאשר", en: "Add approver" },
  { value: "skip_step", he: "דילוג על שלב", en: "Skip step" },
  { value: "notify", he: "התראה", en: "Notify" },
  { value: "block", he: "חסימה", en: "Block" },
  { value: "require_doc", he: "דרישת מסמך", en: "Require document" },
];
export const DOC_OPTIONS = Object.entries(DOC_TYPES).map(([v, [he, en]]) => ({ value: v, he, en }));
export const NOTIFY_ROLES = (["finmgr", "cfo", "ceo", "admin", "vendor", "legal"] as Role[]).map((r) => ({ value: r, he: ROLE_LABELS[r][0], en: ROLE_LABELS[r][1] }));

export type Cond = { field: string; op: string; value: unknown };
export type Act = { type: string; role?: string; position?: string; step?: string; channel?: string; message?: string; doc?: string };

export type Opt = { value: string; he: string; en: string };
export const lbl = (o: Opt | undefined, l: "he" | "en") => (o ? (l === "en" ? o.en : o.he) : "");

export function condText(c: Cond, l: "he" | "en") {
  const f = FIELDS.find((x) => x.key === c.field);
  if (!f) return c.field;
  const op = OPS[f.type].find((o) => o.value === c.op);
  const v = Array.isArray(c.value) ? c.value.map((x) => lbl(f.options?.find((o) => o.value === x), l) || String(x)).join(", ")
    : f.type === "bool" ? (c.value === true || c.value === "true" ? (l === "en" ? "yes" : "כן") : (l === "en" ? "no" : "לא"))
    : f.type === "number" ? Number(c.value).toLocaleString("en-US") : lbl(f.options?.find((o) => o.value === c.value), l) || String(c.value);
  return `${l === "en" ? f.en : f.he} ${lbl(op, l)} ${v}`;
}
export function actText(a: Act, l: "he" | "en") {
  const t = lbl(ACTION_TYPES.find((x) => x.value === a.type), l);
  if (a.type === "add_approver") return `${t}: ${lbl(APPROVER_ROLES.find((x) => x.value === a.role), l)} · ${lbl(POSITIONS.find((x) => x.value === a.position), l)}`;
  if (a.type === "skip_step") return `${t}: ${lbl(STEPS.find((x) => x.value === a.step), l)}`;
  if (a.type === "notify") {
    const ch = a.channel === "app" ? (l === "en" ? "in-app" : "באפליקציה") : (l === "en" ? "email" : "אימייל");
    const who = a.role ? lbl(NOTIFY_ROLES.find((x) => x.value === a.role), l) || a.role : "";
    return `${t}: ${ch}${who ? ` ${l === "en" ? "→" : "←"} ${who}` : ""}`;
  }
  if (a.type === "block") return `${t}${a.message ? `: ${a.message}` : ""}`;
  if (a.type === "require_doc") return `${t}: ${lbl(DOC_OPTIONS.find((x) => x.value === a.doc), l)}`;
  return a.type;
}

