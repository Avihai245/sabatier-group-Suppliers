"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import * as Icons from "lucide-react";
import type { NavGroup, NavItem } from "./nav";
import { useI18n } from "@/i18n/client";
import { setLang, setTheme, logout, viewAs } from "@/app/actions/prefs";
import { AiChat } from "@/components/ai/AiChat";

type Props = {
  groups: NavGroup[];
  bottom: NavItem[];
  counts: Record<string, number>;
  user: { name: string; email: string; role: string; realRole: string; roleLabel: string };
  org: { name: string; brand: string };
  roles: { key: string; label: string }[];
  canAi: boolean;
  children: React.ReactNode;
};

function Icon({ name, className }: { name: string; className?: string }) {
  const C = (Icons as unknown as Record<string, React.ComponentType<{ className?: string; strokeWidth?: number; size?: number }>>)[name] ?? Icons.Circle;
  return <C className={className} strokeWidth={1.6} size={17} />;
}

export function Shell({ groups, bottom, counts, user, org, roles, canAi, children }: Props) {
  const { L, locale } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState(false);
  useEffect(() => setOpen(false), [path]);

  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

  const NavLink = ({ i }: { i: NavItem }) => {
    const n = i.count ? counts[i.count] : 0;
    return (
      <Link href={i.href} aria-current={active(i.href) ? "page" : undefined}
        className={clsx("group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors",
          active(i.href) ? "bg-accent-100 text-ink font-medium shadow-[var(--edge)]" : "text-ink-2 hover:bg-fill hover:text-ink")}>
        <Icon name={i.icon} className={clsx("shrink-0", active(i.href) ? "text-accent" : "text-ink-3 group-hover:text-ink-2")} />
        <span className="min-w-0 flex-1 truncate">{locale === "en" ? i.en : i.he}</span>
        {n > 0 && (
          <span className={clsx("num rounded-full px-1.5 text-[11px] leading-[18px]",
            i.tone === "bad" ? "bg-bad-bg text-bad-ink" : i.tone === "warn" ? "bg-warn-bg text-warn-ink" : "bg-fill-2 text-ink-2")}>{n}</span>
        )}
      </Link>
    );
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
        <div className="grid h-9 w-9 place-items-center rounded-[10px] font-[family-name:var(--font-display)] text-[15px] font-semibold text-white shadow-[var(--edge)]" style={{ background: `linear-gradient(145deg, ${org.brand}, var(--accent-solid))` }}>P</div>
        <div className="min-w-0">
          <div className="font-[family-name:var(--font-display)] text-[14.5px] font-semibold leading-tight tracking-tight">Payrail</div>
          <div className="truncate text-[11.5px] text-ink-3">{org.name}</div>
        </div>
      </div>
      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 pb-4 pt-1">
        {groups.map((g) => (
          <div key={g.en}>
            <div className="px-2.5 pb-1.5 text-[11px] font-medium tracking-wide text-ink-3">{locale === "en" ? g.en : g.he}</div>
            <div className="space-y-0.5">{g.items.map((i) => <NavLink key={i.href} i={i} />)}</div>
          </div>
        ))}
      </nav>
      <div className="space-y-0.5 border-t border-line px-2.5 py-2.5">{bottom.map((i) => <NavLink key={i.href} i={i} />)}</div>
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* desktop sidebar on the start side (right in Hebrew, left in English) */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-[248px] border-e border-line bg-surface lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" style={{ background: "var(--scrim)" }} onClick={() => setOpen(false)}>
          <aside className="absolute inset-y-0 start-0 w-[270px] bg-surface shadow-[var(--e3)]" onClick={(e) => e.stopPropagation()}>{sidebar}</aside>
        </div>
      )}
      <div className="lg:ps-[248px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line px-3 backdrop-blur-md sm:px-5" style={{ background: "color-mix(in srgb, var(--canvas) 82%, transparent)" }}>
          <button className="btn btn-ghost btn-icon lg:hidden" onClick={() => setOpen(true)} aria-label="menu"><Icons.Menu size={18} strokeWidth={1.6} /></button>
          <Search />
          <div className="flex-1" />
          {user.realRole === "admin" && user.role !== "admin" && (
            <ViewAsBadge label={roles.find((r) => r.key === user.role)?.label ?? user.role} />
          )}
          {canAi && (
            <button className="btn btn-ghost btn-sm hidden sm:inline-flex" onClick={() => setChat(true)}>
              <Icons.Sparkles size={15} strokeWidth={1.6} className="text-accent" /> {L("שאל את Payrail", "Ask Payrail")}
            </button>
          )}
          <LangToggle />
          <ThemeToggle />
          <Link href="/notifications" className="btn btn-ghost btn-icon relative" aria-label={L("התראות", "Notifications")}>
            <Icons.Bell size={17} strokeWidth={1.6} />
            {counts.unread > 0 && <span className="num absolute -top-0.5 end-0.5 min-w-[17px] rounded-full bg-bad px-1 text-center text-[10px] leading-[17px] text-white">{counts.unread}</span>}
          </Link>
          <UserMenu user={user} roles={roles} />
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-3 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
      {canAi && <AiChat open={chat} onClose={() => setChat(false)} />}
    </div>
  );
}

function ViewAsBadge({ label }: { label: string }) {
  const { L } = useI18n();
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <div className="hidden items-center gap-2 rounded-full border border-[color-mix(in_srgb,var(--warn)_40%,transparent)] bg-warn-bg px-3 py-1 text-[12px] text-warn-ink md:flex">
      {L("צופה בתור", "Viewing as")} <b>{label}</b>
      <button disabled={p} className="underline" onClick={() => start(async () => { await viewAs("admin"); router.refresh(); })}>{L("חזרה ל־Admin", "Back to admin")}</button>
    </div>
  );
}

function LangToggle() {
  const { locale } = useI18n();
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <button className="btn btn-ghost btn-sm" disabled={p} aria-label="language" onClick={() => start(async () => { await setLang(locale === "en" ? "he" : "en"); router.refresh(); })}>
      <Icons.Languages size={15} strokeWidth={1.6} /> {locale === "en" ? "עב" : "EN"}
    </button>
  );
}

function ThemeToggle() {
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <button className="btn btn-ghost btn-icon" disabled={p} aria-label="theme" onClick={() => start(async () => {
      const cur = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      const next = cur === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      await setTheme(next); router.refresh();
    })}>
      <Icons.SunMoon size={17} strokeWidth={1.6} />
    </button>
  );
}

function UserMenu({ user, roles }: { user: Props["user"]; roles: Props["roles"] }) {
  const { L } = useI18n();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-fill" onClick={() => setOpen((x) => !x)}>
        <span className="avatar">{user.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
        <span className="hidden text-start leading-tight md:block">
          <span className="block text-[13px] font-medium">{user.name}</span>
          <span className="block text-[11.5px] text-ink-3">{user.roleLabel}</span>
        </span>
      </button>
      {open && (
        <div className="card-raised fade-in absolute end-0 top-12 z-40 w-72 p-2">
          <div className="px-2.5 py-2">
            <div className="font-medium">{user.name}</div>
            <div className="ltr text-[12px] text-ink-3">{user.email}</div>
          </div>
          <div className="my-1 border-t border-line" />
          <Link href="/settings/profile" className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13.5px] hover:bg-fill"><Icons.UserCog size={16} strokeWidth={1.6} />{L("פרופיל ואבטחה (MFA)", "Profile & security (MFA)")}</Link>
          {user.realRole === "admin" && (
            <div className="px-2.5 py-2">
              <div className="lbl">{L("צפייה בתור תפקיד", "View as role")}</div>
              <select className="sel inp-sm" value={user.role} onChange={async (e) => { await viewAs(e.target.value); setOpen(false); router.refresh(); }}>
                {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </div>
          )}
          <div className="my-1 border-t border-line" />
          <form action={logout}><button className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-[13.5px] text-bad-ink hover:bg-fill"><Icons.LogOut size={16} strokeWidth={1.6} />{L("יציאה", "Sign out")}</button></form>
        </div>
      )}
    </div>
  );
}

type Hit = { kind: string; title: string; meta: string; href: string };
function Search() {
  const { L } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [focus, setFocus] = useState(false);
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      if (r.ok) { setHits(await r.json()); setIdx(0); }
    }, 160);
    return () => clearTimeout(t);
  }, [q]);
  const go = (h: Hit) => { setQ(""); setHits([]); inputRef.current?.blur(); router.push(h.href); };
  return (
    <div className="relative w-full max-w-[420px]">
      <Icons.Search size={15} strokeWidth={1.6} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3" />
      <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
          if (e.key === "Enter" && hits[idx]) go(hits[idx]);
        }}
        placeholder={L("חיפוש ספק, דרישה, חשבונית, לקוח…", "Search supplier, request, invoice, client…")}
        className="inp h-9 ps-9 pe-12 text-[13px]" />
      <kbd className="pointer-events-none absolute end-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-line-2 px-1.5 py-px text-[10.5px] text-ink-3 sm:block">⌘K</kbd>
      {focus && hits.length > 0 && (
        <div className="card-raised fade-in absolute inset-x-0 top-11 z-40 max-h-[60vh] overflow-y-auto p-1.5">
          {hits.map((h, i) => (
            <button key={h.href + i} onMouseDown={() => go(h)} className={clsx("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-start", i === idx ? "bg-fill" : "hover:bg-fill")}>
              <span className="pill pill-neutral shrink-0">{h.kind}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px]">{h.title}</span><span className="block truncate text-[12px] text-ink-3">{h.meta}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
