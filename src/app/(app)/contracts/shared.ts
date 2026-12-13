// Shared (client + server) helpers of the contracts module: display labels derived at render time, and the
// marker of one-off templates (created by "upload a PDF and send" without "save as a template").

type Role = "supplier" | "company" | "third" | "sender";
type Locale = "he" | "en";

const ROLE_NAMES: Record<Role, [string, string]> = {
  supplier: ["ספק", "Supplier"],
  company: ["החברה", "Company"],
  third: ["יועץ משפטי", "Legal counsel"],
  sender: ["השולח · מילוי מראש", "Sender · pre-fill"],
};
/** Hebrew labels the app itself writes as a signer's label (template defaults) — anything else is the user's own text. */
const DEFAULT_ROLE_HE: Record<Role, string[]> = {
  supplier: ["ספק"],
  company: ["החברה", "מנהל ספקים", "מנהל ספקים (החברה)", "מנהל/ת ספקים"],
  third: ["יועץ משפטי", "יועץ/ת משפטי/ת"],
  sender: ["השולח · מילוי מראש", "השולח"],
};
const TYPE_NAMES: Record<string, [string, string]> = {
  signature: ["חתימה", "Signature"],
  name: ["שם מלא", "Full name"],
  date: ["תאריך", "Date"],
  legalId: ["ח.פ / ע.מ", "Company ID"],
  text: ["טקסט קבוע", "Fixed text"],
  input: ["טקסט למילוי", "Text to fill in"],
  checkbox: ["תיבת סימון", "Checkbox"],
};

export const roleName = (role: string, locale: Locale) => ROLE_NAMES[role as Role]?.[locale === "en" ? 1 : 0] ?? role;
export const typeName = (type: string, locale: Locale) => TYPE_NAMES[type]?.[locale === "en" ? 1 : 0] ?? type;

/** A signer's label as shown to the user: the default Hebrew role labels are translated in English mode. */
export function signerDisplay(role: string, label: string | undefined | null, locale: Locale) {
  const l = (label ?? "").trim();
  if (!l) return roleName(role, locale);
  if (locale === "en" && DEFAULT_ROLE_HE[role as Role]?.includes(l)) return roleName(role, "en");
  return l;
}

/** A field's label as shown to the user. Labels the app generated in Hebrew ("חתימת ספק", "שם מלא · ספק"…) are
 *  re-derived from the field's type and party in English mode; labels the user typed are shown as typed. */
export function fieldDisplay(f: { type: string; signer: string; label?: string }, locale: Locale, signerLabel?: string) {
  const l = (f.label ?? "").trim();
  const auto = `${typeName(f.type, locale)} · ${signerDisplay(f.signer, signerLabel, locale)}`;
  if (!l) return auto;
  if (locale !== "en" || !/[֐-׿]/.test(l)) return l;
  const roles = new Set([...(DEFAULT_ROLE_HE[f.signer as Role] ?? []), ROLE_NAMES[f.signer as Role]?.[0], signerLabel].filter(Boolean) as string[]);
  const typeHe = TYPE_NAMES[f.type]?.[0];
  // a bare default type name ("שם מלא", "תאריך", "חתימה") is a generated label too
  if (l === typeHe || (f.type === "signature" && l === "חתימה דיגיטלית")) return typeName(f.type, locale);
  for (const r of roles) if (l === `${typeHe} · ${r}` || l === `חתימת ${r}` || l === `שם מלא · ${r}` || l === `תאריך · ${r}`) return auto;
  return l;
}

/** Placeholders a template's body text can hold. Stored as {{codes}} (what the PDF renderer fills in); in the editor
 *  they are shown as named tokens — «שם הספק» — and converted back to codes only when the text is saved. */
export const BODY_VARS: { key: string; he: string; en: string }[] = [
  { key: "supplier", he: "שם הספק", en: "Supplier name" },
  { key: "legalId", he: "ח.פ / ע.מ של הספק", en: "Supplier company ID" },
  { key: "org", he: "שם החברה", en: "Company name" },
  { key: "terms", he: "תנאי תשלום (ימים)", en: "Payment terms (days)" },
  { key: "value", he: "שווי / תמורה", en: "Value" },
  { key: "from", he: "תחילת התוקף", en: "Valid from" },
  { key: "to", he: "סוף התוקף", en: "Valid to" },
  { key: "number", he: "מספר החוזה", en: "Contract number" },
];
export const bodyToken = (v: { he: string; en: string }, locale: Locale) => `«${locale === "en" ? v.en : v.he}»`;
/** Stored text → editor text: {{supplier}} → «שם הספק». Unknown codes are left as written. */
export const bodyToTokens = (body: string, locale: Locale) =>
  body.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => { const v = BODY_VARS.find((x) => x.key === k); return v ? bodyToken(v, locale) : m; });
/** Editor text → stored text: «שם הספק» / «Supplier name» → {{supplier}}. Other «quoted» text is left as written. */
export const bodyToCodes = (text: string) =>
  text.replace(/«([^«»\n]{1,40})»/g, (m, name: string) => {
    const n = name.trim().toLowerCase();
    const v = BODY_VARS.find((x) => x.he === name.trim() || x.en.toLowerCase() === n);
    return v ? `{{${v.key}}}` : m;
  });

/** One-off templates hold the PDF of a contract sent with "upload a PDF and send"; they are hidden from template lists. */
export const ONE_OFF_NOTE = "__one_off__";
export const isOneOff = (t: { note: string | null }) => t.note === ONE_OFF_NOTE;
