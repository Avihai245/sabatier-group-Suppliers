import { redirect } from "next/navigation";
import { getCtx } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { SetupForm } from "./SetupForm";

export default async function SetupPage() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (ctx.realRole !== "admin" || ctx.org.setupDone) redirect("/");
  const { L } = await getI18n();
  const o = ctx.org;
  return (
    <div className="mx-auto max-w-2xl p-6 py-12">
      <div className="kicker mb-2">{L("הקמת ארגון", "Organization setup")}</div>
      <h1 className="text-[28px]">{L("כמה פרטים לפני שמתחילים", "A few details before we start")}</h1>
      <p className="mt-2 text-ink-2">{L("ניתן לשנות הכל אחר כך בהגדרות מערכת.", "Everything can be changed later in Settings.")}</p>
      <SetupForm org={{ name: o.name, nameEn: o.nameEn ?? "", legalId: o.legalId ?? "", vatRate: o.vatRate, defaultTerms: o.defaultTerms, usdRate: o.usdRate, brandColor: o.brandColor, welcomeText: o.welcomeText ?? "", currency: o.defaultCurrency }} />
    </div>
  );
}
