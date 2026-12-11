// Form template shape — the onboarding wizard reads Invitation.formSnapshot = template.steps:
// [{ key, title, titleEn, fields: [{ key, label, labelEn, type, required, options?, showIf? }] }]
export const FIXED_STEPS = ["business", "contact", "tax", "bank", "documents", "agreement", "review"] as const;
export const NO_FIELD_STEPS = ["documents", "agreement", "review"];
export const FIELD_TYPES = ["text", "email", "phone", "number", "israeli_id", "select", "date", "textarea", "checkbox"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
/** Fields the onboarding → supplier record mapping depends on: can be relabelled, not removed or made optional. */
export const CORE_FIELDS = ["legalName", "legalId", "contactName", "email", "bankName", "holderName", "accountNumber", "branch", "iban", "swift"];

export type FField = { key: string; label: string; labelEn: string; type: FieldType; required: boolean; options?: string[]; showIf?: { field: string; equals: string } };
export type FStep = { key: string; title: string; titleEn: string; fields: FField[] };

export const TYPE_LABELS: Record<FieldType, [string, string]> = {
  text: ["טקסט", "Text"], email: ["אימייל", "Email"], phone: ["טלפון", "Phone"], number: ["מספר", "Number"], israeli_id: ["ח.פ / ת.ז (בדיקת ספרת ביקורת)", "Israeli ID (check digit)"],
  select: ["בחירה מרשימה", "Select"], date: ["תאריך", "Date"], textarea: ["טקסט ארוך", "Long text"], checkbox: ["תיבת סימון", "Checkbox"],
};

/** Validate + normalize a template's steps. Returns an error code or the clean steps. */
export function cleanSteps(raw: unknown, prevCore: string[]): { ok: true; steps: FStep[] } | { ok: false; error: [string, string] } {
  if (!Array.isArray(raw)) return { ok: false, error: ["מבנה טופס לא תקין", "Invalid form structure"] };
  const steps: FStep[] = [];
  const keys = new Set<string>();
  for (const s of raw as FStep[]) {
    const key = String(s?.key ?? "").trim();
    if (!/^[a-z][a-z0-9_]*$/i.test(key)) return { ok: false, error: [`מפתח שלב לא תקין: ${key}`, `Invalid step key: ${key}`] };
    if (steps.some((x) => x.key === key)) return { ok: false, error: [`שלב כפול: ${key}`, `Duplicate step: ${key}`] };
    const title = String(s.title ?? "").trim(), titleEn = String(s.titleEn ?? "").trim();
    if (!title) return { ok: false, error: [`לשלב ${key} חסרה כותרת`, `Step ${key} needs a title`] };
    const fields: FField[] = [];
    if (!NO_FIELD_STEPS.includes(key)) {
      for (const f of Array.isArray(s.fields) ? s.fields : []) {
        const fk = String(f?.key ?? "").trim();
        if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(fk)) return { ok: false, error: [`מפתח שדה לא תקין: "${fk}" (אותיות לועזיות, ספרות, _)`, `Invalid field key: "${fk}" (letters, digits, _)`] };
        if (keys.has(fk)) return { ok: false, error: [`מפתח שדה כפול: ${fk}`, `Duplicate field key: ${fk}`] };
        const type = (FIELD_TYPES as readonly string[]).includes(f.type) ? f.type : "text";
        const label = String(f.label ?? "").trim();
        if (!label) return { ok: false, error: [`לשדה ${fk} חסרה תווית`, `Field ${fk} needs a label`] };
        const out: FField = { key: fk, label, labelEn: String(f.labelEn ?? "").trim() || label, type, required: !!f.required };
        if (type === "select") {
          const opts = (Array.isArray(f.options) ? f.options : []).map((o) => String(o).trim()).filter(Boolean);
          if (!opts.length) return { ok: false, error: [`לשדה בחירה ${fk} נדרשות אפשרויות`, `Select field ${fk} needs options`] };
          out.options = [...new Set(opts)];
        }
        if (f.showIf?.field) {
          if (!keys.has(f.showIf.field)) return { ok: false, error: [`התנאי של ${fk} מפנה לשדה שאינו מופיע לפניו`, `${fk}'s condition must reference an earlier field`] };
          out.showIf = { field: String(f.showIf.field), equals: String(f.showIf.equals ?? "") };
        }
        if (CORE_FIELDS.includes(fk)) out.required = true;
        keys.add(fk);
        fields.push(out);
      }
    }
    steps.push({ key, title, titleEn: titleEn || title, fields });
  }
  // fixed steps keep their relative order; custom steps must come before "documents"
  const fixedOrder = steps.map((s) => s.key).filter((k) => (FIXED_STEPS as readonly string[]).includes(k));
  if (FIXED_STEPS.some((k) => !fixedOrder.includes(k)) || fixedOrder.join() !== FIXED_STEPS.join()) return { ok: false, error: ["שלבי הבסיס חייבים להישאר בסדר הקבוע", "The base steps must stay in their fixed order"] };
  const docIdx = steps.findIndex((s) => s.key === "documents");
  if (steps.some((s, i) => !(FIXED_STEPS as readonly string[]).includes(s.key) && i > docIdx)) return { ok: false, error: ["שלבים מותאמים חייבים להופיע לפני שלב המסמכים", "Custom steps must come before the documents step"] };
  const missing = prevCore.filter((k) => !keys.has(k));
  if (missing.length) return { ok: false, error: [`שדות ליבה לא ניתנים להסרה: ${missing.join(", ")}`, `Core fields can't be removed: ${missing.join(", ")}`] };
  return { ok: true, steps };
}

export const fieldKeys = (steps: FStep[]) => steps.flatMap((s) => (s.fields ?? []).map((f) => f.key));
