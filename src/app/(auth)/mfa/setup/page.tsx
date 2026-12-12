import { redirect } from "next/navigation";
import { getRawCtx } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { MfaEnroll } from "@/components/shell/MfaEnroll";

export default async function MfaSetupPage() {
  const ctx = await getRawCtx();
  if (!ctx) redirect("/login");
  if (ctx.user.mfaEnabled) redirect("/");
  const { L } = await getI18n();
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="card-raised w-full max-w-[440px] p-7">
        <div className="kicker mb-2">{L("נדרש אימות דו־שלבי", "Two-factor authentication required")}</div>
        <h2 className="text-[20px]">{L("התפקיד שלך כולל הרשאת תשלום או אימות בנק", "Your role can pay or verify bank details")}</h2>
        <p className="mt-2 text-ink-2">{L("הארגון מחייב MFA לתפקידים אלה. סרקו את הקוד באפליקציית אימות (Google Authenticator, 1Password וכו׳).", "Your organization requires MFA for these roles. Scan the code with an authenticator app.")}</p>
        <MfaEnroll next="/" />
      </div>
    </div>
  );
}
