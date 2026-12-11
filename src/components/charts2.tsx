"use client";
// Additional charts following the kit rules in charts.tsx: one axis, thin marks, recessive grid,
// legend for ≥2 series, hover tooltip on every mark, serializable props only.
import { useEffect, useRef, useState } from "react";
import { fmt, Legend, type Unit } from "./charts";
import { useI18n } from "@/i18n/client";

type Pt = { label: string; actual?: number | null; forecast?: number | null; lo?: number | null; hi?: number | null };

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v))));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** History (solid line) continued by a forecast (dashed line) with a confidence band. Time runs with the reading direction. */
export function ForecastLine({ points, unit = "ils-compact", height = 210, labels }: { points: Pt[]; unit?: Unit; height?: number; labels: { actual: string; forecast: string; band: string } }) {
  const { locale } = useI18n();
  const rtl = locale !== "en";
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(700);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const H = height, top = 12, bottom = 26, axis = 46;
  const n = points.length;
  const plotW = W - axis;
  const step = plotW / Math.max(1, n);
  const x = (i: number) => (rtl ? W - (step * i + step / 2) : step * i + step / 2);
  const max = niceMax(Math.max(1, ...points.flatMap((p) => [p.actual ?? 0, p.forecast ?? 0, p.hi ?? 0])));
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const path = (idx: number[], get: (p: Pt) => number) => idx.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)} ${y(get(points[i])).toFixed(1)}`).join(" ");
  const aIdx = points.map((p, i) => (p.actual != null ? i : -1)).filter((i) => i >= 0);
  const fIdx = points.map((p, i) => (p.forecast != null ? i : -1)).filter((i) => i >= 0);
  const lastA = aIdx[aIdx.length - 1];
  const fLine = lastA != null && fIdx.length ? [lastA, ...fIdx] : fIdx;
  const fGet = (p: Pt) => p.forecast ?? p.actual ?? 0;
  const band = fIdx.length ? `${fIdx.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)} ${y(points[i].hi ?? fGet(points[i])).toFixed(1)}`).join(" ")} ${[...fIdx].reverse().map((i) => `L${x(i).toFixed(1)} ${y(points[i].lo ?? fGet(points[i])).toFixed(1)}`).join(" ")} Z` : "";
  const axisX = rtl ? 4 : W - 4;
  const hp = hover != null ? points[hover] : null;
  return (
    <div>
      <div className="mb-3"><Legend items={[{ label: labels.actual, color: "var(--series-1)" }, { label: labels.forecast, color: "var(--series-2)" }, { label: labels.band, color: "color-mix(in srgb, var(--series-2) 30%, transparent)" }]} /></div>
      <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
        <svg width={W} height={H} className="block overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={rtl ? axis : 0} x2={rtl ? W : W - axis} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" />
              <text x={axisX} y={y(t) + 3.5} textAnchor={rtl ? "start" : "end"} fontSize="10.5" fill="var(--ink-3)" style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(t, unit)}</text>
            </g>
          ))}
          {band && <path d={band} fill="var(--series-2)" opacity={0.14} />}
          {aIdx.length > 0 && <path d={path(aIdx, (p) => p.actual ?? 0)} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />}
          {fLine.length > 1 && <path d={path(fLine, fGet)} fill="none" stroke="var(--series-2)" strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />}
          {points.map((p, i) => (
            <g key={i}>
              {p.actual != null && <circle cx={x(i)} cy={y(p.actual)} r={hover === i ? 4.5 : 3} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={1.5} />}
              {p.forecast != null && <circle cx={x(i)} cy={y(p.forecast)} r={hover === i ? 4.5 : 3} fill="var(--series-2)" stroke="var(--surface)" strokeWidth={1.5} />}
              <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill={hover === i ? "var(--ink)" : "var(--ink-3)"}>{p.label}</text>
              <rect x={x(i) - step / 2} y={0} width={step} height={H - bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={top} y2={H - bottom} stroke="var(--line-2)" strokeDasharray="2 3" pointerEvents="none" />}
        </svg>
        {hp && hover != null && (
          <div className="card-raised pointer-events-none absolute z-10 min-w-[140px] px-3 py-2 text-[12px]" style={{ left: x(hover), top: y(Math.max(hp.actual ?? 0, hp.hi ?? hp.forecast ?? 0)), transform: "translate(-50%, calc(-100% - 10px))" }}>
            <div className="font-medium text-ink">{hp.label}</div>
            {hp.actual != null && <div className="num text-ink-2" style={{ direction: "inherit" }}>{labels.actual}: {fmt(hp.actual, unit === "ils-compact" ? "ils" : unit)}</div>}
            {hp.forecast != null && <div className="num text-ink-2" style={{ direction: "inherit" }}>{labels.forecast}: {fmt(hp.forecast, unit === "ils-compact" ? "ils" : unit)}</div>}
            {hp.lo != null && hp.hi != null && <div className="num text-ink-3" style={{ direction: "inherit" }}>{labels.band}: {fmt(hp.lo, unit)}–{fmt(hp.hi, unit)}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
