// Israeli banks (Bank of Israel codes) — shared by the onboarding wizard and the portal bank-change form.
// Client-safe. An answer is stored as "<Hebrew name> (<code>)" so bankCodeOf()/bankNameOf() can split it again.

export type Bank = { code: string; he: string; en: string };

export const ISRAELI_BANKS: Bank[] = [
  { code: "12", he: "בנק הפועלים", en: "Bank Hapoalim" },
  { code: "10", he: "בנק לאומי", en: "Bank Leumi" },
  { code: "11", he: "בנק דיסקונט", en: "Discount Bank" },
  { code: "20", he: "בנק מזרחי טפחות", en: "Mizrahi Tefahot Bank" },
  { code: "31", he: "הבנק הבינלאומי", en: "First International Bank (FIBI)" },
  { code: "17", he: "בנק מרכנתיל דיסקונט", en: "Mercantile Discount Bank" },
  { code: "13", he: "בנק אגוד", en: "Union Bank (Igud)" },
  { code: "14", he: "בנק אוצר החייל", en: "Bank Otsar Ha-Hayal" },
  { code: "46", he: "בנק מסד", en: "Bank Massad" },
  { code: "52", he: "בנק פועלי אגודת ישראל", en: "Poalei Agudat Israel Bank" },
  { code: "26", he: "יובנק", en: "U-Bank" },
  { code: "54", he: "בנק ירושלים", en: "Bank of Jerusalem" },
  { code: "34", he: "בנק ערבי ישראלי", en: "Arab Israel Bank" },
  { code: "04", he: "בנק יהב", en: "Bank Yahav" },
  { code: "09", he: "בנק הדואר", en: "Postal Bank" },
  { code: "18", he: "וואן זירו הבנק הדיגיטלי", en: "One Zero Digital Bank" },
  { code: "22", he: "סיטיבנק", en: "Citibank" },
  { code: "23", he: "HSBC", en: "HSBC" },
];

const strip = (c: string) => c.replace(/^0+(?=\d)/, "");

export function bankByCode(code: string | null | undefined) {
  if (!code) return null;
  return ISRAELI_BANKS.find((b) => strip(b.code) === strip(String(code).trim())) ?? null;
}

export const bankLabel = (b: Bank, locale: "he" | "en") => `${locale === "en" ? b.en : b.he} (${b.code})`;

/** The stored answer for a bank: "בנק לאומי (10)". */
export const bankAnswer = (name: string, code: string) => `${name.trim()} (${code.trim()})`;

/** Split a stored answer back into name + code ("בנק לאומי (10)" → ["בנק לאומי", "10"]). */
export function parseBankAnswer(v: string | null | undefined): { name: string; code: string } {
  const m = String(v ?? "").match(/^(.*?)\s*\((\d{1,3})\)\s*$/);
  return m ? { name: m[1].trim(), code: m[2] } : { name: String(v ?? "").trim(), code: "" };
}
