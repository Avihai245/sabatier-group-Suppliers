"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { Menu, Sparkles, Bell, Languages, SunMoon, UserCog, LogOut, Search as SearchIcon, Circle, ChevronDown, CircleHelp } from "lucide-react";
import { ICONS } from "@/components/iconMap";
import type { NavGroup, NavItem } from "./nav";
import { useI18n } from "@/i18n/client";
import { setLang, setTheme, logout, viewAs } from "@/app/actions/prefs";
import { AiChat } from "@/components/ai/AiChat";

type Props = {
  groups: NavGroup[];
  bottom: NavItem[];
  admin: NavGroup | null;
  counts: Record<string, number>;
  user: { name: string; email: string; role: string; realRole: string; roleLabel: string };
  org: { name: string; brand: string };
  roles: { key: string; label: string }[];
  canAi: boolean;
  children: React.ReactNode;
};

function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name] ?? Circle;
  return <C className={className} strokeWidth={1.6} size={17} aria-hidden />;
}

const NAV_KEY = "pr-nav-collapsed";

export function Shell({ groups, bottom, admin, counts, user, org, roles, canAi, children }: Props) {
  const { L, locale } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); menuBtn.current?.focus(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  const matches = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  const active = (i: NavItem) => (i.routes ?? [i.href]).some(matches);

  // collapsible groups: remembered per browser; a group holding the current screen always shows open
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  useEffect(() => { try { setCollapsed(JSON.parse(localStorage.getItem(NAV_KEY) || "{}")); } catch { /* ignore */ } }, []);
  const isCollapsed = (g: NavGroup) => !g.items.some(active) && (collapsed[g.key] ?? !!g.defaultCollapsed);
  const toggle = (g: NavGroup) => {
    const next = { ...collapsed, [g.key]: !isCollapsed(g) };
    setCollapsed(next);
    try { localStorage.setItem(NAV_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  // scroll fade cue: shown at the edge where more menu items are hidden
  const navRef = useRef<HTMLElement>(null);
  const [fade, setFade] = useState({ top: false, bottom: false });
  const measure = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    setFade({ top: el.scrollTop > 4, bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 4 });
  }, []);
  useEffect(() => {
    measure();
    const el = navRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [measure, collapsed, open]);

  const NavLink = ({ i }: { i: NavItem }) => {
    const n = i.count ? counts[i.count] : 0;
    const on = active(i);
    const label = locale === "en" ? i.en : i.he;
    return (
      <Link href={i.href} aria-current={on ? "page" : undefined} data-routes={(i.routes ?? [i.href]).join(" ")}
        className={clsx("group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors",
          on ? "bg-accent-100 text-ink font-medium shadow-[var(--edge)]" : "text-ink-2 hover:bg-fill hover:text-ink")}>
        <Icon name={i.icon} className={clsx("shrink-0", on ? "text-accent" : "text-ink-3 group-hover:text-ink-2")} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {n > 0 && (
          <span className={clsx("num rounded-full px-1.5 text-[11px] leading-[18px]",
            i.tone === "bad" ? "bg-bad-bg text-bad-ink" : i.tone === "warn" ? "bg-warn-bg text-warn-ink" : "bg-fill-2 text-ink-2")}>{n}</span>
        )}
      </Link>
    );
  };

  const Group = ({ g }: { g: NavGroup }) => {
    const shut = isCollapsed(g);
    const id = `nav-${g.key}`;
    return (
      <div>
        <button type="button" onClick={() => toggle(g)} aria-expanded={!shut} aria-controls={id}
          className="flex w-full items-center gap-1 rounded-md px-2.5 pb-1.5 pt-0.5 text-start text-[11px] font-medium tracking-wide text-ink-3 hover:text-ink-2">
          <span className="flex-1">{locale === "en" ? g.en : g.he}</span>
          {shut && g.items.some((i) => i.count && counts[i.count] > 0) && <span className="h-1.5 w-1.5 rounded-full bg-[var(--warn)]" aria-hidden />}
          <ChevronDown size={13} strokeWidth={1.8} aria-hidden className={clsx("transition-transform", shut && "-rotate-90 rtl:rotate-90")} />
        </button>
        <div id={id} className="space-y-0.5" hidden={shut}>{g.items.map((i) => <NavLink key={i.key} i={i} />)}</div>
      </div>
    );
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
        <div aria-hidden className="grid h-9 w-9 place-items-center rounded-[10px] font-[family-name:var(--font-display)] text-[15px] font-semibold text-white shadow-[var(--edge)]" style={{ background: `linear-gradient(145deg, ${org.brand}, var(--accent-solid))` }}>P</div>
        <div className="min-w-0">
          <div className="font-[family-name:var(--font-display)] text-[14.5px] font-semibold leading-tight tracking-tight">Payrail</div>
          <div className="truncate text-[11.5px] text-ink-3">{org.name}</div>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <nav ref={navRef} onScroll={measure} aria-label={L("תפריט ראשי", "Main menu")} className="h-full space-y-3 overflow-y-auto px-2.5 pb-4 pt-1">
          {groups.map((g) => <Group key={g.key} g={g} />)}
          <div className="space-y-0.5 border-t border-line pt-2">{bottom.map((i) => <NavLink key={i.key} i={i} />)}</div>
          {admin && <Group g={admin} />}
        </nav>
        <div aria-hidden className={clsx("pointer-events-none absolute inset-x-0 top-0 h-6 transition-opacity", fade.top ? "opacity-100" : "opacity-0")} style={{ background: "linear-gradient(var(--surface), transparent)" }} />
        <div aria-hidden className={clsx("pointer-events-none absolute inset-x-0 bottom-0 h-10 transition-opacity", fade.bottom ? "opacity-100" : "opacity-0")} style={{ background: "linear-gradient(transparent, var(--surface))" }} />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <a href="#main" className="skip-link">{L("דלג לתוכן", "Skip to content")}</a>
      {/* desktop sidebar on the start side (right in Hebrew, left in English) */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-[248px] border-e border-line bg-surface lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" style={{ background: "var(--scrim)" }} onClick={() => setOpen(false)}>
          <aside role="dialog" aria-modal="true" aria-label={L("תפריט", "Menu")} className="absolute inset-y-0 start-0 w-[270px] max-w-[85vw] bg-surface shadow-[var(--e3)]" onClick={(e) => e.stopPropagation()}>{sidebar}</aside>
        </div>
      )}
      <div className="lg:ps-[248px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-1.5 border-b border-line px-3 backdrop-blur-md sm:gap-2 sm:px-5" style={{ background: "color-mix(in srgb, var(--canvas) 82%, transparent)" }}>
          <button ref={menuBtn} className="btn btn-ghost btn-icon shrink-0 lg:hidden" onClick={() => setOpen(true)} aria-label={L("תפריט", "Menu")} aria-expanded={open}><Menu size={18} strokeWidth={1.6} aria-hidden /></button>
          <Search />
          <div className="flex-1" />
          {user.realRole === "admin" && user.role !== "admin" && (
            <ViewAsBadge label={roles.find((r) => r.key === user.role)?.label ?? user.role} />
          )}
          {canAi && (
            <button className="btn btn-ghost btn-sm hidden sm:inline-flex" onClick={() => setChat(true)}>
              <Sparkles size={15} strokeWidth={1.6} className="text-accent" aria-hidden /> {L("שאל את Payrail", "Ask Payrail")}
            </button>
          )}
          <Link href="/help" className="btn btn-ghost btn-icon hidden shrink-0 sm:inline-flex" aria-label={L("עזרה", "Help")} title={L("עזרה", "Help")}><CircleHelp size={17} strokeWidth={1.6} aria-hidden /></Link>
          <LangToggle />
          <ThemeToggle />
          <Link href="/notifications" className="btn btn-ghost btn-icon relative shrink-0" aria-label={counts.unread > 0 ? L(`התראות · ${counts.unread} שלא נקראו`, `Notifications · ${counts.unread} unread`) : L("התראות", "Notifications")}>
            <Bell size={17} strokeWidth={1.6} aria-hidden />
            {counts.unread > 0 && <span aria-hidden className="badge-notif num absolute -top-0.5 end-0.5 min-w-[17px] rounded-full px-1 text-center text-[10px] leading-[17px]">{counts.unread}</span>}
          </Link>
          <UserMenu user={user} roles={roles} />
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] px-3 py-6 outline-none sm:px-6 lg:px-8">{children}</main>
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
      <button disabled={p} className="underline" onClick={() => start(async () => { await viewAs("admin"); router.refresh(); })}>{L("חזרה למנהל מערכת", "Back to admin")}</button>
    </div>
  );
}

function LangToggle() {
  const { L, locale } = useI18n();
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <button className="btn btn-ghost btn-sm shrink-0 px-2 sm:px-2.5" disabled={p} aria-label={L("החלפת שפה · English", "Change language · עברית")} title={L("החלפת שפה", "Change language")} onClick={() => start(async () => { await setLang(locale === "en" ? "he" : "en"); router.refresh(); })}>
      <Languages size={15} strokeWidth={1.6} aria-hidden className="hidden sm:block" /> <span lang={locale === "en" ? "he" : "en"}>{locale === "en" ? "עב" : "EN"}</span>
    </button>
  );
}

function ThemeToggle() {
  const { L } = useI18n();
  const router = useRouter();
  const [p, start] = useTransition();
  return (
    <button className="btn btn-ghost btn-icon shrink-0" disabled={p} aria-label={L("מצב תצוגה (בהיר / כהה)", "Display mode (light / dark)")} title={L("מצב תצוגה", "Display mode")} onClick={() => start(async () => {
      const cur = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      const next = cur === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      await setTheme(next); router.refresh();
    })}>
      <SunMoon size={17} strokeWidth={1.6} aria-hidden />
    </button>
  );
}

function UserMenu({ user, roles }: { user: Props["user"]; roles: Props["roles"] }) {
  const { L } = useI18n();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && open) { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  const item = "flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13.5px] hover:bg-fill";
  return (
    <div className="relative shrink-0" ref={ref}>
      <button ref={btn} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-fill" onClick={() => setOpen((x) => !x)} aria-expanded={open} aria-haspopup="true" aria-label={L(`תפריט משתמש · ${user.name}`, `User menu · ${user.name}`)}>
        <span className="avatar" aria-hidden>{user.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
        <span className="hidden text-start leading-tight md:block">
          <span className="block text-[13px] font-medium">{user.name}</span>
          <span className="block text-[11.5px] text-ink-3">{user.roleLabel}</span>
        </span>
      </button>
      {open && (
        <div className="card-raised fade-in absolute end-0 top-12 z-40 w-72 max-w-[calc(100vw-24px)] p-2">
          <div className="px-2.5 py-2">
            <div className="font-medium">{user.name}</div>
            <div className="ltr text-[12px] text-ink-3">{user.email}</div>
          </div>
          <div className="my-1 border-t border-line" />
          <Link href="/settings/profile" className={item} onClick={() => setOpen(false)}><UserCog size={16} strokeWidth={1.6} aria-hidden />{L("פרופיל ואבטחה (אימות דו־שלבי)", "Profile & security (two-step sign-in)")}</Link>
          <Link href="/help" className={item} onClick={() => setOpen(false)}><CircleHelp size={16} strokeWidth={1.6} aria-hidden />{L("עזרה · מה עושים כאן", "Help · what to do here")}</Link>
          {user.realRole === "admin" && (
            <div className="px-2.5 py-2">
              <label className="lbl" htmlFor="view-as">{L("צפייה בתור תפקיד", "View as role")}</label>
              <select id="view-as" className="sel inp-sm" value={user.role} onChange={async (e) => { await viewAs(e.target.value); setOpen(false); router.refresh(); }}>
                {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </div>
          )}
          <div className="my-1 border-t border-line" />
          <form action={logout}><button className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-[13.5px] text-bad-ink hover:bg-fill"><LogOut size={16} strokeWidth={1.6} aria-hidden />{L("יציאה", "Sign out")}</button></form>
        </div>
      )}
    </div>
  );
}

type Hit = { kind: string; title: string; meta: string; href: string };
function Search() {
  const { L, locale } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [done, setDone] = useState(""); // the query the current results answer
  const [focus, setFocus] = useState(false);
  const [idx, setIdx] = useState(0);
  const [mac, setMac] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent));
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); setDone(""); return; }
    let live = true;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(term)}`);
      if (r.ok && live) { setHits(await r.json()); setIdx(0); setDone(term); }
    }, 160);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const go = (h: Hit) => { setQ(""); setHits([]); inputRef.current?.blur(); router.push(h.href); };
  const term = q.trim();
  const none = focus && term.length >= 2 && done === term && hits.length === 0;
  return (
    <div className="relative min-w-0 w-full max-w-[420px]">
      <SearchIcon size={15} strokeWidth={1.6} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3" />
      <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
        type="search" role="combobox" aria-expanded={focus && (hits.length > 0 || none)} aria-controls="search-results" aria-autocomplete="list" aria-label={L("חיפוש", "Search")}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
          if (e.key === "Enter" && hits[idx]) go(hits[idx]);
          if (e.key === "Escape") { setQ(""); inputRef.current?.blur(); }
        }}
        placeholder={L("חיפוש ספק, דרישה, חשבונית, לקוח…", "Search supplier, request, invoice, client…")}
        className="inp h-9 ps-9 pe-3 text-[13px] sm:pe-16" />
      <span aria-hidden className="pointer-events-none absolute end-2.5 top-1/2 hidden -translate-y-1/2 sm:block"><kbd dir="ltr" className="block rounded border border-line-2 px-1.5 py-px font-sans text-[10.5px] text-ink-3">{mac ? "⌘ K" : "Ctrl K"}</kbd></span>
      {focus && (hits.length > 0 || none) && (
        <div id="search-results" role="listbox" className="card-raised fade-in absolute inset-x-0 top-11 z-40 max-h-[60vh] min-w-[260px] overflow-y-auto p-1.5">
          {none ? (
            <div className="px-3 py-4 text-center text-[13px] text-ink-2">{L(`לא נמצאו תוצאות ל־'${term}'`, `No results for '${term}'`)}</div>
          ) : hits.map((h, i) => (
            <button key={h.href + i} role="option" aria-selected={i === idx} onMouseDown={() => go(h)} className={clsx("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-start", i === idx ? "bg-fill" : "hover:bg-fill")}>
              <span className="pill pill-neutral shrink-0">{h.kind}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px]" dir={locale === "en" ? "auto" : undefined}>{h.title}</span><span className="block truncate text-[12px] text-ink-3" dir={locale === "en" ? "auto" : undefined}>{h.meta}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
