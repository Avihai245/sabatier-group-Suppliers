"use client";
import { useEffect, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { mfaBeginAction, mfaEnableAction } from "@/app/(auth)/actions";

export function MfaEnroll({ next = "" }: { next?: string }) {
  const { L } = useI18n();
  const [d, setD] = useState<{ secret: string; qr: string } | null>(null);
  useEffect(() => { mfaBeginAction().then(setD); }, []);
  if (!d) return <div className="skeleton mt-5 h-[220px] w-[220px]" />;
  return (
    <div className="mt-5 space-y-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={d.qr} alt="QR" width={200} height={200} className="rounded-lg bg-white p-2" />
      <div className="text-[12px] text-ink-3">{L("או הזינו ידנית:", "Or enter manually:")} <code className="ltr select-all text-ink-2">{d.secret}</code></div>
      <ActionForm action={mfaEnableAction} className="flex gap-2">
        <input type="hidden" name="secret" value={d.secret} />
        <input type="hidden" name="next" value={next} />
        <input name="code" inputMode="numeric" required maxLength={7} className="inp ltr text-center tracking-[0.3em]" placeholder="000000" />
        <SubmitButton>{L("הפעלה", "Enable")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
