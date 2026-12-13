// Server-safe UI primitives. Client-only pieces live in client.tsx.
import Link from "next/link";
import clsx from "clsx";
import type { Tone, Shape } from "@/lib/status";
import { initials as mkInitials } from "@/lib/format";

export { clsx };

export function PageHeader({ kicker, title, subtitle, actions, back }: { kicker?: React.ReactNode; title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-full sm:basis-0">
        {back && <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[12.5px] text-ink-3 hover:text-ink">‹ {back.label}</Link>}
        {kicker && <div className="kicker mb-1.5">{kicker}</div>}
        <h1 className="text-[26px] leading-tight">{title}</h1>
        {subtitle && <div className="mt-1.5 text-[13.5px] text-ink-2">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className, pad = true, id }: { title?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; className?: string; pad?: boolean; id?: string }) {
  return (
    <section id={id} className={clsx("card", className)}>
      {(title || actions) && (
        <header className="flex items-start gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0 flex-1">
            {title && <h3 className="text-[15px]">{title}</h3>}
            {subtitle && <div className="mt-0.5 text-[12.5px] text-ink-3">{subtitle}</div>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={clsx(pad && "px-5 py-4")}>{children}</div>
    </section>
  );
}

export function Pill({ tone = "neutral", shape, children, title }: { tone?: Tone; shape?: Shape; children: React.ReactNode; title?: string }) {
  return (
    <span className={`pill pill-${tone}`} title={title}>
      {shape && <i className={`dot dot-${shape}`} />}
      {children}
    </span>
  );
}

type Meta = { he: string; en: string; tone: Tone; shape: Shape };
export function StatusPill({ map, value, locale }: { map: Record<string, Meta>; value: string; locale: "he" | "en" }) {
  const m = map[value];
  if (!m) return <Pill>{value}</Pill>;
  return <Pill tone={m.tone} shape={m.shape}>{locale === "en" ? m.en : m.he}</Pill>;
}

export function ButtonLink({ href, children, variant = "secondary", size, className, target }: { href: string; children: React.ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger" | "ok"; size?: "sm" | "lg"; className?: string; target?: string }) {
  const cls = clsx("btn", variant !== "secondary" && `btn-${variant}`, size && `btn-${size}`, className);
  // Files and exports are route handlers, not pages: a plain anchor keeps Next from prefetching (downloading) them.
  if (target || /^\/api\/|\/export(\?|$)|\/file(\?|$)/.test(href)) return <a href={href} target={target} rel={target === "_blank" ? "noreferrer" : undefined} className={cls}>{children}</a>;
  return <Link href={href} className={cls}>{children}</Link>;
}

export function Kpi({ label, value, sub, tone, href }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; tone?: Tone; href?: string }) {
  const body = (
    <div className={clsx("card card-pad h-full", href && "transition-colors hover:border-line-2")}>
      <div className="text-[12.5px] text-ink-3">{label}</div>
      <div className={clsx("num mt-1.5 text-[24px] font-semibold tracking-tight font-[family-name:var(--font-display)]", tone === "bad" && "text-bad-ink", tone === "ok" && "text-ok-ink", tone === "warn" && "text-warn-ink")} style={{ direction: "inherit" }}>{value}</div>
      {sub && <div className="mt-1 text-[12px] text-ink-3">{sub}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

export function Empty({ title, body, action, tone = "neutral" }: { title: React.ReactNode; body?: React.ReactNode; action?: React.ReactNode; tone?: "neutral" | "positive" }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {tone === "positive" && <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-ok-bg text-ok-ink">✓</div>}
      <div className="font-[family-name:var(--font-display)] text-[16px] font-medium">{title}</div>
      {body && <div className="mt-1.5 max-w-[52ch] text-[13.5px] text-ink-2">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Avatar({ name, size, tone = 0 }: { name: string; size?: "lg"; tone?: number }) {
  const tones = ["", "bg-ok-bg text-ok-ink", "bg-warn-bg text-warn-ink", "bg-fill-2 text-ink-2"];
  return <span className={clsx("avatar", size === "lg" && "avatar-lg", tones[tone % 4])}>{mkInitials(name)}</span>;
}

export function Tabs({ tabs, current, base }: { tabs: { key: string; label: React.ReactNode; count?: number }[]; current: string; base: string }) {
  const sep = base.includes("?") ? "&" : "?";
  return (
    <nav className="tabs mb-5">
      {tabs.map((t) => (
        <Link key={t.key} href={`${base}${sep}tab=${t.key}`} className="tab" aria-current={t.key === current ? "page" : undefined} scroll={false}>
          {t.label}
          {t.count !== undefined && <span className="rounded-full bg-fill px-1.5 text-[11px] text-ink-3">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function Notice({ tone = "info", children, title, action }: { tone?: "info" | "warn" | "bad" | "ok"; children?: React.ReactNode; title?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={`notice notice-${tone}`}>
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className={clsx(title && "mt-0.5 opacity-90")}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Field({ label, hint, error, children, className }: { label?: React.ReactNode; hint?: React.ReactNode; error?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      {label && <span className="lbl">{label}</span>}
      {children}
      {error ? <div className="err">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </label>
  );
}

export function KV({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents"><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

export function Bar({ value, tone }: { value: number; tone?: Tone }) {
  const color = tone === "bad" ? "var(--bad)" : tone === "warn" ? "var(--warn)" : tone === "ok" ? "var(--ok)" : "var(--accent)";
  return <div className="bar"><i style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></div>;
}

export function Denied({ screen, locale }: { screen: string; locale: "he" | "en" }) {
  const he = locale !== "en";
  return (
    <div className="card mx-auto mt-10 max-w-lg card-pad text-center">
      <div className="kicker mb-2">{he ? "אין הרשאה" : "Permission denied"}</div>
      <h2 className="text-[20px]">{he ? `אין לך הרשאה למסך ${screen}` : `You don't have access to ${screen}`}</h2>
      <p className="mt-2 text-ink-2">{he ? "המסך קיים במערכת. לבקשת הרשאה פנו למנהל המערכת." : "This screen exists. Ask your system administrator for access."}</p>
      <Link href="/" className="btn mt-4">{he ? "חזרה ללוח הבקרה" : "Back to dashboard"}</Link>
    </div>
  );
}

export function FlagList({ flags, locale }: { flags: { severity: "block" | "warn"; he: string; en: string }[]; locale: "he" | "en" }) {
  if (!flags.length) return null;
  return (
    <ul className="space-y-1.5">
      {flags.map((f, i) => (
        <li key={i} className={clsx("flex items-start gap-2 text-[13px]", f.severity === "block" ? "text-bad-ink" : "text-warn-ink")}>
          <span className={clsx("mt-[7px] dot", f.severity === "block" ? "dot-cross" : "dot-hollow")} />
          <span>{locale === "en" ? f.en : f.he}</span>
        </li>
      ))}
    </ul>
  );
}
