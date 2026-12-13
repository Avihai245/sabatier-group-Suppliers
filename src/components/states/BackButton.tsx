"use client";
import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/client";

/** "Back" to the previous screen; without history (opened from a link) it goes to the dashboard. */
export function BackButton({ className = "btn btn-primary" }: { className?: string }) {
  const router = useRouter();
  const { L } = useI18n();
  return (
    <button type="button" className={className} onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}>
      {L("חזרה", "Back")}
    </button>
  );
}
