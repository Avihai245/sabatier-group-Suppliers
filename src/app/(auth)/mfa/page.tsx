import { redirect } from "next/navigation";
import { getRawCtx } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { MfaForm } from "./MfaForm";

export default async function MfaPage() {
  const ctx = await getRawCtx();
  if (!ctx) redirect("/login");
  if (!ctx.user.mfaEnabled || ctx.session.mfaPassed) redirect("/");
  const { L } = await getI18n();
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="card-raised w-full max-w-[380px] p-7">
        <div className="kicker mb-2">{L("אימות דו־שלבי", "Two-factor authentication")}</div>
        <h2 className="text-[20px]">{L("הזינו את הקוד מאפליקציית האימות", "Enter the code from your authenticator app")}</h2>
        <MfaForm />
      </div>
    </div>
  );
}
