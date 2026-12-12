"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { saveRolesAction } from "./actions";

type Access = "full" | "read" | "none";
export type RoleCfg = { labelHe: string; labelEn: string; screens: Record<string, Access>; sensitive: Record<string, boolean>; actions: Record<string, boolean>; approvalLimit: number | null };
type Row = { key: string; he: string; en: string; noteHe?: string; noteEn?: string };

const NEXT: Record<Access, Access> = { full: "read", read: "none", none: "full" };

export function RolesMatrix({ roles, initial, screens, sensitive, actions, editable, authed }: { roles: string[]; initial: Record<string, RoleCfg>; screens: Row[]; sensitive: Row[]; actions: Row[]; editable: boolean; authed: boolean }) {
  const { L, locale } = useI18n();
  const [cfg, setCfg] = useState(initial);
  const dirty = useMemo(() => JSON.stringify(cfg) !== JSON.stringify(initial), [cfg, initial]);
  const label = (r: string) => (locale === "en" ? cfg[r].labelEn : cfg[r].labelHe);
  // the administrator role keeps every screen, user management and rules (enforced on the server as well)
  const locked = (r: string, group: string, k: string) => r === "admin" && (group === "screens" || (group === "actions" && (k === "manageUsers" || k === "manageRules")));
  const upd = (r: string, f: (c: RoleCfg) => RoleCfg) => editable && setCfg((x) => ({ ...x, [r]: f(x[r]) }));
  const cycle = (r: string, s: string) => !locked(r, "screens", s) && upd(r, (c) => ({ ...c, screens: { ...c.screens, [s]: NEXT[c.screens[s] ?? "none"] } }));
  const toggle = (r: string, g: "sensitive" | "actions", k: string) => !locked(r, g, k) && upd(r, (c) => ({ ...c, [g]: { ...c[g], [k]: !c[g][k] } }));

  const head = (
    <thead><tr><th className="min-w-[180px]" />{roles.map((r) => <th key={r} className="text-center">{label(r)}</th>)}</tr></thead>
  );
  const Dot = ({ on, lock, onClick, title }: { on: boolean; lock?: boolean; onClick: () => void; title: string }) => (
    <button type="button" onClick={onClick} disabled={!editable || lock} title={title} aria-pressed={on} aria-label={title}
      className={clsx("relative inline-block h-[22px] w-[38px] rounded-full border border-line transition-colors disabled:cursor-not-allowed", on ? "bg-accent" : "bg-fill-2", lock && "opacity-60")}>
      <span className={clsx("absolute top-[2px] h-4 w-4 rounded-full bg-surface shadow transition-all", on ? "start-[18px]" : "start-[2px]")} />
    </button>
  );

  const save = (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {dirty && <span className="text-[12.5px] text-warn-ink">{L("יש שינויים שלא נשמרו", "Unsaved changes")}</span>}
      {!authed && editable && <span className="text-[12.5px] text-warn-ink">{L("שמירה דורשת אימות מחדש (למעלה)", "Saving requires re-authentication (above)")}</span>}
      {dirty && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCfg(initial)}>{L("ביטול שינויים", "Discard")}</button>}
      <SubmitButton disabled={!editable || !authed || !dirty}>{L("שמירה", "Save")}</SubmitButton>
    </div>
  );

  return (
    <ActionForm action={saveRolesAction} className="space-y-6">
      <input type="hidden" name="config" value={JSON.stringify(cfg)} />

      <section className="card">
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
          <div className="flex-1"><h3 className="text-[15px]">{L("גישה לפי מסך", "Screen access")}</h3><div className="mt-0.5 text-[12.5px] text-ink-3">{L("לחיצה על תא מחליפה מלא → צפייה → מוסתר · מסך מוסתר לא מופיע בתפריט, בחיפוש ובצ׳אט", "Click a cell to cycle full → read → hidden · a hidden screen disappears from the menu, search and the AI chat")}</div></div>
          {save}
        </header>
        <div className="scroll-x">
          <table className="tbl">
            {head}
            <tbody>
              {screens.map((s) => (
                <tr key={s.key}>
                  <td className="font-medium">{locale === "en" ? s.en : s.he}</td>
                  {roles.map((r) => {
                    const v = cfg[r].screens[s.key] ?? "none";
                    const lock = locked(r, "screens", s.key);
                    return (
                      <td key={r} className="text-center">
                        <button type="button" onClick={() => cycle(r, s.key)} disabled={!editable || lock} title={lock ? L("נעול — מנהל המערכת תמיד שומר גישה להגדרות", "Locked — admin always keeps Settings") : undefined}
                          className={clsx("pill min-w-[64px] justify-center", v === "full" ? "pill-ok" : v === "read" ? "pill-info" : "pill-neutral", editable && !lock && "cursor-pointer hover:opacity-80", lock && "opacity-70")}>
                          <i className={clsx("dot", v === "full" ? "dot-solid" : v === "read" ? "dot-half" : "dot-hollow")} />
                          {v === "full" ? L("מלא", "Full") : v === "read" ? L("צפייה", "Read") : L("מוסתר", "Hidden")}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <header className="border-b border-line px-5 py-3.5"><h3 className="text-[15px]">{L("חשיפת מידע רגיש", "Sensitive data exposure")}</h3><div className="mt-0.5 text-[12.5px] text-ink-3">{L("גישה למסך אינה מספיקה — נתונים רגישים נחשפים בנפרד", "Screen access isn't enough — sensitive data is granted separately")}</div></header>
        <div className="scroll-x">
          <table className="tbl">
            {head}
            <tbody>
              {sensitive.map((s) => (
                <tr key={s.key}>
                  <td className="font-medium">{locale === "en" ? s.en : s.he}</td>
                  {roles.map((r) => <td key={r} className="text-center"><Dot on={!!cfg[r].sensitive[s.key]} onClick={() => toggle(r, "sensitive", s.key)} title={`${label(r)} · ${locale === "en" ? s.en : s.he}`} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <header className="border-b border-line px-5 py-3.5"><h3 className="text-[15px]">{L("הרשאות פעולה לפי תפקיד", "Action permissions by role")}</h3><div className="mt-0.5 text-[12.5px] text-ink-3">{L("גישה למסך קובעת מה רואים; הרשאת פעולה קובעת מה מותר לעשות בו. הצ׳אט AI כפוף לשתיהן.", "Screen access decides what you see; an action permission decides what you may do there. The AI chat is bound by both.")}</div></header>
        <div className="scroll-x">
          <table className="tbl">
            {head}
            <tbody>
              {actions.map((a) => (
                <tr key={a.key}>
                  <td><div className="font-medium">{locale === "en" ? a.en : a.he}</div>{a.noteHe && <div className="text-[11.5px] text-ink-3">{locale === "en" ? a.noteEn : a.noteHe}</div>}</td>
                  {roles.map((r) => <td key={r} className="text-center"><Dot on={!!cfg[r].actions[a.key]} lock={locked(r, "actions", a.key)} onClick={() => toggle(r, "actions", a.key)} title={`${label(r)} · ${locale === "en" ? a.en : a.he}`} /></td>)}
                </tr>
              ))}
              <tr>
                <td><div className="font-medium">{L("תקרת אישור (₪)", "Approval limit (₪)")}</div><div className="text-[11.5px] text-ink-3">{L("ריק = ללא תקרה · 0 = לא מאשר", "Empty = no limit · 0 = does not approve")}</div></td>
                {roles.map((r) => (
                  <td key={r} className="text-center">
                    <input className="inp inp-sm ltr w-24 text-center" inputMode="numeric" disabled={!editable} value={cfg[r].approvalLimit ?? ""} aria-label={`${label(r)} limit`}
                      onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ""); upd(r, (c) => ({ ...c, approvalLimit: v === "" ? null : Number(v) })); }} />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <header className="border-b border-line px-5 py-3.5"><h3 className="text-[15px]">{L("שמות התפקידים", "Role names")}</h3><div className="mt-0.5 text-[12.5px] text-ink-3">{L("התפקידים קבועים; אפשר לשנות את השם המוצג", "Roles are fixed; you can rename how they're shown")}</div></header>
        <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 xl:grid-cols-5">
          {roles.map((r) => (
            <div key={r} className="space-y-1.5">
              <div className="ltr text-[11.5px] text-ink-3">{r}</div>
              <input className="inp inp-sm" dir="rtl" disabled={!editable} value={cfg[r].labelHe} onChange={(e) => upd(r, (c) => ({ ...c, labelHe: e.target.value }))} aria-label={`${r} he`} />
              <input className="inp inp-sm" dir="ltr" disabled={!editable} value={cfg[r].labelEn} onChange={(e) => upd(r, (c) => ({ ...c, labelEn: e.target.value }))} aria-label={`${r} en`} />
            </div>
          ))}
        </div>
        <div className="border-t border-line px-5 py-3">{save}</div>
      </section>
    </ActionForm>
  );
}
