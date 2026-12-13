"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionForm, SubmitButton, ModalButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { RowMenu, type RowMenuItem } from "../_shared/client";
import { inviteUserAction, updateUserAction, resendInviteAction, setUserStatusAction, viewAsRoleAction } from "./actions";

export type URow = {
  id: string; code: string; name: string; email: string; role: string; status: string; mfa: boolean; lastLogin: string | null;
  approvalLimit: number | null; departments: string[]; delegateId: string | null; awayUntil: string | null; overrides: Record<string, boolean>; screens: Record<string, string>;
};
type Opt = { key: string; label: string };
type Common = { roles: Opt[]; allRoles: Opt[]; mediaNames: string[]; depts: Opt[]; actions: (Opt & { note: string })[]; roleActions: Record<string, Record<string, boolean>>; roleLimits: Record<string, number | null>; screens: Opt[]; roleScreens: Record<string, Record<string, string>>; people: Opt[]; authed: boolean; editable: boolean; isAdmin: boolean; meId: string };

/**
 * Which screens one person sees. Each screen follows the role unless a personal level is chosen here; the personal
 * level wins over the role (for example: a viewer who should see only Payments and Contracts).
 */
export function ScreenAccess({ screens, base, value, onChange, disabled }: { screens: Opt[]; base: Record<string, string>; value: Record<string, string>; onChange: (v: Record<string, string>) => void; disabled?: boolean }) {
  const { L } = useI18n();
  const lv = (k: string) => ({ full: L("מלא", "Full"), read: L("צפייה", "Read"), none: L("חסום", "Hidden") }[k] ?? k);
  const set = (s: string, v: string) => { const n = { ...value }; if (v) n[s] = v; else delete n[s]; onChange(n); };
  const only = (keep: string[]) => onChange(Object.fromEntries(screens.map((s) => [s.key, keep.includes(s.key) ? (base[s.key] && base[s.key] !== "none" ? base[s.key] : "read") : "none"])));
  const visible = screens.filter((s) => (value[s.key] ?? base[s.key] ?? "none") !== "none");
  return (
    <div data-testid="screen-access">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="lbl !mb-0">{L("גישה למסכים · הגדרה אישית גוברת על התפקיד", "Screen access · a personal setting wins over the role")}</span>
        <span className="flex-1" />
        {!disabled && <button type="button" className="btn btn-ghost btn-sm" data-testid="screens-only-visible" onClick={() => only(visible.map((s) => s.key))}>{L("נעילה למסכים המוצגים כעת", "Lock to the screens shown now")}</button>}
        {!disabled && <button type="button" className="btn btn-ghost btn-sm" data-testid="screens-reset" onClick={() => onChange({})}>{L("איפוס לתפקיד", "Reset to role")}</button>}
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {screens.map((s) => {
          const personal = value[s.key];
          const eff = personal ?? base[s.key] ?? "none";
          return (
            <label key={s.key} className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[13px]">
              <span className={`dot ${eff === "none" ? "dot-hollow text-ink-3" : "dot-solid text-ok"}`} />
              <span className="flex-1">{s.label}</span>
              <select className="sel inp-sm w-[150px]" data-screen={s.key} value={personal ?? ""} disabled={disabled} onChange={(e) => set(s.key, e.target.value)} aria-label={s.label}>
                <option value="">{L("לפי התפקיד", "From role")} · {lv(base[s.key] ?? "none")}</option>
                <option value="full">{L("מלא · אישי", "Full · personal")}</option>
                <option value="read">{L("צפייה · אישי", "Read · personal")}</option>
                <option value="none">{L("חסום · אישי", "Hidden · personal")}</option>
              </select>
            </label>
          );
        })}
      </div>
      <div className="hint">{L(`המשתמש יראה ${visible.length} מתוך ${screens.length} מסכים. מסך חסום נעלם מהתפריט, וגם כניסה ישירה לכתובת או לייצוא שלו נחסמת בשרת.`, `The user will see ${visible.length} of ${screens.length} screens. A hidden screen disappears from the menu, and its address and exports are refused by the server too.`)}</div>
      <div className="hint">{L("מסך מוסתר או לצפייה בלבד מכבה גם את הפעולות שלו: אישורים (אישור דרישות), כספים (תשלום ואצוות תשלום), חריגות (אימות בנק), ספקים (שינוי בנק והזמנה), חוזים (חתימה), הגדרות (ניהול משתמשים וכללים).", "A hidden or read-only screen also turns off its actions: Approvals (approve), Finance (pay, batches), Exceptions (verify bank), Suppliers (bank change, invite), Contracts (sign), Settings (manage users and rules).")}</div>
    </div>
  );
}

export function InviteUser({ roles, depts, screens, roleScreens, mediaNames, isAdmin = true }: { roles: Opt[]; depts: Opt[]; screens: Opt[]; roleScreens: Record<string, Record<string, string>>; mediaNames: string[]; isAdmin?: boolean }) {
  const { L, locale } = useI18n();
  const [role, setRole] = useState("viewer");
  const [sc, setSc] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState(false);
  return (
    <ModalButton label={L("הזמנת משתמש", "Invite user")} title={L("הזמנת משתמש", "Invite user")} variant="primary" wide>
      {(close) => (
        <ActionForm action={inviteUserAction} onDone={close} className="space-y-3">
          {(s) => (
            <>
              <label className="block"><span className="lbl">{L("שם מלא", "Full name")}</span><input name="name" required className="inp" />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
              <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input name="email" type="email" required className="inp ltr" />{s.fieldErrors?.email && <div className="err">{s.fieldErrors.email}</div>}</label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="lbl">{L("תפקיד", "Role")}</span>
                  <select name="role" value={role} onChange={(e) => setRole(e.target.value)} className="sel inp">{roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
                  {s.fieldErrors?.role && <div className="err">{s.fieldErrors.role}</div>}
                </label>
                <label className="block"><span className="lbl">{L("שפה", "Language")}</span>
                  <select name="locale" defaultValue={locale} className="sel inp"><option value="he">עברית</option><option value="en">English</option></select>
                </label>
              </div>
              <label className="block"><span className="lbl">{L("תקרת אישור (₪) — ריק = לפי התפקיד", "Approval limit (₪) — empty = role default")}</span><input name="approvalLimit" inputMode="numeric" className="inp ltr" disabled={!isAdmin} />{s.fieldErrors?.approvalLimit && <div className="err">{s.fieldErrors.approvalLimit}</div>}</label>
              <fieldset><span className="lbl">{L("מחלקות", "Departments")}</span>
                <div className="flex flex-wrap gap-2">{depts.map((d) => <label key={d.key} className="chip"><input type="checkbox" name="departments" value={d.key} className="chk" />{d.label}</label>)}</div>
              </fieldset>
              <input type="hidden" name="screens" value={JSON.stringify(custom && role !== "admin" ? sc : {})} />
              {role !== "admin" && (
                <div>
                  <label className="chip"><input type="checkbox" className="chk" data-testid="custom-screens" checked={custom} onChange={(e) => setCustom(e.target.checked)} />{L("בחירת מסכים ספציפיים למשתמש הזה", "Choose specific screens for this user")}</label>
                  {custom && <div className="mt-2"><ScreenAccess screens={screens} base={roleScreens[role] ?? {}} value={sc} onChange={setSc} /></div>}
                </div>
              )}
              <MediaNote names={mediaNames} />
              <div className="hint">{L("המשתמש יקבל מייל עם קישור להגדרת סיסמה. הזמנת מנהל מערכת או בחירת מסכים אישית דורשות אימות מחדש.", "The user receives an email link to set a password. Inviting an admin or choosing personal screens requires re-authentication.")}</div>
              <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{L("שליחת הזמנה", "Send invitation")}</SubmitButton></div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Media budgets follow a named list, never the role or the screens chosen here. */
function MediaNote({ names }: { names: string[] }) {
  const { L } = useI18n();
  const who = names.length ? names.join(", ") : L("אין מורשים", "nobody");
  return <div className="hint" data-testid="media-note">{L(`תקציבי מדיה: רק למורשים בשם (כרגע: ${who}). התפקיד והמסכים שנבחרים כאן לא פותחים אותם.`, `Media budgets: named users only (currently: ${who}). The role and screens chosen here do not open them.`)}</div>;
}

/** Row actions: "Edit" stays visible; the rest sit in a "⋯" menu whose items post the row's (hidden) forms. */
export function UserActions({ u, c }: { u: URow; c: Common }) {
  const { L } = useI18n();
  const fid = (k: string) => `ua-${u.id}-${k}`;
  const items: RowMenuItem[] = [];
  const forms: React.ReactNode[] = [];
  const hidden = (k: string, action: typeof resendInviteAction, fields: Record<string, string>) => forms.push(
    <ActionForm key={k} id={fid(k)} action={action} className="hidden">{Object.entries(fields).map(([n, v]) => <input key={n} type="hidden" name={n} value={v} />)}</ActionForm>,
  );
  if (c.editable && u.status === "invited") { items.push({ label: L("שליחת ההזמנה מחדש", "Resend invitation"), formId: fid("resend") }); hidden("resend", resendInviteAction, { id: u.id }); }
  if (c.editable && u.id !== c.meId) {
    if (u.status === "disabled") { items.push({ label: L("הפעלה מחדש", "Enable"), formId: fid("enable") }); hidden("enable", setUserStatusAction, { id: u.id, status: "active" }); }
    else { items.push({ label: L("השבתה", "Disable"), formId: fid("disable"), danger: true, confirm: L(`להשבית את ${u.name}? כל ההתחברויות ינותקו.`, `Disable ${u.name}? All sessions will be signed out.`) }); hidden("disable", setUserStatusAction, { id: u.id, status: "disabled" }); }
  }
  if (c.isAdmin && u.role !== "admin") { items.push({ label: L("צפייה במערכת בתור התפקיד", "View as this role"), formId: fid("viewas") }); hidden("viewas", viewAsRoleAction, { role: u.role }); }
  return (
    <div className="flex items-center gap-1 whitespace-nowrap">
      {c.editable && <EditUser u={u} c={c} />}
      <RowMenu label={L(`פעולות נוספות · ${u.name}`, `More actions · ${u.name}`)} items={items} />
      {forms}
    </div>
  );
}

function EditUser({ u, c }: { u: URow; c: Common }) {
  const { L } = useI18n();
  // the form mounts each time the dialog opens, so its state always starts from the current row
  return (
    <ModalButton label={L("עריכה", "Edit")} title={u.name} size="sm" wide>
      {(close) => <EditUserForm u={u} c={c} close={close} />}
    </ModalButton>
  );
}

type Snapshot = Record<"name" | "role" | "approvalLimit" | "delegateId" | "awayUntil" | "overrides" | "screens" | "departments", string>;
const canon = (v: unknown) => { try { const o = JSON.parse(String(v ?? "{}")) as Record<string, unknown>; return JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]])); } catch { return String(v); } };
/** Drop every field that still equals the opening value, so a save changes only what was edited. */
function onlyChanged(fd: FormData, init: Snapshot) {
  for (const k of ["name", "role", "approvalLimit", "delegateId", "awayUntil"] as const) if (fd.has(k) && String(fd.get(k)).trim() === init[k]) fd.delete(k);
  for (const k of ["overrides", "screens"] as const) if (fd.has(k) && canon(fd.get(k)) === canon(init[k])) fd.delete(k);
  if (fd.has("deptsField") && fd.getAll("departments").map(String).sort().join(",") === init.departments) { fd.delete("deptsField"); fd.delete("departments"); }
}

function EditUserForm({ u, c, close }: { u: URow; c: Common; close: () => void }) {
  const { L } = useI18n();
  const [ov, setOv] = useState<Record<string, boolean>>(u.overrides);
  const [role, setRole] = useState(u.role);
  const [sc, setSc] = useState<Record<string, string>>(u.screens);
  const anchor = useRef<HTMLInputElement>(null);
  const init = useMemo<Snapshot>(() => ({
    name: u.name, role: u.role, approvalLimit: u.approvalLimit == null ? "" : String(u.approvalLimit), delegateId: u.delegateId ?? "", awayUntil: u.awayUntil?.slice(0, 10) ?? "",
    overrides: JSON.stringify(u.overrides), screens: JSON.stringify(u.role === "admin" ? {} : u.screens), departments: [...u.departments].sort().join(","),
  }), [u]);
  useEffect(() => {
    const f = anchor.current?.form;
    if (!f) return;
    const h = (e: FormDataEvent) => onlyChanged(e.formData, init);
    f.addEventListener("formdata", h);
    return () => f.removeEventListener("formdata", h);
  }, [init]);
  const base = c.roleActions[role] ?? {};
  const roleName = (r: string) => c.allRoles.find((x) => x.key === r)?.label ?? r;
  const roleChanged = role !== u.role;
  const cycle = (a: string) => setOv((o) => {
    const n = { ...o };
    if (!(a in n)) n[a] = !base[a];
    else delete n[a];
    return n;
  });
  return (
    <ActionForm action={updateUserAction} onDone={close} className="space-y-4">
      {(s) => (
        <>
          <input ref={anchor} type="hidden" name="id" value={u.id} />
          <input type="hidden" name="deptsField" value="1" />
          {c.isAdmin && <input type="hidden" name="overrides" value={JSON.stringify(ov)} />}
          <input type="hidden" name="screens" value={JSON.stringify(role === "admin" ? {} : sc)} />
          <div className="ltr text-[12.5px] text-ink-3">{u.email}</div>
          {!c.authed && <div className="notice notice-warn text-[13px]">{L("שינוי תפקיד, תקרת אישור או הרשאות אישיות דורש אימות מחדש — אמתו בראש העמוד לפני השמירה.", "Changing role, approval limit or personal permissions requires re-authentication — confirm at the top of the page first.")}</div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="lbl">{L("שם", "Name")}</span><input name="name" defaultValue={u.name} className="inp" />{s.fieldErrors?.name && <div className="err">{s.fieldErrors.name}</div>}</label>
            <label className="block"><span className="lbl">{L("תפקיד", "Role")}</span>
              <select name="role" value={role} onChange={(e) => setRole(e.target.value)} disabled={u.id === c.meId} className="sel inp">{c.roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
              {u.id === c.meId && <input type="hidden" name="role" value={u.role} />}
              {s.fieldErrors?.role ? <div className="err">{s.fieldErrors.role}</div> : u.id === c.meId && <div className="hint">{L("אי אפשר לשנות את התפקיד של עצמך", "You can't change your own role")}</div>}
            </label>
            {roleChanged && (
              <div className="notice notice-warn text-[13px] sm:col-span-2" role="status" data-testid="role-change">
                <div><div className="font-medium">{L("שינוי תפקיד", "Role change")}: {roleName(u.role)} {L("←", "→")} {roleName(role)}</div>
                <div className="opacity-90">{L(`עם השמירה ${u.name} יקבל/תקבל מיד את המסכים וההרשאות של ״${roleName(role)}״. השינוי נרשם ביומן הביקורת.`, `On save, ${u.name} immediately gets the screens and permissions of “${roleName(role)}”. The change is written to the audit log.`)}</div></div>
              </div>
            )}
            <label className="block"><span className="lbl">{L("תקרת אישור (₪)", "Approval limit (₪)")}</span>
              <input name="approvalLimit" defaultValue={u.approvalLimit ?? ""} disabled={!c.isAdmin} inputMode="numeric" className="inp ltr" placeholder={c.roleLimits[role] == null ? L("ללא תקרה", "No limit") : String(c.roleLimits[role])} />
              {s.fieldErrors?.approvalLimit ? <div className="err">{s.fieldErrors.approvalLimit}</div> : <div className="hint">{L("ריק = ברירת המחדל של התפקיד", "Empty = role default")}</div>}
            </label>
            <fieldset><span className="lbl">{L("מחלקות", "Departments")}</span>
              <div className="flex flex-wrap gap-1.5">{c.depts.map((d) => <label key={d.key} className="chip"><input type="checkbox" name="departments" value={d.key} defaultChecked={u.departments.includes(d.key)} className="chk" />{d.label}</label>)}</div>
            </fieldset>
            <label className="block"><span className="lbl">{L("ממלא מקום", "Delegate")}</span>
              <select name="delegateId" defaultValue={u.delegateId ?? ""} className="sel inp"><option value="">—</option>{c.people.filter((p) => p.key !== u.id).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
              {s.fieldErrors?.delegateId && <div className="err">{s.fieldErrors.delegateId}</div>}
            </label>
            <label className="block"><span className="lbl">{L("בחופשה עד", "Away until")}</span>
              <input type="date" name="awayUntil" defaultValue={u.awayUntil?.slice(0, 10) ?? ""} className="inp ltr" />
              {s.fieldErrors?.awayUntil ? <div className="err">{s.fieldErrors.awayUntil}</div> : <div className="hint">{L("בזמן החופשה אישורים חדשים מנותבים לממלא המקום", "While away, new approvals route to the delegate")}</div>}
            </label>
          </div>
          {role === "admin"
            ? <div className="hint">{L("מנהל מערכת רואה תמיד את כל המסכים.", "An administrator always sees every screen.")}</div>
            : <ScreenAccess screens={c.screens} base={c.roleScreens[role] ?? {}} value={sc} onChange={setSc} disabled={u.id === c.meId} />}
          <MediaNote names={c.mediaNames} />
          {c.isAdmin && <div>
            <div className="lbl">{L("הרשאות פעולה אישיות · חריגה אישית גוברת על התפקיד", "Personal action permissions · an override wins over the role")}</div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {c.actions.map((a) => {
                const has = a.key in ov;
                const eff = has ? ov[a.key] : !!base[a.key];
                return (
                  <button type="button" key={a.key} onClick={() => cycle(a.key)} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-start text-[13px] hover:bg-fill">
                    <span className={`dot ${eff ? "dot-solid text-ok" : "dot-hollow text-ink-3"}`} />
                    <span className="flex-1">{a.label}</span>
                    <span className={`pill ${has ? (eff ? "pill-ok" : "pill-bad") : "pill-neutral"}`}>{has ? (eff ? L("מותר · אישי", "Allowed · personal") : L("חסום · אישי", "Denied · personal")) : L("מהתפקיד", "From role")}</span>
                  </button>
                );
              })}
            </div>
            <div className="hint">{L("לחיצה מחליפה: מהתפקיד → היפוך אישי → מהתפקיד", "Click to toggle: from role → personal override → from role")}</div>
          </div>}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button><SubmitButton>{roleChanged ? L(`שמירה ושינוי התפקיד ל״${roleName(role)}״`, `Save and change role to “${roleName(role)}”`) : L("שמירה", "Save")}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
