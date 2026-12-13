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

/** One-off templates hold the PDF of a contract sent with "upload a PDF and send"; they are hidden from template lists. */
export const ONE_OFF_NOTE = "__one_off__";
export const isOneOff = (t: { note: string | null }) => t.note === ONE_OFF_NOTE;
