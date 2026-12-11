"use client";
/*
  /welcome: a scroll-craft "split stage" page (see docs/scrollcraft/builds/welcome/BRIEF.md).
  The engine (public/scrollcraft/scrollcraft.js) drives every data-sc-* attribute; this component
  only writes markup, mounts the engine, and runs the signature move: the twin ledger, where one
  sample invoice travels down both columns from the same scroll value.
*/
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { ShieldCheck, X, Check, Loader2, Smartphone, Landmark, ArrowLeft, ArrowRight, Languages } from "lucide-react";

type Locale = "he" | "en";
type Api = { destroy: () => void; layout: () => void };
declare global {
  interface Window { ScrollCraft?: { mount: (root?: Element | string, opts?: object) => Api } }
}

// A labelled sample: the same invoice the ledger runs. Amounts are illustrative, not data.
const SAMPLE = { supplier: "Studio Lumen", invoice: "4471", amount: 18400 };

// The checks the real system runs on every payment request (src/lib/engine/validation.ts).
const CHECKS: { he: string; en: string; dup?: boolean }[] = [
  { he: "הספק פעיל", en: "Supplier is active" },
  { he: "מספר חשבונית לא הוגש בעבר", en: "Invoice number not submitted before", dup: true },
  { he: "הקובץ לא הוגש בעבר", en: "File not submitted before", dup: true },
  { he: "מסמכי חובה בתוקף", en: "Required documents valid" },
  { he: "חוזה חתום ובתוקף", en: "Signed, valid contract" },
  { he: "חשבון בנק מאומת", en: "Verified bank account" },
  { he: "חודש החיוב פתוח", en: "Billing month open" },
  { he: "מע״מ וסה״כ תואמים", en: "VAT and total reconcile" },
  { he: "סכום מול ממוצע 6 חודשים", en: "Amount vs 6-month average" },
  { he: "יתרת תקציב הפרויקט", en: "Project budget remaining" },
];

const MANUAL: { he: string; en: string; at: number; bad?: boolean }[] = [
  { he: "החשבונית מגיעה במייל", en: "The invoice arrives by email", at: 0.04 },
  { he: "מועברת לאישור בוואטסאפ", en: "Forwarded for approval on WhatsApp", at: 0.16 },
  { he: "נרשמת בגיליון של הכספים", en: "Logged in the finance spreadsheet", at: 0.28 },
  { he: "שולמה", en: "Paid", at: 0.42 },
  { he: "אותה חשבונית, שוב, מכתובת אחרת", en: "The same invoice, again, from another address", at: 0.6, bad: true },
  { he: "שולמה שוב. אף אחד לא שם לב.", en: "Paid again. Nobody noticed.", at: 0.78, bad: true },
];

const ILS = (n: number) => "₪" + n.toLocaleString("en-US");

export function Welcome({ locale, signedIn, orgName, toggleLang }: { locale: Locale; signedIn: boolean; orgName: string; toggleLang: () => Promise<void> }) {
  const L = (he: string, en: string) => (locale === "en" ? en : he);
  const root = useRef<HTMLDivElement>(null);
  const ledger = useRef<HTMLElement>(null);
  const api = useRef<Api | null>(null);
  const [ready, setReady] = useState(false);
  const [p, setP] = useState(0);

  // Mount the engine once its script is present; tear it down on unmount (client navigation).
  useEffect(() => {
    if (!ready || !root.current || !window.ScrollCraft) return;
    api.current = window.ScrollCraft.mount(root.current);
    return () => { api.current?.destroy(); api.current = null; };
  }, [ready]);

  // The twin ledger reads the act progress the engine publishes as --sc-p.
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const loop = () => {
      const el = ledger.current;
      if (el) {
        const v = parseFloat(getComputedStyle(el).getPropertyValue("--sc-p")) || 0;
        const q = Math.round(v * 200) / 200;
        if (q !== last) { last = q; setP(q); }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const cta = signedIn ? "/" : "/login";
  const ctaLabel = L("כניסה למערכת", "Sign in");
  const Arrow = locale === "he" ? ArrowLeft : ArrowRight;

  // Ledger state, all derived from p.
  const firstRun = Math.min(1, Math.max(0, (p - 0.04) / 0.36)); // first submission checks run 0.04 → 0.40
  const secondRun = Math.min(1, Math.max(0, (p - 0.6) / 0.16)); // second submission 0.60 → 0.76
  const second = p >= 0.58;
  const checksDone = second ? Math.floor(secondRun * CHECKS.length) : Math.floor(firstRun * CHECKS.length);
  const blockedAt = CHECKS.findIndex((c) => c.dup);
  const blocked = second && checksDone > blockedAt;
  const manualPaid = p >= 0.78 ? SAMPLE.amount * 2 : p >= 0.42 ? SAMPLE.amount : 0;
  const systemPaid = p >= 0.42 ? SAMPLE.amount : 0;

  return (
    <div ref={root} className="wl" data-locale={locale}>
      <Script src="/scrollcraft/scrollcraft.js" strategy="afterInteractive" onReady={() => setReady(true)} />
      <span data-sc-progress />
      <div className="sc-grain" aria-hidden="true" />

      {/* The divider is the chrome: both labels, the wordmark, and language. */}
      <nav className="wl-rail" aria-label={L("ניווט", "Navigation")}>
        <span className="wl-rail__side wl-rail__side--a">{L("היום", "Today")}</span>
        <a className="wl-mark" href={cta} aria-label="Payrail">
          <span className="wl-mark__glyph" aria-hidden="true" />
          Payrail
        </a>
        <span className="wl-rail__side wl-rail__side--b">{L("עם Payrail", "With Payrail")}</span>
        <form action={toggleLang} className="wl-lang">
          <button type="submit" aria-label={L("Switch to English", "החלפה לעברית")}>
            <Languages size={15} aria-hidden="true" />
            {locale === "he" ? "EN" : "עב"}
          </button>
        </form>
      </nav>

      <main>
        {/* 1 · Recognition: the split at 50/50, both headlines readable at once. */}
        <section className="wl-act wl-hero" data-sc-act="pin" data-sc-span="1.4">
          <div data-sc-stage className="wl-split">
            <div className="wl-col wl-col--a">
              <div className="wl-copy" data-sc-cue="0 0.82 0">
                <p className="wl-head wl-head--muted">{L("חשבוניות במייל. אישורים בוואטסאפ. פרטי בנק בהודעה.", "Invoices in email. Approvals on WhatsApp. Bank details in a text.")}</p>
                <p className="wl-body">{L("כל אחד מחזיק גרסה אחרת של האמת, והכספים מגלים טעויות אחרי שהכסף יצא.", "Everyone holds a different version of the truth, and finance finds mistakes after the money has left.")}</p>
              </div>
            </div>
            <div className="wl-divider" aria-hidden="true" />
            <div className="wl-col wl-col--b">
              <div className="wl-copy" data-sc-cue="0 0.82 0">
                <h1 className="wl-head">{L("ספקים, חוזים ותשלומים. מקור אמת אחד.", "Suppliers, contracts and payments. One source of truth.")}</h1>
                <p className="wl-body">{L(`קליטת ספק, חתימה דיגיטלית, אישורים ותשלום, לכל הצוות של ${orgName}.`, `Onboarding, e-signature, approvals and payment, for the whole ${orgName} team.`)}</p>
                <div className="wl-actions">
                  <a className="wl-btn" href={cta}>{ctaLabel}<Arrow size={16} aria-hidden="true" /></a>
                  <a className="wl-link" href="/portal/login">{L("כניסת ספקים", "Supplier sign-in")}</a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2 · Orientation: who reads what, on both sides. */}
        <section className="wl-flow">
          <div className="wl-split wl-split--flow">
            <div className="wl-col wl-col--a">
              <h2 className="wl-h2 wl-h2--muted" data-sc-in>{L("שישה אנשים, שש גרסאות", "Six people, six versions")}</h2>
              <dl className="wl-roles" data-sc-in data-sc-stagger="60">
                <div><dt>{L("מנהל המחלקה", "Department manager")}</dt><dd>{L("מאשר מתוך תיבת מייל, בלי לראות היסטוריה.", "Approves from an inbox, without history.")}</dd></div>
                <div><dt>{L("הכספים", "Finance")}</dt><dd>{L("מחפשים קבלה שאף אחד לא ביקש.", "Chases a receipt nobody requested.")}</dd></div>
                <div><dt>{L("מנהל הספקים", "Vendor manager")}</dt><dd>{L("שולח טופס, מחכה, שולח שוב.", "Sends a form, waits, sends it again.")}</dd></div>
                <div><dt>{L("הספק", "The supplier")}</dt><dd>{L("שואל מתי ישולם, ואין למי לענות.", "Asks when they'll be paid. Nobody knows.")}</dd></div>
              </dl>
            </div>
            <div className="wl-divider" aria-hidden="true" />
            <div className="wl-col wl-col--b">
              <h2 className="wl-h2" data-sc-in>{L("תפקיד אחד, מסך אחד", "One role, one screen")}</h2>
              <dl className="wl-roles" data-sc-in data-sc-stagger="60">
                <div><dt>{L("מנהל המחלקה", "Department manager")}</dt><dd>{L("תור אישורים עם בדיקות, ממוצעים והיסטוריה. אישור בלחיצה, גם מהמייל.", "An approval queue with checks, averages and history. One click, even from email.")}</dd></div>
                <div><dt>{L("הכספים", "Finance")}</dt><dd>{L("מרכז תשלומים, אצוות לקובץ מס״ב, וקבלות שנדרשות אוטומטית.", "A payment desk, MASAV batch files, and receipts requested automatically.")}</dd></div>
                <div><dt>{L("מנהל הספקים", "Vendor manager")}</dt><dd>{L("הזמנה בקישור, טופס קליטה בשבעה שלבים, וחוזה שנחתם בתוכו.", "An invite link, a seven-step onboarding form, and a contract signed inside it.")}</dd></div>
                <div><dt>{L("הספק", "The supplier")}</dt><dd>{L("פורטל מהנייד, עם אותו ציר זמן שהחברה רואה.", "A phone portal showing the same timeline the company sees.")}</dd></div>
              </dl>
            </div>
          </div>
        </section>

        {/* 3 · The peak: the twin ledger. */}
        <section ref={ledger} className="wl-act wl-ledger" data-sc-act="pin" data-sc-span="3.4" style={{ ["--tip" as string]: blocked ? 1 : p }}>
          <div data-sc-stage className="wl-split wl-split--tip">
            <div className="wl-col wl-col--a">
              <div className="wl-ledger__inner">
                <p className="wl-sample">{L("תרחיש לדוגמה", "Sample scenario")} · {SAMPLE.supplier} · {L("חשבונית", "Invoice")} {SAMPLE.invoice}</p>
                <ol className="wl-steps">
                  {MANUAL.map((s, i) => (
                    <li key={i} className={p >= s.at ? (s.bad ? "is-on is-bad" : "is-on") : ""}>
                      <span className="wl-steps__dot" aria-hidden="true" />{L(s.he, s.en)}
                    </li>
                  ))}
                </ol>
                <p className={"wl-tally" + (manualPaid > SAMPLE.amount ? " is-bad" : "")}>
                  <span>{L("יצא מהחשבון", "Left the account")}</span>
                  <strong className="sc-nums">{ILS(manualPaid)}</strong>
                </p>
              </div>
            </div>
            <div className="wl-divider" aria-hidden="true" />
            <div className="wl-col wl-col--b">
              <div className="wl-ledger__inner">
                <p className="wl-sample">
                  {second ? L("הגשה שנייה, אותה חשבונית", "Second submission, same invoice") : L("הגשה ראשונה מהפורטל", "First submission from the portal")}
                </p>
                <ul className="wl-checks" aria-live="polite">
                  {CHECKS.map((c, i) => {
                    const done = i < checksDone;
                    const running = i === checksDone && (second ? secondRun : firstRun) > 0 && (second ? secondRun : firstRun) < 1;
                    const fail = second && c.dup && done;
                    const skipped = blocked && i > blockedAt + 1;
                    const cls = fail ? "is-fail" : skipped ? "is-skip" : done ? "is-pass" : running ? "is-run" : "";
                    return (
                      <li key={i} className={cls}>
                        <span className="wl-checks__icon" aria-hidden="true">
                          {fail ? <X size={13} /> : done && !skipped ? <Check size={13} /> : running ? <Loader2 size={13} className="wl-spin" /> : null}
                        </span>
                        {L(c.he, c.en)}
                        {fail && <em>{L("נחסם", "Blocked")}</em>}
                      </li>
                    );
                  })}
                </ul>
                <p className="wl-verdict" data-state={blocked ? "blocked" : firstRun >= 1 && !second ? "pass" : "idle"}>
                  {blocked
                    ? L(`חשבונית ${SAMPLE.invoice} כבר הוגשה. הדרישה נחסמה לפני שהגיעה למאשר.`, `Invoice ${SAMPLE.invoice} was already submitted. Blocked before it reached an approver.`)
                    : firstRun >= 1 && !second
                      ? L("כל הבדיקות עברו. ממתין לאישור מנהל המחלקה.", "All checks passed. Waiting for the department manager.")
                      : L("בודק…", "Checking…")}
                </p>
                <p className="wl-tally">
                  <span>{L("יצא מהחשבון", "Left the account")}</span>
                  <strong className="sc-nums">{ILS(systemPaid)}</strong>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4 · Alarm, then trust: the bank change. */}
        <section className="wl-flow wl-bank" data-sc-act="flow">
          <div className="wl-split wl-split--flow">
            <div className="wl-col wl-col--a">
              <div data-sc-reveal="up" data-sc-reveal-at="0.12 0.42" className="wl-reveal">
                <h2 className="wl-h2 wl-h2--muted">{L("״עברנו בנק, תעבירו לחשבון החדש.״", "“We changed banks, please pay the new account.”")}</h2>
                <blockquote className="wl-quote">
                  <Smartphone size={16} aria-hidden="true" />
                  <p>{L("הודעה אחת בוואטסאפ, מספר שנראה מוכר. התשלום הבא יוצא לחשבון החדש, ואף אחד לא התקשר לבדוק.", "One WhatsApp message from a familiar-looking number. The next payment goes to the new account, and nobody calls to check.")}</p>
                </blockquote>
              </div>
            </div>
            <div className="wl-divider" aria-hidden="true" />
            <div className="wl-col wl-col--b">
              <div data-sc-reveal="up" data-sc-reveal-at="0.2 0.5" className="wl-reveal">
                <h2 className="wl-h2">{L("שינוי חשבון נכנס כבקשה, לא כעובדה.", "A bank change arrives as a request, not a fact.")}</h2>
                <ol className="wl-flowlist">
                  <li><Landmark size={16} aria-hidden="true" /><span>{L("הספק מזין חשבון חדש בפורטל, אחרי קוד אימות, עם מסמך בעלות.", "The supplier enters the new account in the portal, after a one-time code, with proof of ownership.")}</span></li>
                  <li><ShieldCheck size={16} aria-hidden="true" /><span>{L("התשלומים לספק נעצרים עד לאימות.", "Payments to that supplier pause until it is verified.")}</span></li>
                  <li><Check size={16} aria-hidden="true" /><span>{L("אדם אחר מאמת בטלפון למספר מתועד. מי שהזין לא יכול לאמת, והשרת אוכף את זה.", "A different person verifies by phone to a documented number. Whoever entered it cannot verify it, and the server enforces that.")}</span></li>
                </ol>
              </div>
            </div>
          </div>
        </section>

        {/* 5 · Lightness: the supplier's side. */}
        <section className="wl-flow">
          <div className="wl-split wl-split--flow">
            <div className="wl-col wl-col--a">
              <h2 className="wl-h2 wl-h2--muted" data-sc-in>{L("״מתי אקבל את הכסף?״", "“When will I get paid?”")}</h2>
              <p className="wl-body" data-sc-in>{L("שאלה שחוזרת כל שבוע, ונענית אחרי שלושה טלפונים.", "A question that returns every week, answered after three phone calls.")}</p>
            </div>
            <div className="wl-divider" aria-hidden="true" />
            <div className="wl-col wl-col--b">
              <h2 className="wl-h2" data-sc-in>{L("הספק רואה את אותו ציר זמן.", "The supplier sees the same timeline.")}</h2>
              <ul className="wl-points" data-sc-in data-sc-stagger="60">
                <li>{L("מעלה חשבונית מהנייד, והפרטים נקראים מהקובץ.", "Uploads an invoice from a phone, and the details are read from the file.")}</li>
                <li>{L("רואה כל שלב אישור, ומי מטפל עכשיו.", "Sees every approval step, and who has it now.")}</li>
                <li>{L("מקבל הודעה כשהכסף יוצא, ומעלה קבלה באותו מקום.", "Gets notified when money leaves, and uploads the receipt in the same place.")}</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 6 · Resolution: the divider travels to the edge and one column remains. */}
        <section className="wl-act wl-close" data-sc-act="pin" data-sc-span="1.6">
          <div data-sc-stage className="wl-split wl-split--collapse">
            <div className="wl-col wl-col--a">
              <div className="wl-copy" data-sc-cue="0 0.4 0">
                <p className="wl-head wl-head--muted">{L("מייל. גיליון. וואטסאפ.", "Email. Spreadsheet. WhatsApp.")}</p>
              </div>
            </div>
            <div className="wl-divider" aria-hidden="true" />
            <div className="wl-col wl-col--b">
              <div className="wl-copy wl-copy--close" data-sc-cue="0 1 0 0">
                <h2 className="wl-head">{L("מקום אחד.", "One place.")}</h2>
                <p className="wl-body">{L("לצוות ב־Payrail, ולספקים בפורטל.", "For the team in Payrail, and for suppliers in the portal.")}</p>
                <div className="wl-actions">
                  <a className="wl-btn" href={cta}>{ctaLabel}<Arrow size={16} aria-hidden="true" /></a>
                  <a className="wl-link" href="/portal/login">{L("כניסת ספקים", "Supplier sign-in")}</a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
