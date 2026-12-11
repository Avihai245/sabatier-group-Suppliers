import type { Metadata } from "next";
import { getLocale } from "@/i18n";
import { getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { setLang } from "@/app/actions/prefs";
import { Welcome } from "./Welcome";
import "./welcome.css";

export const metadata: Metadata = {
  title: "Payrail · ספקים, חוזים ותשלומים במקום אחד",
  description: "Vendor onboarding, e-signature, approvals and supplier payments for Sabatier Group.",
};

export default async function WelcomePage() {
  const locale = await getLocale();
  const ctx = await getCtx();
  const org = await db.organization.findFirst({ select: { name: true, nameEn: true } }).catch(() => null);
  async function toggleLang() {
    "use server";
    await setLang(locale === "he" ? "en" : "he");
  }
  return (
    <>
      {/* The scroll-craft engine stylesheet. Loaded only here; links out of this page are full loads. */}
      <link rel="stylesheet" href="/scrollcraft/scrollcraft.css" precedence="default" />
      <Welcome
        locale={locale}
        signedIn={!!ctx}
        orgName={(locale === "en" ? org?.nameEn : org?.name) || org?.name || "Sabatier Group"}
        toggleLang={toggleLang}
      />
    </>
  );
}
