"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { reauthAction } from "@/app/(auth)/actions";

/** Accessible on/off switch (tokens only). Works inside forms via a hidden input when `name` is set. */
export function Switch({ on, onChange, name, disabled, label, submit }: { on: boolean; onChange?: (v: boolean) => void; name?: string; disabled?: boolean; label?: string; submit?: boolean }) {
  return (
    <>
      {name && <input type="hidden" name={name} value={on ? "on" : "off"} />}
      <button
        type={submit ? "submit" : "button"} role="switch" aria-checked={on} aria-label={label} disabled={disabled}
        onClick={() => onChange?.(!on)}
        className={clsx("relative inline-block h-[22px] w-[38px] shrink-0 rounded-full border border-line transition-colors disabled:opacity-50", on ? "bg-accent" : "bg-fill-2")}
      >
        <span className={clsx("absolute top-[2px] h-4 w-4 rounded-full bg-surface shadow transition-all", on ? "start-[18px]" : "start-[2px]")} />
      </button>
    </>
  );
}

/** Inline password re-authentication (spec §11). Shown next to a blocked sensitive action. */
export function ReauthBox({ compact }: { compact?: boolean }) {
  const { L } = useI18n();
  return (
    <ActionForm action={reauthAction} className={clsx("flex flex-wrap items-center gap-2", !compact && "notice notice-warn")}>
      {!compact && (
        <div className="min-w-[220px] flex-1">
          <div className="font-medium">{L("נדרש אימות מחדש", "Re-authentication required")}</div>
          <div className="text-[12.5px] opacity-90">{L("שינוי הרשאות, פרטי בנק וייצוא מסה דורשים הזנת סיסמה (בתוקף ל־15 דקות).", "Permission changes, bank details and mass export require your password (valid for 15 minutes).")}</div>
        </div>
      )}
      <input type="password" name="password" required autoComplete="current-password" className="inp inp-sm w-48" placeholder={L("סיסמה", "Password")} aria-label={L("סיסמה", "Password")} />
      <SubmitButton size="sm">{L("אימות", "Confirm")}</SubmitButton>
    </ActionForm>
  );
}

export type NavTab = { href: string; label: string };
export function SettingsNav({ tabs }: { tabs: NavTab[] }) {
  const path = usePathname();
  const active = (href: string) => (href === "/settings" ? path === "/settings" : path === href || path.startsWith(href + "/"));
  return (
    <nav className="tabs mb-6 overflow-x-auto" aria-label="settings">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className="tab whitespace-nowrap" aria-current={active(t.href) ? "page" : undefined}>{t.label}</Link>
      ))}
    </nav>
  );
}

type FormAction = (prev: import("@/lib/action").ActionResult, fd: FormData) => Promise<import("@/lib/action").ActionResult>;
/** A switch that posts its new value ("on"/"off" in field `on`) to a server action immediately. */
export function ToggleForm({ action, on, fields = {}, label, disabled }: { action: FormAction; on: boolean; fields?: Record<string, string>; label?: string; disabled?: boolean }) {
  return (
    <ActionForm action={action} className="inline-flex">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input type="hidden" name="on" value={on ? "off" : "on"} />
      <Switch on={on} submit label={label} disabled={disabled} />
    </ActionForm>
  );
}
