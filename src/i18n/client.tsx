"use client";
import { createContext, useContext } from "react";
import type { Locale, LFn } from "./index";

const Ctx = createContext<Locale>("he");
export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}
export function useI18n() {
  const locale = useContext(Ctx);
  const L: LFn = (he, en) => (locale === "en" ? en : he);
  return { locale, L, dir: locale === "en" ? "ltr" : "rtl" };
}
