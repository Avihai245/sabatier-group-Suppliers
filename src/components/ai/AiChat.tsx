"use client";
// Payrail AI assistant drawer: suggestions, message list (text + bullets + link), loading state,
// conversation kept in sessionStorage for the browser tab. Answers come from POST /api/ai.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, X, ArrowUp, Trash2 } from "lucide-react";
import clsx from "clsx";
import { useI18n } from "@/i18n/client";

type Msg = { role: "user" | "ai"; text: string; bullets?: string[]; link?: { label: string; href: string } | null; error?: boolean };
const KEY = "payrail.ai.history";

export function AiChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { L } = useI18n();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loaded = useRef(false);
  useEffect(() => {
    if (!loaded.current) {
      // first pass: restore the stored conversation instead of overwriting it with the empty initial state
      loaded.current = true;
      try { const raw = sessionStorage.getItem(KEY); if (raw) { setMsgs(JSON.parse(raw)); return; } } catch { /* ignore */ }
    }
    try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-40))); } catch { /* ignore */ }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy, open]);
  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 50);
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);

  const ask = async (qRaw?: string) => {
    const q = (qRaw ?? input).trim();
    if (!q || busy) return;
    setInput("");
    const history = msgs.filter((m) => !m.error).slice(-6).map((m) => ({ role: m.role, text: [m.text, ...(m.bullets ?? [])].join("\n") }));
    setMsgs((x) => [...x, { role: "user", text: q }]);
    setBusy(true);
    try {
      const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q, history }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setMsgs((x) => [...x, { role: "ai", text: d.error ?? L("השאלה לא נענתה. נסו שוב.", "The question wasn't answered. Try again."), error: true }]);
      else setMsgs((x) => [...x, { role: "ai", text: d.text, bullets: d.bullets ?? [], link: d.link ?? null }]);
    } catch {
      setMsgs((x) => [...x, { role: "ai", text: L("אין חיבור לשרת. ההודעה לא נשלחה — נסו שוב.", "No connection to the server. Nothing was sent — try again."), error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const suggestions = [
    L("מה מחכה לאישור שלי?", "What's waiting for my approval?"),
    L("אילו תשלומים יוצאים השבוע?", "Which payments go out this week?"),
    L("מה באיחור?", "What's overdue?"),
    L("אילו חריגות פתוחות?", "Which exceptions are open?"),
    L("אילו מסמכים פגים בקרוב?", "Which documents expire soon?"),
    L("מי הספק ששולם לו הכי הרבה?", "Who is our top supplier by spend?"),
  ];

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="Payrail AI">
      <div className="absolute inset-0" style={{ background: "var(--scrim)" }} onClick={onClose} />
      <aside className="card-raised fade-in absolute inset-y-2 end-2 flex w-[min(440px,calc(100vw-16px))] flex-col overflow-hidden">
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-accent-100 text-accent"><Sparkles size={16} strokeWidth={1.6} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[14.5px] font-medium">Payrail AI</div>
            <div className="text-[11.5px] text-ink-3">{L("מחובר לנתוני הארגון · פנימי בלבד · לפי ההרשאות שלך", "Connected to your organization's data · internal · scoped to your permissions")}</div>
          </div>
          {msgs.length > 0 && <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setMsgs([])} aria-label={L("ניקוי השיחה", "Clear conversation")} title={L("ניקוי השיחה", "Clear conversation")}><Trash2 size={15} strokeWidth={1.6} /></button>}
          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label={L("סגירה", "Close")}><X size={16} strokeWidth={1.6} /></button>
        </header>

        <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          <Bubble m={{ role: "ai", text: L("שלום. אני מחובר לנתוני הארגון — ספקים, דרישות תשלום, חריגות, מסמכים והוצאות — ועונה רק על מה שמותר לך לראות. אפשר לשאול בשפה חופשית, או לבחור אחת מההצעות.", "Hi. I'm connected to your organization's data — suppliers, payment requests, exceptions, documents and spend — and only answer with what you're allowed to see. Ask freely, or pick a suggestion.") }} />
          {msgs.map((m, i) => <Bubble key={i} m={m} onLink={(href) => { onClose(); router.push(href); }} />)}
          {busy && (
            <div className="flex gap-2" aria-live="polite">
              <div className="rounded-[12px] rounded-es-[4px] bg-fill px-3.5 py-3">
                <span className="inline-flex gap-1">{[0, 1, 2].map((i) => <i key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 160}ms` }} />)}</span>
                <span className="sr-only">{L("מחפש בנתונים…", "Looking through the data…")}</span>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-line px-4 pb-4 pt-3">
          <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
            {suggestions.map((s) => <button key={s} type="button" className="chip shrink-0" disabled={busy} onClick={() => ask(s)}>{s}</button>)}
          </div>
          <form method="post" className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); ask(); }}>
            <input ref={inputRef} className="inp" value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} placeholder={L("שאלה על ספק, תשלום, חריגה…", "Ask about a supplier, payment, exception…")} aria-label={L("שאלה", "Question")} />
            <button type="submit" className="btn btn-primary btn-icon shrink-0" disabled={busy || !input.trim()} aria-label={L("שליחה", "Send")}><ArrowUp size={16} strokeWidth={1.8} /></button>
          </form>
        </div>
      </aside>
    </div>
  );
}

function Bubble({ m, onLink }: { m: Msg; onLink?: (href: string) => void }) {
  const { L } = useI18n();
  const user = m.role === "user";
  return (
    <div className={clsx("flex", user ? "justify-end" : "justify-start")}>
      <div className={clsx("max-w-[90%] px-3.5 py-2.5 text-[13px] leading-relaxed",
        user ? "rounded-[12px] rounded-ee-[4px] text-white" : "rounded-[12px] rounded-es-[4px] bg-fill text-ink",
        m.error && "border border-[color-mix(in_srgb,var(--bad)_40%,transparent)] bg-bad-bg text-bad-ink")}
        style={user ? { background: "var(--accent-solid)" } : undefined}>
        <div className="whitespace-pre-line">{m.text}</div>
        {!!m.bullets?.length && (
          <ul className="mt-2 space-y-1">
            {m.bullets.map((b, i) => <li key={i} className="flex gap-2 text-[12.5px] text-ink-2"><span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink-3" /><span className="min-w-0">{b}</span></li>)}
          </ul>
        )}
        {m.link && onLink && <button type="button" className="btn btn-sm mt-2.5" onClick={() => onLink(m.link!.href)}>{m.link.label} {L("‹", "›")}</button>}
      </div>
    </div>
  );
}
