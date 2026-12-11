import { redirect } from "next/navigation";
import { getPortalSupplier } from "@/lib/portal";
import { getI18n } from "@/i18n";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { LoginFlow } from "./LoginFlow";
import { BLOCKED_STATUSES } from "../_lib/ctx";

export const metadata = { title: "Payrail · פורטל ספקים · Supplier portal" };

export default async function PortalLogin({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const sp = await searchParams;
  const sup = await getPortalSupplier();
  if (sup && sup.portalEnabled && !BLOCKED_STATUSES.includes(sup.status)) redirect("/portal");
  const { L, locale } = await getI18n();
  const org = sup?.organization;
  return (
    <div className="flex min-h-screen flex-col px-5 py-5 sm:px-10">
      <div className="flex items-center justify-between">
        <div className="kicker">Payrail · {L("פורטל ספקים", "Supplier portal")}</div>
        <LangSwitch />
      </div>
      <div className="m-auto w-full max-w-[380px] py-10">
        <div className="mb-8">
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-accent-solid font-[family-name:var(--font-display)] text-lg font-semibold text-white shadow-[var(--edge)]">P</div>
          <h1 className="text-[26px] leading-tight">{L("כניסה לפורטל הספקים", "Supplier portal sign-in")}</h1>
          <p className="mt-1.5 text-[14px] text-ink-2">{L("הגשת דרישות תשלום, מעקב אחר אישורים ותשלומים, מסמכים וחוזים — במקום אחד.", "Submit payment requests, track approvals and payments, documents and contracts — in one place.")}</p>
        </div>
        {(sp.closed || (sup && org)) && <div className="notice notice-warn mb-4">{L("הגישה לפורטל סגורה כרגע. לפרטים פנו לאיש הקשר שלכם בחברה.", "Portal access is currently closed. Please contact your company representative.")}</div>}
        <LoginFlow />
        <p className="mt-8 border-t border-line pt-5 text-[12.5px] text-ink-3">{locale === "en" ? "Every sensitive action (such as changing bank details) asks for a fresh code." : "כל פעולה רגישה (כמו שינוי פרטי בנק) דורשת קוד אימות נוסף."}</p>
      </div>
    </div>
  );
}
