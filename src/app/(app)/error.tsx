"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";

// Inside the app: an unexpected failure while loading a screen. The menu stays; the user can retry in place.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { L } = useI18n();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="card mx-auto mt-10 max-w-lg card-pad text-center" role="alert">
      <div className="kicker mb-2">{L("תקלה", "Error")}</div>
      <h1 className="text-[20px]">{L("משהו השתבש. נסו שוב", "Something went wrong. Please try again")}</h1>
      <p className="mt-2 text-ink-2">{L("הנתונים שלך לא נפגעו. אם זה חוזר, פנו למנהל המערכת", "Your data is safe. If this keeps happening, contact your system administrator")}{error.digest ? <> · <span className="ltr text-ink-3">{error.digest}</span></> : null}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn btn-primary" onClick={() => reset()}>{L("ניסיון חוזר", "Try again")}</button>
        <Link href="/" className="btn">{L("ללוח הבקרה", "To the dashboard")}</Link>
      </div>
    </div>
  );
}
