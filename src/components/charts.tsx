"use client";
// Minimal chart kit (dataviz method): thin marks, 4px rounded data-ends on the baseline, 2px surface gaps,
// one axis, recessive grid, hover tooltip on every mark, legend for ≥2 series, text in text tokens.
import { useState } from "react";
import clsx from "clsx";

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)", "var(--series-7)", "var(--series-8)"];

export type Unit = "ils" | "usd" | "num" | "pct" | "ils-compact" | "days";
export function fmt(n: number, unit: Unit = "num") {
  const r = Math.round(n);
  switch (unit) {
    case "ils": return "₪" + r.toLocaleString("en-US");
    case "usd": return "$" + r.toLocaleString("en-US");
    case "pct": return n.toFixed(0) + "%";
    case "ils-compact": return "₪" + compact(n);
    case "days": return n.toFixed(1);
    default: return r.toLocaleString("en-US");
  }
}

type Tip = { x: number; y: number; title: string; lines: string[] } | null;
function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div className="card-raised pointer-events-none absolute z-10 min-w-[120px] px-3 py-2 text-[12px]" style={{ left: tip.x, top: tip.y, transform: "translate(-50%, calc(-100% - 10px))" }}>
      <div className="font-medium text-ink">{tip.title}</div>
      {tip.lines.map((l, i) => <div key={i} className="num text-ink-2" style={{ direction: "inherit" }}>{l}</div>)}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
      {items.map((i) => <span key={i.label} className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />{i.label}</span>)}
    </div>
  );
}

/** Vertical bars over time. One or more series (grouped). Values in one unit → one axis. */
export function Bars({ labels, series, height = 180, unit = "num", highlightLast }: {
  labels: string[]; series: { name: string; values: number[]; color?: string }[]; height?: number; unit?: Unit; highlightLast?: boolean;
}) {
  const format = (n: number) => fmt(n, unit);
  const [tip, setTip] = useState<Tip>(null);
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const nice = niceMax(max);
  const ticks = [0, nice / 2, nice];
  return (
    <div className="relative" onMouseLeave={() => setTip(null)}>
      {series.length > 1 && <div className="mb-3"><Legend items={series.map((s, i) => ({ label: s.name, color: s.color ?? SERIES[i] }))} /></div>}
      <div className="relative" style={{ height }}>
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 border-t" style={{ bottom: `${(t / nice) * 100}%`, borderColor: "var(--viz-grid)" }}>
            <span className="num absolute -top-2.5 end-0 bg-surface ps-1 text-[10.5px] text-ink-3">{format(t)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end gap-[6px] pe-12">
          {labels.map((lab, i) => (
            <div key={lab + i} className="flex h-full flex-1 items-end justify-center gap-[2px]">
              {series.map((s, si) => {
                const v = s.values[i] ?? 0;
                return (
                  <div key={si} className="relative h-full flex-1 max-w-[28px]"
                    onMouseEnter={(e) => { const r = (e.currentTarget.closest(".relative") as HTMLElement).getBoundingClientRect(); const b = e.currentTarget.getBoundingClientRect(); setTip({ x: b.left - r.left + b.width / 2, y: b.bottom - r.top - (v / nice) * height, title: lab, lines: series.map((x) => `${x.name}: ${format(x.values[i] ?? 0)}`) }); }}>
                    <div className="absolute inset-x-0 bottom-0 rounded-t-[4px] transition-opacity"
                      style={{ height: `${(v / nice) * 100}%`, minHeight: v > 0 ? 2 : 0, background: s.color ?? SERIES[si], opacity: highlightLast && i !== labels.length - 1 ? 0.55 : 1 }} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <Tooltip tip={tip} />
      </div>
      <div className="mt-2 flex gap-[6px] pe-12 text-center text-[10.5px] text-ink-3">
        {labels.map((l, i) => <div key={l + i} className="flex-1 truncate">{l}</div>)}
      </div>
    </div>
  );
}

/** Part-to-whole as one segmented bar + legend with values (≤ 8 parts; the rest folds into "Other"). */
export function Share({ parts, unit = "num", otherLabel = "Other" }: { parts: { label: string; value: number }[]; unit?: Unit; otherLabel?: string }) {
  const format = (n: number) => fmt(n, unit);
  const [hover, setHover] = useState<number | null>(null);
  const sorted = [...parts].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, 7);
  const rest = sorted.slice(7).reduce((s, p) => s + p.value, 0);
  const items = rest > 0 ? [...top, { label: otherLabel, value: rest }] : top;
  const total = items.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-[4px]">
        {items.map((p, i) => (
          <div key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} title={`${p.label}: ${format(p.value)}`}
            className="h-full transition-opacity first:rounded-s-[4px] last:rounded-e-[4px]" style={{ width: `${(p.value / total) * 100}%`, background: SERIES[i], opacity: hover === null || hover === i ? 1 : 0.4 }} />
        ))}
      </div>
      <ul className="mt-3 space-y-1.5">
        {items.map((p, i) => (
          <li key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={clsx("flex items-center gap-2 rounded-md px-1 text-[13px]", hover === i && "bg-fill")}>
            <i className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: SERIES[i] }} />
            <span className="min-w-0 flex-1 truncate text-ink-2">{p.label}</span>
            <span className="num text-ink">{format(p.value)}</span>
            <span className="num w-12 text-end text-ink-3">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ranked horizontal bars (magnitude, single hue). */
export function Ranked({ rows, unit = "num" }: { rows: { label: string; value: number; sub?: string; href?: string }[]; unit?: Unit }) {
  const format = (n: number) => fmt(n, unit);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline gap-2 text-[13px]">
            <span className="min-w-0 flex-1 truncate">{r.href ? <a href={r.href} className="hover:text-accent">{r.label}</a> : r.label}{r.sub && <span className="ms-2 text-[12px] text-ink-3">{r.sub}</span>}</span>
            <span className="num text-ink">{format(r.value)}</span>
          </div>
          <div className="h-[6px] rounded-[4px] bg-fill"><div className="h-full rounded-[4px]" style={{ width: `${(r.value / max) * 100}%`, background: "var(--series-1)" }} /></div>
        </li>
      ))}
    </ul>
  );
}

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export const compact = (n: number) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + "K" : String(Math.round(n)));
