"use client";
// Scenario simulator: pure client-side computation over a server-provided baseline. Nothing is written
// to business data — only the saved scenario (name, assumptions, summary) when the user asks.
import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { Bars } from "@/components/charts";
import { ActionButton, ActionForm, ModalButton, SubmitButton } from "@/components/ui/client";
import { saveScenario, deleteScenario } from "./actions";

export type Baseline = { baseIn: number; mediaFee: number; costIls: number; costUsd: number; usdRate: number; clients: number; monthLabels: string[] };
export type Params = { newClients: number; retainer: number; churn: number; supGrowth: number; mediaChange: number; usd: number; delay: number; months: number };
type Saved = { id: string; name: string; params: Params; cash: number | null; when: string; by: string; mine: boolean };

const NEW_CLIENT_COST_RATIO = 0.42; // direct supplier cost per new client, share of its retainer

export function simulate(b: Baseline, p: Params) {
  const rows: { label: string; inflow: number; cost: number; cashCost: number; pct: number; net: number; cum: number }[] = [];
  const base0 = b.costIls + b.costUsd * p.usd;
  let prevCost = base0, cum = 0;
  const d = Math.min(30, Math.max(0, p.delay)) / 30;
  for (let i = 1; i <= p.months; i++) {
    const keep = Math.pow(1 - p.churn / 100, i);
    const added = p.newClients * i;
    const core = Math.max(0, b.baseIn - b.mediaFee) * keep + added * p.retainer;
    const media = b.mediaFee * keep * (1 + p.mediaChange / 100);
    const inflow = core + media;
    const cost = base0 * Math.pow(1 + p.supGrowth / 100, i) + added * p.retainer * NEW_CLIENT_COST_RATIO;
    const cashCost = cost * (1 - d) + prevCost * d; // longer supplier terms push part of each month's cost to the next
    prevCost = cost;
    const net = inflow - cashCost;
    cum += net;
    rows.push({ label: b.monthLabels[i - 1] ?? String(i), inflow, cost, cashCost, pct: inflow ? ((inflow - cost) / inflow) * 100 : 0, net, cum });
  }
  const tot = rows.reduce((a, r) => ({ inflow: a.inflow + r.inflow, cost: a.cost + r.cost, net: a.net + r.net }), { inflow: 0, cost: 0, net: 0 });
  const worst = rows.reduce((a, r) => (r.net < a.net ? r : a), rows[0]);
  return { rows, tot, worst };
}

const ils = (n: number) => (n < 0 ? "-" : "") + "₪" + Math.round(Math.abs(n)).toLocaleString("en-US");

export function Simulator({ baseline, defaults, saved }: { baseline: Baseline; defaults: Params; saved: Saved[] }) {
  const { L } = useI18n();
  const [p, setP] = useState<Params>(defaults);
  const r = useMemo(() => simulate(baseline, p), [baseline, p]);
  const sl = (k: keyof Params, min: number, max: number, step: number, label: string, show: (v: number) => string) => ({ k, min, max, step, label, show });
  const sliders = [
    sl("newClients", 0, 10, 1, L("לקוחות חדשים בחודש", "New clients per month"), (v) => String(v)),
    sl("retainer", 5000, 40000, 1000, L("ריטיינר ממוצע ללקוח חדש", "Avg retainer per new client"), (v) => ils(v)),
    sl("churn", 0, 20, 1, L("נטישת לקוחות בחודש", "Monthly client churn"), (v) => `${v}%`),
    sl("supGrowth", -10, 15, 1, L("שינוי חודשי בעלות ספקים", "Monthly supplier cost change"), (v) => `${v > 0 ? "+" : ""}${v}%`),
    sl("mediaChange", -50, 100, 5, L("שינוי בתקציבי מדיה", "Media budget change"), (v) => `${v > 0 ? "+" : ""}${v}%`),
    sl("usd", 3.2, 4.2, 0.05, L("שער דולר", "USD rate"), (v) => `₪${v.toFixed(2)}`),
    sl("delay", 0, 30, 5, L("דחיית תנאי תשלום לספקים (ימים)", "Supplier payment delay (days)"), (v) => `${v} ${L("ימים", "days")}`),
    sl("months", 3, 12, 1, L("טווח תכנון", "Planning horizon"), (v) => `${v} ${L("חודשים", "months")}`),
  ];
  return (
    <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="space-y-3.5">
          {sliders.map((s) => (
            <label key={s.k} className="block">
              <div className="mb-1 flex items-baseline justify-between gap-2 text-[12.5px]"><span className="text-ink-2">{s.label}</span><span className="num font-medium text-ink">{s.show(p[s.k])}</span></div>
              <input type="range" className="w-full" style={{ accentColor: "var(--accent-solid)" }} min={s.min} max={s.max} step={s.step} value={p[s.k]} aria-label={s.label}
                onChange={(e) => setP({ ...p, [s.k]: parseFloat(e.target.value) })} />
            </label>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setP(defaults)}>{L("איפוס", "Reset")}</button>
          <ModalButton label={L("שמירת תרחיש", "Save scenario")} title={L("שמירת תרחיש", "Save scenario")} variant="primary" size="sm">
            {(close) => (
              <ActionForm action={saveScenario} onDone={close} className="space-y-3">
                {(s) => (<>
                  <input type="hidden" name="params" value={JSON.stringify(p)} />
                  <input type="hidden" name="result" value={JSON.stringify({ inflow: Math.round(r.tot.inflow), cost: Math.round(r.tot.cost), cash: Math.round(r.tot.net), worst: r.worst ? { label: r.worst.label, net: Math.round(r.worst.net) } : null })} />
                  <label className="block"><span className="lbl">{L("שם התרחיש", "Scenario name")}</span><input name="name" className="inp" autoFocus maxLength={80} defaultValue={`${L("תרחיש", "Scenario")} ${saved.length + 1}`} />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
                  <div className="hint">{L("נשמרות ההנחות והתוצאה בלבד. הנתונים במערכת לא משתנים.", "Only the assumptions and result are stored. No business data changes.")}</div>
                  <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
                </>)}
              </ActionForm>
            )}
          </ModalButton>
        </div>
        <div className="border-t border-line pt-3">
          <div className="mb-2 text-[13px] font-medium">{L("תרחישים שמורים", "Saved scenarios")}</div>
          {saved.length === 0 ? <div className="text-[12.5px] text-ink-3">{L("עוד לא נשמרו תרחישים.", "No scenarios saved yet.")}</div> : (
            <ul className="space-y-1">
              {saved.map((x) => (
                <li key={x.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-fill">
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setP({ ...defaults, ...x.params })} title={L("טעינת התרחיש", "Load scenario")}>
                    <div className="truncate text-[13px]">{x.name}</div>
                    <div className="truncate text-[11.5px] text-ink-3">{x.by} · {x.when}</div>
                  </button>
                  {x.cash != null && <span className={`num text-[12.5px] ${x.cash < 0 ? "text-bad-ink" : "text-ok-ink"}`}>{ils(x.cash)}</span>}
                  {x.mine && <ActionButton action={deleteScenario} fields={{ id: x.id }} size="sm" variant="ghost" confirm={L(`למחוק את ״${x.name}״?`, `Delete "${x.name}"?`)}>✕</ActionButton>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="min-w-0 space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={L("הכנסות בתקופה", "Inflow in period")} value={ils(r.tot.inflow)} />
          <Stat label={L("עלות ספקים בתקופה", "Supplier cost in period")} value={ils(r.tot.cost)} />
          <Stat label={L("תזרים נטו", "Net cash")} value={ils(r.tot.net)} tone={r.tot.net < 0 ? "bad" : "ok"} />
          <Stat label={L("החודש החלש", "Weakest month")} value={r.worst ? ils(r.worst.net) : "—"} sub={r.worst?.label} tone={r.worst && r.worst.net < 0 ? "bad" : undefined} />
        </div>
        <Bars labels={r.rows.map((x) => x.label)} series={[{ name: L("הכנסה", "Inflow"), values: r.rows.map((x) => x.inflow) }, { name: L("עלות ספקים", "Supplier cost"), values: r.rows.map((x) => x.cost) }]} unit="ils-compact" height={170} />
        <div className="scroll-x rounded-[10px] border border-line">
          <table className="tbl">
            <thead><tr><th>{L("חודש", "Month")}</th><th className="text-end">{L("הכנסה", "Inflow")}</th><th className="text-end">{L("עלות ספקים", "Supplier cost")}</th><th className="text-end">{L("רווח", "Margin")}</th><th className="text-end">{L("תזרים", "Net cash")}</th><th className="text-end">{L("מצטבר", "Cumulative")}</th></tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.label} className={x === r.worst ? "bg-[var(--bad-bg)]/40" : undefined}>
                  <td>{x.label}{x === r.worst && <span className="ms-2 text-[11.5px] text-ink-3">{L("החלש", "weakest")}</span>}</td>
                  <td className="text-end"><span className="num">{ils(x.inflow)}</span></td>
                  <td className="text-end"><span className="num">{ils(x.cost)}</span></td>
                  <td className="text-end"><span className={`pill ${x.pct < 0 ? "pill-bad" : x.pct < 25 ? "pill-warn" : "pill-ok"}`}><span className="num">{Math.round(x.pct)}%</span></span></td>
                  <td className="text-end"><span className={`num ${x.net < 0 ? "text-bad-ink" : ""}`}>{ils(x.net)}</span></td>
                  <td className="text-end"><span className={`num ${x.cum < 0 ? "text-bad-ink" : "text-ink-2"}`}>{ils(x.cum)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "bad" }) {
  return (
    <div className="rounded-[10px] border border-line bg-canvas/40 px-3.5 py-3">
      <div className="text-[12px] text-ink-3">{label}</div>
      <div className={`mt-1 text-[19px] font-semibold ${tone === "bad" ? "text-bad-ink" : tone === "ok" ? "text-ok-ink" : ""}`}><span className="num">{value}</span></div>
      {sub && <div className="mt-0.5 text-[11.5px] text-ink-3">{sub}</div>}
    </div>
  );
}
