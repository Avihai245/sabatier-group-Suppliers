"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";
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
        <span className={clsx("absolute top-[2px] grid h-4 w-4 place-items-center rounded-full bg-surface shadow transition-all", on ? "start-[18px]" : "start-[2px]")}>
          {on && <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden className="text-accent"><path d="M2.5 6.2l2.3 2.3 4.7-4.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        </span>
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

type NavItem = { href: string; label: string };
type NavGroup = { label: string; items: NavItem[] };
/**
 * Grouped settings menu. Desktop: a sticky column beside the page. Phone: one disclosure button that names the current
 * section and opens the same grouped list (nothing scrolls sideways).
 */
export function SettingsNav({ overview, groups, title }: { overview: NavItem | null; groups: NavGroup[]; title: string }) {
  const path = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path, sp]);
  const all = [...(overview ? [overview] : []), ...groups.flatMap((g) => g.items)];
  const active = (href: string) => {
    const [p, q] = href.split("?");
    if (p === "/settings") return path === "/settings";
    if (!(path === p || path.startsWith(p + "/"))) return false;
    // /settings/workflow and /settings/workflow?tab=rules are separate entries
    const tab = sp.get("tab") ?? "";
    const want = new URLSearchParams(q ?? "").get("tab");
    return want ? tab === want : !all.some((i) => i.href === `${p}?tab=${tab}`);
  };
  const current = all.find((i) => active(i.href));
  const link = (i: NavItem) => (
    <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined}
      className={clsx("flex min-h-9 items-center rounded-lg px-2.5 py-1.5 text-[13.5px] transition-colors", active(i.href) ? "bg-accent-100 font-medium text-ink shadow-[var(--edge)]" : "text-ink-2 hover:bg-fill hover:text-ink")}>
      {i.label}
    </Link>
  );
  const list = (
    <div className="space-y-4">
      {overview && <div>{link(overview)}</div>}
      {groups.map((g) => (
        <div key={g.label} role="group" aria-label={g.label}>
          <div className="mb-1 px-2.5 text-[11.5px] font-medium text-ink-3">{g.label}</div>
          <div className="space-y-0.5">{g.items.map(link)}</div>
        </div>
      ))}
    </div>
  );
  return (
    <nav aria-label={title} data-testid="settings-nav" className="mb-5 lg:sticky lg:top-20 lg:mb-0">
      <div className="lg:hidden">
        <button type="button" className="btn w-full justify-between" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="truncate"><span className="text-ink-3">{title} · </span>{current?.label ?? title}</span>
          <span aria-hidden className={clsx("transition-transform", open && "rotate-180")}>▾</span>
        </button>
        {open && <div className="card mt-2 p-2">{list}</div>}
      </div>
      <div className="hidden lg:block">{list}</div>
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

export type RowMenuItem = { label: string; formId: string; confirm?: string; danger?: boolean };
/**
 * "⋯" row menu. Each item submits a form that lives in the row (always mounted, usually hidden), so the action's
 * result toast and refresh still arrive after the menu closes. Rendered in a portal so table scrolling never clips it.
 */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (e.type === "keydown" ? (e as KeyboardEvent).key === "Escape" : !menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const away = () => setOpen(false);
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    window.addEventListener("resize", away); window.addEventListener("scroll", away, true);
    menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); window.removeEventListener("resize", away); window.removeEventListener("scroll", away, true); };
  }, [open]);
  if (!items.length) return null;
  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    if (r) {
      const rtl = document.documentElement.dir === "rtl";
      const below = window.innerHeight - r.bottom > 48 * items.length + 16;
      setPos({ position: "fixed", ...(below ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }), ...(rtl ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, r.left) }) });
    }
    setOpen((o) => !o);
  };
  return (
    <>
      <button ref={btn} type="button" className="btn btn-ghost btn-sm btn-icon" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={toggle}>⋯</button>
      {open && createPortal(
        <div ref={menu} role="menu" aria-label={label} className="card-raised fade-in z-[80] min-w-[180px] p-1" style={pos}>
          {items.map((i) => (
            <button key={i.formId} type="button" role="menuitem"
              className={clsx("flex w-full items-center rounded-md px-3 py-2 text-start text-[13.5px] hover:bg-fill focus:bg-fill focus:outline-none", i.danger ? "text-bad-ink" : "text-ink")}
              onClick={() => {
                if (i.confirm && !window.confirm(i.confirm)) return;
                (document.getElementById(i.formId) as HTMLFormElement | null)?.requestSubmit();
                setOpen(false);
                btn.current?.focus();
              }}>{i.label}</button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
