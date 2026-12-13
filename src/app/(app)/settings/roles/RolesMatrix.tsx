"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { ActionForm, SubmitButton, ActionButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { plural } from "@/lib/plural";
import { Switch } from "../_shared/client";
import { viewAsRoleAction } from "../users/actions";
import { saveRolesAction } from "./actions";

type Access = "full" | "read" | "none";
export type RoleCfg = { labelHe: string; labelEn: string; screens: Record<string, Access>; sensitive: Record<string, boolean>; actions: Record<string, boolean>; approvalLimit: number | null };
type Row = { key: string; he: string; en: string; noteHe?: string; noteEn?: string };

const fmtLimit = (n: number | null) => (n == null ? "" : n.toLocaleString("en-US"));

function Item({ title, note, children, lock, lockLabel, lockNote }: { title: string; note?: string; children: React.ReactNode; lock?: boolean; lockLabel: string; lockNote: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5">
      <div className="min-w-[160px] flex-1">
        <div className="text-[13.5px] font-medium">{title}{lock && <span className="pill pill-neutral ms-2 align-middle text-[11px]" title={lockNote}>{lockLabel}</span>}</div>
        {note && <div className="text-[12px] text-ink-3">{note}</div>}
      </div>
      {children}
    </li>
  );
}

/**
 * One role at a time: pick a role, then see and change its screens, sensitive data and actions in a single column.
 * All edits (across roles) are kept until the one sticky Save; the server applies the administrator lock rules again.
 */
export function RolesMatrix({ roles, initial, counts, screens, sensitive, actions, editable, authed, canViewAs }: { roles: string[]; initial: Record<string, RoleCfg>; counts: Record<string, number>; screens: Row[]; sensitive: Row[]; actions: Row[]; editable: boolean; authed: boolean; canViewAs: boolean }) {
  const { L, locale } = useI18n();
  const [cfg, setCfg] = useState(initial);
  const [sel, setSel] = useState(roles.find((r) => r !== "admin") ?? roles[0]);
  const changed = useMemo(() => roles.filter((r) => JSON.stringify(cfg[r]) !== JSON.stringify(initial[r])), [cfg, initial, roles]);
  const label = (r: string) => (locale === "en" ? cfg[r].labelEn : cfg[r].labelHe) || r;
  const t = (x: Row) => (locale === "en" ? x.en : x.he);
  // the administrator role keeps every screen, user management and rules (enforced on the server as well)
  const locked = (r: string, group: string, k: string) => r === "admin" && (group === "screens" || (group === "actions" && (k === "manageUsers" || k === "manageRules")));
  const upd = (f: (c: RoleCfg) => RoleCfg) => editable && setCfg((x) => ({ ...x, [sel]: f(x[sel]) }));
  const c = cfg[sel];
  const lockNote = L("נעול — מנהל המערכת שומר תמיד את כל המסכים, ניהול המשתמשים והחוקים", "Locked — the administrator always keeps every screen, user management and rules");
  const levels: [Access, string][] = [["full", L("מלא", "Full")], ["read", L("צפייה", "Read")], ["none", L("מוסתר", "Hidden")]];
  const shown = screens.filter((s) => (c.screens[s.key] ?? "none") !== "none").length;

  return (
    <div className="space-y-5">
      <div className="card card-pad">
        <div className="lbl">{L("בחירת תפקיד", "Choose a role")}</div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={L("תפקיד", "Role")}>
          {roles.map((r) => (
            <button key={r} type="button" aria-pressed={sel === r} onClick={() => setSel(r)} className="chip">
              {label(r)} <span className="n num">{counts[r] ?? 0}</span>
              {changed.includes(r) && <span className="dot dot-solid text-warn" title={L("שינויים שלא נשמרו", "Unsaved changes")} />}
            </button>
          ))}
        </div>
      </div>

      <section className="card" aria-label={label(sel)} data-testid="role-panel">
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px]">{label(sel)}</h3>
            <div className="mt-0.5 text-[12.5px] text-ink-3">
              {L(...plural(counts[sel] ?? 0, "משתמש פעיל אחד", "{n} משתמשים פעילים", "1 active user", "{n} active users"))}
              {" · "}{L(`רואה ${shown} מתוך ${screens.length} מסכים`, `sees ${shown} of ${screens.length} screens`)}
            </div>
          </div>
          {canViewAs && sel !== "admin" && <ActionButton action={viewAsRoleAction} fields={{ role: sel }} size="sm" variant="ghost">{L("צפייה במערכת בתור התפקיד", "View the system as this role")}</ActionButton>}
        </header>

        <div className="border-b border-line px-5 pb-1 pt-4">
          <h4 className="text-[14px]">{L("מסכים", "Screens")}</h4>
          <p className="text-[12.5px] text-ink-3">{L("מלא = צפייה ועבודה · צפייה = קריאה בלבד · מוסתר = לא מופיע בתפריט, בחיפוש ובצ׳אט", "Full = view and work · Read = read only · Hidden = gone from the menu, search and the AI chat")}</p>
        </div>
        <ul className="divide-y divide-[var(--line)]">
          {screens.map((s) => {
            const v = c.screens[s.key] ?? "none";
            const lock = locked(sel, "screens", s.key);
            return (
              <Item lockLabel={L("נעול", "Locked")} lockNote={lockNote} key={s.key} title={t(s)} lock={lock}>
                <div className="seg" role="group" aria-label={t(s)}>
                  {levels.map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={v === k} disabled={!editable || lock}
                      onClick={() => !lock && upd((x) => ({ ...x, screens: { ...x.screens, [s.key]: k } }))}>
                      {v === k && <span aria-hidden className="me-1">✓</span>}{l}
                    </button>
                  ))}
                </div>
              </Item>
            );
          })}
        </ul>

        <div className="border-y border-line px-5 pb-1 pt-4">
          <h4 className="text-[14px]">{L("מידע רגיש", "Sensitive data")}</h4>
          <p className="text-[12.5px] text-ink-3">{L("גישה למסך אינה מספיקה — מידע רגיש נפתח בנפרד", "Screen access isn't enough — sensitive data is granted separately")}</p>
        </div>
        <ul className="divide-y divide-[var(--line)]">
          {sensitive.map((s) => (
            <Item lockLabel={L("נעול", "Locked")} lockNote={lockNote} key={s.key} title={t(s)}>
              <Switch on={!!c.sensitive[s.key]} disabled={!editable} label={`${label(sel)} · ${t(s)}`} onChange={(on) => upd((x) => ({ ...x, sensitive: { ...x.sensitive, [s.key]: on } }))} />
            </Item>
          ))}
        </ul>

        <div className="border-y border-line px-5 pb-1 pt-4">
          <h4 className="text-[14px]">{L("פעולות", "Actions")}</h4>
          <p className="text-[12.5px] text-ink-3">{L("גישה למסך קובעת מה רואים; הרשאת פעולה קובעת מה מותר לעשות בו. הצ׳אט כפוף לשתיהן.", "Screen access decides what you see; an action permission decides what you may do there. The AI chat is bound by both.")}</p>
        </div>
        <ul className="divide-y divide-[var(--line)]">
          {actions.map((a) => {
            const lock = locked(sel, "actions", a.key);
            return (
              <Item lockLabel={L("נעול", "Locked")} lockNote={lockNote} key={a.key} title={t(a)} note={locale === "en" ? a.noteEn : a.noteHe} lock={lock}>
                <Switch on={!!c.actions[a.key]} disabled={!editable || lock} label={`${label(sel)} · ${t(a)}`} onChange={(on) => !lock && upd((x) => ({ ...x, actions: { ...x.actions, [a.key]: on } }))} />
              </Item>
            );
          })}
          <Item lockLabel={L("נעול", "Locked")} lockNote={lockNote} title={L("תקרת אישור", "Approval limit")} note={L("ריק = ללא תקרה · 0 = לא מאשר", "Empty = no limit · 0 = does not approve")}>
            <label className="flex items-center gap-2">
              <span className="text-[12.5px] text-ink-3">{c.approvalLimit == null ? L("ללא תקרה", "No limit") : c.approvalLimit === 0 ? L("לא מאשר", "Does not approve") : ""}</span>
              <span className="relative" dir="ltr">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3">₪</span>
                <input className="inp inp-sm num w-36 !pl-6" dir="ltr" inputMode="numeric" disabled={!editable} value={fmtLimit(c.approvalLimit)} aria-label={`${label(sel)} · ${L("תקרת אישור", "Approval limit")}`} placeholder={L("ללא תקרה", "No limit")}
                  onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ""); upd((x) => ({ ...x, approvalLimit: v === "" ? null : Number(v) })); }} />
              </span>
            </label>
          </Item>
        </ul>

        <div className="border-y border-line px-5 pb-1 pt-4"><h4 className="text-[14px]">{L("שם התפקיד", "Role name")}</h4><p className="text-[12.5px] text-ink-3">{L("התפקידים קבועים; אפשר לשנות את השם המוצג", "Roles are fixed; you can rename how they're shown")}</p></div>
        <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
          <label className="block"><span className="lbl">{L("בעברית", "Hebrew")}</span><input className="inp inp-sm" dir="rtl" disabled={!editable} value={c.labelHe} onChange={(e) => upd((x) => ({ ...x, labelHe: e.target.value }))} /></label>
          <label className="block"><span className="lbl">{L("באנגלית", "English")}</span><input className="inp inp-sm" dir="ltr" disabled={!editable} value={c.labelEn} onChange={(e) => upd((x) => ({ ...x, labelEn: e.target.value }))} /></label>
        </div>
      </section>

      {editable && (
        <ActionForm action={saveRolesAction} className="card-raised sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 px-4 py-3" id="roles-save">
          <input type="hidden" name="config" value={JSON.stringify(cfg)} />
          <span className={clsx("me-auto text-[12.5px]", changed.length ? "text-warn-ink" : "text-ink-3")}>
            {changed.length ? `${L("שינויים שלא נשמרו", "Unsaved changes")}: ${changed.map(label).join(", ")}` : L("אין שינויים", "No changes")}
          </span>
          {!authed && <span className="text-[12.5px] text-warn-ink">{L("שמירה דורשת אימות מחדש (למעלה)", "Saving requires re-authentication (above)")}</span>}
          {changed.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCfg(initial)}>{L("ביטול השינויים", "Discard")}</button>}
          <SubmitButton disabled={!authed || !changed.length}>{L("שמירה", "Save")}</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
