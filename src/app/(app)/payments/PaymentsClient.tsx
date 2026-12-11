"use client";
import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, useSelection } from "@/components/ui/client";
import { bulkApproveAction } from "./actions";

type Opt = { v: string; l: string };

export function FilterBar({ values, statuses, depts, suppliers, months }: { values: Record<string, string>; statuses: Opt[]; depts: Opt[]; suppliers: Opt[]; months: Opt[] }) {
  const { L } = useI18n();
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(values.q);
  useEffect(() => setQ(values.q), [values.q]);
  const set = (k: string, v: string) => {
    const u = new URLSearchParams(sp.toString());
    if (v) u.set(k, v); else u.delete(k);
    u.delete("n");
    router.push(`${path}?${u.toString()}`, { scroll: false });
  };
  const Sel = ({ k, opts, all }: { k: string; opts: Opt[]; all: string }) => (
    <div className="w-[150px] shrink-0"><select className="sel inp-sm" value={values[k]} onChange={(e) => set(k, e.target.value)} aria-label={all}>
      <option value="">{all}</option>
      {opts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select></div>
  );
  const any = Object.entries(values).some(([k, v]) => v && k !== "sort");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form method="post" onSubmit={(e) => { e.preventDefault(); set("q", q.trim()); }} className="min-w-[220px] flex-1">
        <input className="inp inp-sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("חיפוש לפי מספר דרישה, חשבונית, ספק…", "Search by request, invoice, supplier…")} />
      </form>
      <Sel k="status" opts={statuses} all={L("כל הסטטוסים", "All statuses")} />
      <Sel k="dept" opts={depts} all={L("כל המחלקות", "All departments")} />
      <Sel k="cur" opts={[{ v: "ILS", l: "ILS ₪" }, { v: "USD", l: "USD $" }]} all={L("כל המטבעות", "All currencies")} />
      <Sel k="sup" opts={suppliers} all={L("כל הספקים", "All suppliers")} />
      <Sel k="month" opts={months} all={L("כל החודשים", "All months")} />
      <div className="w-[150px] shrink-0"><select className="sel inp-sm" value={values.sort} onChange={(e) => set("sort", e.target.value)} aria-label={L("מיון", "Sort")}>
        <option value="">{L("מיון: חדש קודם", "Sort: newest")}</option>
        <option value="oldest">{L("ישן קודם", "Oldest first")}</option>
        <option value="amount_desc">{L("סכום: מהגבוה", "Amount: high → low")}</option>
        <option value="amount_asc">{L("סכום: מהנמוך", "Amount: low → high")}</option>
        <option value="due">{L("מועד תשלום", "Due date")}</option>
      </select></div>
      {any && <button type="button" className="btn btn-ghost btn-sm" onClick={() => router.push(`${path}?view=${sp.get("view") ?? "all"}`)}>{L("ניקוי", "Clear")}</button>}
    </div>
  );
}

export type Row = {
  id: string; number: string; supplier: string; invoice: string; month: string; amount: string; dept: string; status: string; statusLabel: string;
  tone: string; shape: string; flag: string | null; flagBlock: boolean; flagCount: number; waiting: string; due: string; overdue: boolean; mine: boolean; kind: string;
};

export function RequestsTable({ rows, canBulk, canExport, exportBase }: { rows: Row[]; canBulk: boolean; canExport: boolean; exportBase: string }) {
  const { L } = useI18n();
  const router = useRouter();
  const ids = rows.map((r) => r.id);
  const s = useSelection(ids);
  const selMine = rows.filter((r) => s.sel.includes(r.id) && r.mine).length;
  return (
    <div className="card">
      {s.sel.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-50 px-4 py-2.5 text-[13px]">
          <span className="font-medium"><span className="num">{s.sel.length}</span> {L("דרישות נבחרו", "requests selected")}</span>
          {canBulk && (
            <ActionForm action={bulkApproveAction} onDone={() => s.clear()} className="inline">
              <input type="hidden" name="ids" value={s.sel.join(",")} />
              <SubmitButton size="sm" variant="ok" disabled={selMine === 0}>{L("אישור מרובה", "Bulk approve")} ({selMine})</SubmitButton>
            </ActionForm>
          )}
          {canExport && <a className="btn btn-sm" href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}ids=${s.sel.join(",")}`}>{L("ייצוא", "Export")}</a>}
          <span className="text-[12px] text-ink-3">{L("האישור מוחל רק על דרישות שהשלב הנוכחי שלהן בסמכותך", "Approval applies only to requests whose current step is yours")}</span>
          <button type="button" className="btn btn-ghost btn-sm ms-auto" onClick={s.clear}>{L("ביטול", "Cancel")}</button>
        </div>
      )}
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-8"><input type="checkbox" className="chk" checked={s.all} onChange={s.toggleAll} aria-label={L("בחירת הכל", "Select all")} /></th>
              <th>{L("דרישה", "Request")}</th><th>{L("ספק", "Supplier")}</th><th>{L("חשבונית", "Invoice")}</th><th>{L("חודש", "Month")}</th>
              <th className="text-end">{L("סכום", "Amount")}</th><th>{L("מחלקה", "Department")}</th><th>{L("סטטוס", "Status")}</th><th>{L("ממתין אצל", "Waiting on")}</th><th>{L("מועד", "Due")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={clsx("row-link", s.sel.includes(r.id) && "sel-row")} onClick={(e) => { if ((e.target as HTMLElement).closest("input,a,button")) return; router.push(`/payments/${r.id}`); }}>
                <td><input type="checkbox" className="chk" checked={s.sel.includes(r.id)} onChange={() => s.toggle(r.id)} aria-label={r.number} /></td>
                <td className="whitespace-nowrap"><Link href={`/payments/${r.id}`} className="ltr num text-[12.5px] hover:text-accent">{r.number}</Link>{r.kind === "credit" && <span className="pill pill-info ms-1.5">{L("זיכוי", "Credit")}</span>}</td>
                <td className="max-w-[260px]">
                  <div className="truncate font-medium">{r.supplier}</div>
                  {r.flag && <div className={clsx("truncate text-[12px]", r.flagBlock ? "text-bad-ink" : "text-warn-ink")}>{r.flag}{r.flagCount > 1 ? ` +${r.flagCount - 1}` : ""}</div>}
                </td>
                <td className="whitespace-nowrap"><span className="ltr num">{r.invoice}</span></td>
                <td className="whitespace-nowrap text-ink-2">{r.month}</td>
                <td className="num text-end font-medium whitespace-nowrap">{r.amount}</td>
                <td className="text-ink-2">{r.dept}</td>
                <td><span className={`pill pill-${r.tone}`}><i className={`dot dot-${r.shape}`} />{r.statusLabel}</span></td>
                <td className="text-ink-2">{r.waiting ? <span className={clsx(r.mine && "font-medium text-accent")}>{r.mine ? L("אצלי", "Me") : r.waiting}</span> : "—"}</td>
                <td className={clsx("num whitespace-nowrap", r.overdue ? "text-bad-ink" : "text-ink-2")}>{r.due}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
