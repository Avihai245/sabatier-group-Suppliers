"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as Icons from "lucide-react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";
import { useToast, ActionForm, SubmitButton } from "@/components/ui/client";
import { markRead, setPref, setDigest, saveSlackWebhook } from "./actions";
import { NOTIF_EVENTS } from "./events";

type N = { id: string; kind: string; title: string; body: string | null; link: string | null; read: boolean; when: string };

function KindIcon({ kind }: { kind: string }) {
  const ev = NOTIF_EVENTS.find((e) => e.key === kind) ?? NOTIF_EVENTS[NOTIF_EVENTS.length - 1];
  const C = (Icons as unknown as Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>>)[ev.icon] ?? Icons.Bell;
  const bg = { ok: "bg-ok-bg text-ok-ink", warn: "bg-warn-bg text-warn-ink", bad: "bg-bad-bg text-bad-ink", info: "bg-accent-100 text-accent" }[ev.tone];
  return <span className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-[10px]", bg)}><C size={16} strokeWidth={1.6} /></span>;
}

export function NotifList({ items }: { items: N[] }) {
  const { L } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const open = async (n: N) => {
    setBusy(n.id);
    const r = await markRead(n.id);
    if (!r.ok) { toast({ tone: "bad", title: L("הפעולה לא בוצעה", "Action failed"), body: r.error }); setBusy(null); return; }
    start(() => { if (n.link) router.push(n.link); else router.refresh(); });
    setBusy(null);
  };
  return (
    <ul className="divide-y divide-[var(--line)]">
      {items.map((n) => (
        <li key={n.id}>
          <button type="button" onClick={() => open(n)} disabled={busy === n.id} className={clsx("flex w-full items-start gap-3 px-5 py-3.5 text-start transition-colors hover:bg-fill/60", !n.read && "bg-accent-50/40")}>
            <KindIcon kind={n.kind} />
            <span className="min-w-0 flex-1">
              <span className={clsx("block truncate text-[13.5px]", !n.read ? "font-medium text-ink" : "text-ink-2")}>{n.title}</span>
              {n.body && <span className="mt-0.5 block truncate text-[12.5px] text-ink-3">{n.body}</span>}
            </span>
            <span className="shrink-0 text-[12px] text-ink-3">{n.when}</span>
            <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-[var(--accent)]")} aria-label={n.read ? undefined : L("לא נקרא", "unread")} />
          </button>
        </li>
      ))}
    </ul>
  );
}

type Pref = { event: string; email: boolean; app: boolean; slack: boolean };

function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={clsx("relative inline-block h-[21px] w-9 rounded-full transition-colors disabled:opacity-40", on ? "bg-[var(--accent-solid)]" : "bg-fill-2")}>
      <span className={clsx("absolute top-[3px] h-[15px] w-[15px] rounded-full bg-[var(--surface)] shadow transition-all", on ? "start-[18px]" : "start-[3px]")} />
    </button>
  );
}

export function PrefMatrix({ prefs, digest, slackReady }: { prefs: Pref[]; digest: boolean; slackReady: boolean }) {
  const { L, locale } = useI18n();
  const toast = useToast();
  const router = useRouter();
  const [rows, setRows] = useState(prefs);
  const [dg, setDg] = useState(digest);
  const change = async (event: string, ch: "email" | "app" | "slack", v: boolean) => {
    const prev = rows;
    setRows(rows.map((r) => (r.event === event ? { ...r, [ch]: v } : r)));
    const r = await setPref(event, ch, v);
    if (!r.ok) { setRows(prev); toast({ tone: "bad", title: L("ההעדפה לא נשמרה", "Preference not saved"), body: r.error }); }
  };
  const toggleDigest = async (v: boolean) => {
    setDg(v);
    const r = await setDigest(v);
    if (!r.ok) { setDg(!v); toast({ tone: "bad", title: L("ההגדרה לא נשמרה", "Setting not saved"), body: r.error }); }
    else { toast({ tone: "ok", title: r.message ?? "" }); router.refresh(); }
  };
  return (
    <div>
      <table className="tbl">
        <thead><tr><th>{L("אירוע", "Event")}</th><th className="w-16 text-center">{L("מייל", "Email")}</th><th className="w-16 text-center">{L("במערכת", "In-app")}</th><th className="w-16 text-center">Slack</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const ev = NOTIF_EVENTS.find((e) => e.key === r.event)!;
            const name = locale === "en" ? ev.en : ev.he;
            return (
              <tr key={r.event}>
                <td className="text-[13px]">{name}</td>
                {(["email", "app", "slack"] as const).map((ch) => (
                  <td key={ch} className="text-center"><Toggle on={r[ch]} label={`${name} · ${ch}`} onChange={(v) => change(r.event, ch, v)} /></td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!slackReady && <div className="border-t border-line px-3 py-2.5 text-[12px] text-ink-3">{L("עמודת Slack נשמרת, אך משלוח בפועל דורש כתובת Incoming Webhook של Slack שמוגדרת לארגון (למטה).", "The Slack column is stored, but delivery requires the organization's Slack incoming-webhook URL (below).")}</div>}
      <div className="flex items-start gap-3 border-t border-line px-3 py-3.5">
        <Toggle on={dg} onChange={toggleDigest} label={L("סיכום יומי", "Daily digest")} />
        <div className="text-[13px]">
          <div className="font-medium">{L("איחוד התראות", "Digest")}</div>
          <div className="text-ink-3">{L("סיכום יומי אחד ב־08:00 במקום התראה לכל פעולה — מונע התעלמות מהתראות. ההתראות במערכת ממשיכות להופיע.", "One daily summary at 08:00 instead of one email per action — prevents alert fatigue. In-app notifications keep appearing.")}</div>
        </div>
      </div>
    </div>
  );
}

export function SlackForm({ current }: { current: string }) {
  const { L } = useI18n();
  return (
    <ActionForm action={saveSlackWebhook} className="space-y-2">
      {(s) => (<>
        <label className="block"><span className="lbl">{L("כתובת Incoming Webhook", "Incoming webhook URL")}</span>
          <input name="url" type="url" className="inp ltr" placeholder="https://hooks.slack.com/services/…" defaultValue={current} aria-invalid={!!s.fieldErrors?.url} />
          {s.fieldErrors?.url ? <div className="err">{s.fieldErrors.url}</div> : <div className="hint">{L("יוצרים ב־Slack: Apps ← Incoming Webhooks ← Add to channel. שדה ריק מסיר את החיבור.", "Create it in Slack: Apps → Incoming Webhooks → Add to channel. Leave empty to disconnect.")}</div>}
        </label>
        <SubmitButton size="sm">{L("שמירה", "Save")}</SubmitButton>
      </>)}
    </ActionForm>
  );
}
