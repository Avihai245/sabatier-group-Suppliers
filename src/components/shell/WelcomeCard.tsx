"use client";
// First-visit welcome on the dashboard: three steps, dismissed for good (per user, in this browser).
import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";

const FIRST: Record<string, [string, string]> = {
  dept: ["דרישות שממתינות לאישורך מופיעות ראשונות ב״ממתין לך״ — כל שורה פותחת את ההחלטה.", "Requests waiting for your approval come first in “Waiting for you”: each row opens the decision."],
  finteam: ["מה שמוכן לתשלום ומה שבאיחור מופיע בראש הלוח; הביצוע עצמו ב״ביצוע תשלומים״.", "What's ready to pay and what's overdue is at the top; payment itself is in “Payment execution”."],
  vendor: ["ספקים שמחכים לאישור הקליטה, מסמכים לבדיקה וחוזים לחתימה — ב״ממתין לך״.", "Suppliers awaiting onboarding approval, documents to review and contracts to sign are in “Waiting for you”."],
  legal: ["חוזים שממתינים לחתימתך מופיעים ראשונים ב״ממתין לך״, עם מספר הימים שהם מחכים.", "Contracts awaiting your signature come first in “Waiting for you”, with how many days they've waited."],
  clientmgr: ["קמפיינים לשיוך, לקוחות בהפסד וחיובים שנכשלו מופיעים בראש הלוח.", "Campaigns to assign, loss-making clients and failed charges are at the top of the dashboard."],
};

export function WelcomeCard({ userKey, role }: { userKey: string; role: string }) {
  const { L } = useI18n();
  const key = `pr-welcome-done:${userKey}`;
  const [show, setShow] = useState(false);
  useEffect(() => { try { setShow(!localStorage.getItem(key)); } catch { /* storage blocked: skip the card */ } }, [key]);
  if (!show) return null;
  const close = () => { try { localStorage.setItem(key, new Date().toISOString()); } catch { /* ignore */ } setShow(false); };
  const steps: ([string, string] | React.ReactNode)[] = [
    FIRST[role] ?? ["מה שמחכה להחלטה שלך מופיע ראשון ב״ממתין לך״ — כל שורה פותחת את הפעולה.", "Whatever needs your decision comes first in “Waiting for you”: each row opens the action."],
    ["התפריט מסודר לפי העבודה שלך; מסכים שאתם רק צופים בהם נמצאים תחת ״עוד״.", "The menu follows your work; screens you can only view sit under “More”."],
    // the shortcut only where there is a keyboard; on a touch screen the step names the guide alone
    <>
      <span className="pointer-coarse:hidden">{L("בכל רגע: ", "Any time: ")}<kbd dir="ltr" className="mx-0.5 inline-block rounded border border-line-2 bg-fill px-1.5 py-px font-sans text-[12px] leading-[1.5] text-ink-2">Ctrl K</kbd>{L(" לחיפוש, והסימן ״?״ למעלה למדריך קצר לתפקיד שלך.", " to search, and the “?” at the top for a short guide to your role.")}</span>
      <span className="hidden pointer-coarse:inline">{L("בכל רגע: הסימן ״?״ למעלה פותח מדריך קצר לתפקיד שלך.", "Any time: the “?” at the top opens a short guide to your role.")}</span>
    </>,
  ];
  return (
    <section aria-labelledby="welcome-title" className="card card-pad fade-in relative border-[color-mix(in_srgb,var(--accent)_35%,transparent)]">
      <button type="button" onClick={close} aria-label={L("סגירה", "Close")} className="btn btn-ghost btn-sm btn-icon absolute end-3 top-3">✕</button>
      <h2 id="welcome-title" className="pe-10 text-[16px]">{L("ברוכים הבאים ל־Payrail", "Welcome to Payrail")}</h2>
      <ol className="mt-3 grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-[13.5px] leading-relaxed text-ink-2">
            <span aria-hidden className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent-100 text-[12px] font-semibold text-accent-ink">{i + 1}</span>
            <span>{Array.isArray(s) ? L(...(s as [string, string])) : s}</span>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={close}>{L("הבנתי, אפשר להתחיל", "Got it, let's start")}</button>
        <Link href="/help" className="btn btn-ghost btn-sm" onClick={close}>{L("למדריך המלא", "Full guide")}</Link>
      </div>
    </section>
  );
}
