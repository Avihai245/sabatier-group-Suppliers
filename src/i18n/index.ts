// Bilingual UI (Hebrew RTL / English LTR). Strings are written inline as pairs: L("עברית", "English").
// No key files to keep in sync — every screen owns its copy.
import { cookies } from "next/headers";

export type Locale = "he" | "en";
export type LFn = (he: string, en: string) => string;

export async function getLocale(): Promise<Locale> {
  const c = await cookies();
  return c.get("lang")?.value === "en" ? "en" : "he";
}

export async function getI18n() {
  const locale = await getLocale();
  const L: LFn = (he, en) => (locale === "en" ? en : he);
  return { locale, L, dir: locale === "en" ? ("ltr" as const) : ("rtl" as const) };
}
