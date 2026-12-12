import { redirect } from "next/navigation";
import Link from "next/link";
import { getRawCtx } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { LoginForm } from "../LoginForm";
import { LangSwitch } from "@/components/shell/LangSwitch";

export default async function LoginPage() {
  const ctx = await getRawCtx();
  if (ctx && (!ctx.user.mfaEnabled || ctx.session.mfaPassed)) redirect("/");
  const { L } = await getI18n();
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(420px,520px)]">
      <section className="relative hidden overflow-hidden border-e border-line lg:block">
        <div className="absolute inset-0" style={{ background: "radial-gradient(1200px 600px at 30% 20%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 60%), radial-gradient(900px 500px at 80% 90%, color-mix(in srgb, var(--accent-solid) 22%, transparent), transparent 60%)" }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="kicker">Payrail · Sabatier Group</div>
          <div className="max-w-[30ch]">
            <h1 className="text-[44px] leading-[1.02]">{L("כל ספק, כל חשבונית, כל שקל — בתור אחד.", "Every supplier, every invoice, every shekel — in one queue.")}</h1>
            <p className="mt-4 max-w-[52ch] text-[15px] text-ink-2">{L("קליטת ספקים, חוזים בחתימה דיגיטלית, שרשרת אישורים מחושבת ותשלומים עם הפרדת סמכויות.", "Supplier onboarding, digitally signed contracts, rule-based approval chains and payments with segregation of duties.")}</p>
          </div>
          <Link href="/welcome" className="text-[13px] text-ink-3 hover:text-ink">{L("איך זה עובד ←", "How it works →")}</Link>
        </div>
      </section>
      <section className="flex flex-col p-6 sm:p-10">
        <div className="flex justify-end"><LangSwitch /></div>
        <div className="m-auto w-full max-w-[360px]">
          <div className="mb-8">
            <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-accent-solid font-[family-name:var(--font-display)] text-lg font-semibold text-white shadow-[var(--edge)]">P</div>
            <h2 className="text-[24px]">{L("כניסה למערכת", "Sign in")}</h2>
            <p className="mt-1 text-ink-2">{L("ניהול ספקים, חוזים ותשלומים", "Suppliers, contracts and payments")}</p>
          </div>
          <LoginForm />
          <div className="mt-8 border-t border-line pt-5 text-[13px] text-ink-3">
            {L("ספק? ", "Supplier? ")}<Link className="text-accent hover:underline" href="/portal/login">{L("כניסה לפורטל הספקים", "Sign in to the supplier portal")}</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
