"use client";
import { useRouter, usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/i18n/client";
import { ActionForm, ModalButton, SubmitButton } from "@/components/ui/client";
import { saveReport } from "./actions";

type Opt = { key: string; label: string };
type P = { type: string; range: string; from?: string; to?: string; dept?: string; cat?: string; cur?: string };

export function ReportForm({ params, types, ranges, depts, cats }: { params: P; types: Opt[]; ranges: Opt[]; depts: Opt[]; cats: Opt[] }) {
  const { L } = useI18n();
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [p, setP] = useState<P>(params);
  const go = (next: P) => {
    setP(next);
    if (next.range === "custom" && !(next.from && next.to)) return; // wait for both dates
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    start(() => router.replace(`${path}?${q}`, { scroll: false }));
  };
  const set = (k: keyof P) => (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => go({ ...p, [k]: e.target.value || undefined });
  return (
    <div className="space-y-5">
      <div>
        <div className="lbl">{L("סוג דוח", "Report type")}</div>
        <div className="flex flex-wrap gap-1.5">
          {types.map((t) => <button key={t.key} type="button" className="chip" aria-pressed={p.type === t.key} onClick={() => go({ ...p, type: t.key })}>{t.label}</button>)}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="lbl">{L("טווח", "Range")}</span>
          <select className="sel" value={p.range} onChange={set("range")}>{ranges.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
        </label>
        {p.range === "custom" ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="lbl">{L("מתאריך", "From")}</span><input type="date" className="inp" value={p.from ?? ""} onChange={set("from")} /></label>
            <label className="block"><span className="lbl">{L("עד תאריך", "To")}</span><input type="date" className="inp" value={p.to ?? ""} onChange={set("to")} /></label>
          </div>
        ) : <div />}
      </div>
      <div>
        <div className="lbl">{L("מסננים", "Filters")}</div>
        <div className="grid gap-2 sm:grid-cols-3">
          <select className="sel" value={p.dept ?? ""} onChange={set("dept")} aria-label={L("מחלקה", "Department")}>
            <option value="">{L("כל המחלקות", "All departments")}</option>{depts.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
          <select className="sel" value={p.cat ?? ""} onChange={set("cat")} aria-label={L("קטגוריה", "Category")}>
            <option value="">{L("כל הקטגוריות", "All categories")}</option>{cats.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
          <select className="sel" value={p.cur ?? ""} onChange={set("cur")} aria-label={L("מטבע", "Currency")}>
            <option value="">{L("כל המטבעות", "All currencies")}</option><option value="ILS">₪ ILS</option><option value="USD">$ USD</option>
          </select>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line pt-4">
        {pending && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />}
        <span className="flex-1 text-[12.5px] text-ink-3">{pending ? L("מפיק תצוגה מקדימה…", "Building preview…") : L("התצוגה המקדימה מתעדכנת עם כל שינוי", "The preview updates with every change")}</span>
        <ModalButton label={L("שמירת הדוח", "Save report")} title={L("שמירת דוח", "Save report")} size="sm">
          {(close) => (
            <ActionForm action={saveReport} onDone={close} className="space-y-3">
              {(s) => (<>
                <input type="hidden" name="params" value={JSON.stringify(p)} />
                <label className="block"><span className="lbl">{L("שם הדוח", "Report name")}</span><input name="name" className="inp" autoFocus maxLength={80} aria-invalid={!!s.fieldErrors?.name} />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
                <label className="block"><span className="lbl">{L("תיאור · לא חובה", "Description · optional")}</span><input name="note" className="inp" maxLength={160} /></label>
                <div className="hint">{L("הדוח נשמר עם סוג, טווח ומסננים, וזמין לכל המשתמשים בארגון שמורשים לסוג הדוח.", "Saved with its type, range and filters; available to everyone in the organization allowed to run this report type.")}</div>
                <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שמירה", "Save")}</SubmitButton></div>
              </>)}
            </ActionForm>
          )}
        </ModalButton>
      </div>
    </div>
  );
}
