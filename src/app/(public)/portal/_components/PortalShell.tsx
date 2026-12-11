"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Home, FilePlus2, ListChecks, Wallet, FolderOpen, Landmark, UserRound, LogOut, Menu, X } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { portalLogout } from "../login/actions";

type Props = { org: { name: string; brand: string; initials: string }; supplier: { name: string; number: string; actor: string }; badges: Record<string, number>; children: React.ReactNode };

const ITEMS = [
  { href: "/portal", he: "בית", en: "Home", Icon: Home, mobile: true },
  { href: "/portal/requests", he: "הדרישות שלי", en: "My requests", short: ["דרישות", "Requests"], Icon: ListChecks, mobile: true, badge: "requests" },
  { href: "/portal/new", he: "דרישה חדשה", en: "New request", short: ["הגשה", "Submit"], Icon: FilePlus2, mobile: true, primary: true },
  { href: "/portal/payments", he: "תשלומים", en: "Payments", Icon: Wallet, mobile: true, badge: "payments" },
  { href: "/portal/documents", he: "מסמכים וחוזים", en: "Documents & contracts", short: ["מסמכים", "Documents"], Icon: FolderOpen, badge: "documents" },
  { href: "/portal/bank", he: "פרטי בנק", en: "Bank details", Icon: Landmark, badge: "bank" },
  { href: "/portal/profile", he: "פרופיל", en: "Profile", Icon: UserRound },
] as const;

export function PortalShell({ org, supplier, badges, children }: Props) {
  const { L, locale } = useI18n();
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const active = (href: string) => (href === "/portal" ? path === "/portal" : path === href || path.startsWith(href + "/"));
  const label = (i: (typeof ITEMS)[number], short = false) => (short && "short" in i ? (locale === "en" ? i.short[1] : i.short[0]) : locale === "en" ? i.en : i.he);
  const moreActive = ITEMS.filter((i) => !("mobile" in i)).some((i) => active(i.href));
  const moreBadge = ITEMS.filter((i) => !("mobile" in i) && "badge" in i).reduce((s, i) => s + (badges[(i as { badge: string }).badge] ?? 0), 0);

  return (
    <div className="portal-shell min-h-screen pb-[calc(76px+env(safe-area-inset-bottom))] md:pb-10">
      <header className="sticky top-0 z-40 border-b border-line bg-[color-mix(in_srgb,var(--canvas)_88%,transparent)] backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 md:px-6">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] font-[family-name:var(--font-display)] text-[13px] font-semibold text-white shadow-[var(--edge)]" style={{ background: `linear-gradient(145deg, ${org.brand}, var(--accent-solid))` }}>{org.initials}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-medium leading-tight">{org.name}</div>
            <div className="truncate text-[11.5px] text-ink-3">{L("פורטל ספקים", "Supplier portal")} · {supplier.name}</div>
          </div>
          <div className="hidden items-center gap-2 md:flex">
            <LangSwitch />
            <form action={portalLogout}><button className="btn btn-ghost btn-sm" type="submit"><LogOut size={15} strokeWidth={1.6} />{L("יציאה", "Sign out")}</button></form>
          </div>
          <div className="md:hidden"><button type="button" className="btn btn-ghost btn-icon" aria-label={L("תפריט", "Menu")} onClick={() => setMore(true)}><Menu size={18} strokeWidth={1.6} /></button></div>
        </div>
        <nav className="mx-auto hidden max-w-5xl px-4 md:block md:px-6">
          <div className="tabs border-b-0">
            {ITEMS.map((i) => {
              const n = "badge" in i ? badges[i.badge] ?? 0 : 0;
              return (
                <Link key={i.href} href={i.href} className="tab" aria-current={active(i.href) ? "page" : undefined}>
                  <i.Icon size={15} strokeWidth={1.6} />{label(i)}
                  {n > 0 && <span className="num rounded-full bg-warn-bg px-1.5 text-[11px] text-warn-ink">{n}</span>}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5 md:px-6 md:py-7">{children}</main>

      {/* phone: bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[color-mix(in_srgb,var(--surface)_94%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label={L("ניווט הפורטל", "Portal navigation")}>
        <div className="grid grid-cols-5">
          {ITEMS.filter((i) => "mobile" in i).map((i) => {
            const n = "badge" in i ? badges[i.badge] ?? 0 : 0;
            const on = active(i.href);
            return (
              <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={clsx("relative flex h-[64px] flex-col items-center justify-center gap-1 text-[11px]", on ? "text-ink" : "text-ink-3")}>
                {"primary" in i ? (
                  <span className={clsx("grid h-9 w-12 place-items-center rounded-xl text-white shadow-[var(--edge)]", on ? "bg-accent-solid-hover" : "bg-accent-solid")}><i.Icon size={18} strokeWidth={1.8} /></span>
                ) : (
                  <span className={clsx("grid h-7 w-12 place-items-center rounded-full", on && "bg-accent-100")}><i.Icon size={18} strokeWidth={1.6} className={on ? "text-accent" : ""} /></span>
                )}
                <span className={clsx(on && "font-medium")}>{label(i, true)}</span>
                {n > 0 && <span className="num absolute top-1.5 start-[calc(50%+6px)] rounded-full bg-warn-bg px-1.5 text-[10px] leading-4 text-warn-ink">{n}</span>}
              </Link>
            );
          })}
          <button type="button" onClick={() => setMore(true)} className={clsx("relative flex h-[64px] flex-col items-center justify-center gap-1 text-[11px]", moreActive ? "text-ink" : "text-ink-3")}>
            <span className={clsx("grid h-7 w-12 place-items-center rounded-full", moreActive && "bg-accent-100")}><Menu size={18} strokeWidth={1.6} className={moreActive ? "text-accent" : ""} /></span>
            <span>{L("עוד", "More")}</span>
            {moreBadge > 0 && <span className="num absolute top-1.5 start-[calc(50%+6px)] rounded-full bg-warn-bg px-1.5 text-[10px] leading-4 text-warn-ink">{moreBadge}</span>}
          </button>
        </div>
      </nav>

      {more && (
        <div className="fixed inset-0 z-50 md:hidden" style={{ background: "var(--scrim)" }} onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <div className="card-raised fade-in absolute inset-x-0 bottom-0 rounded-b-none px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">
            <div className="mb-2 flex items-center gap-3 border-b border-line pb-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{supplier.name}</div>
                <div className="truncate text-[12px] text-ink-3"><span className="ltr">{supplier.number}</span> · {supplier.actor}</div>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={L("סגירה", "Close")} onClick={() => setMore(false)}><X size={18} strokeWidth={1.6} /></button>
            </div>
            <ul>
              {ITEMS.map((i) => {
                const n = "badge" in i ? badges[i.badge] ?? 0 : 0;
                return (
                  <li key={i.href}>
                    <Link href={i.href} className={clsx("flex h-12 items-center gap-3 rounded-lg px-2 text-[15px]", active(i.href) ? "bg-accent-100 text-ink" : "text-ink-2")}>
                      <i.Icon size={18} strokeWidth={1.6} /> <span className="flex-1">{label(i)}</span>
                      {n > 0 && <span className="num rounded-full bg-warn-bg px-2 text-[12px] text-warn-ink">{n}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
              <LangSwitch />
              <form action={portalLogout}><button className="btn btn-ghost" type="submit"><LogOut size={16} strokeWidth={1.6} />{L("יציאה", "Sign out")}</button></form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
