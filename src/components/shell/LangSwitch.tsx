"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useI18n } from "@/i18n/client";
import { setLang } from "@/app/actions/prefs";

export function LangSwitch() {
  const { locale } = useI18n();
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <div className="seg" role="group" aria-label={locale === "en" ? "Language" : "שפה"}>
      <button disabled={p} aria-pressed={locale === "he"} onClick={() => start(async () => { await setLang("he"); router.refresh(); })}>עברית</button>
      <button disabled={p} aria-pressed={locale === "en"} onClick={() => start(async () => { await setLang("en"); router.refresh(); })}>English</button>
    </div>
  );
}
