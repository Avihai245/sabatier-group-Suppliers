"use client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { mfaVerifyAction } from "../actions";

export function MfaForm() {
  const { L } = useI18n();
  return (
    <ActionForm action={mfaVerifyAction} className="mt-5 space-y-4">
      <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus className="inp ltr h-12 text-center text-[20px] tracking-[0.4em]" placeholder="000000" />
      <SubmitButton size="lg" className="w-full">{L("אימות", "Verify")}</SubmitButton>
    </ActionForm>
  );
}
