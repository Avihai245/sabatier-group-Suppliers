import Link from "next/link";
import { getI18n } from "@/i18n";
import { headers } from "next/headers";
import { getCtx } from "@/lib/auth";

// Unknown address (outside every route): the app's look without its menu, since the visitor may not be signed in.
export default async function NotFound() {
  const { L } = await getI18n();
  const signedIn = !!(await getCtx());
  const portal = ((await headers()).get("x-pathname") ?? "").startsWith("/portal");
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="card w-full max-w-md card-pad text-center" role="alert">
        <div aria-hidden className="mx-auto mb-4 grid h-10 w-10 place-items-center rounded-[11px] font-[family-name:var(--font-display)] text-[16px] font-semibold text-white" style={{ background: "linear-gradient(145deg, var(--accent), var(--accent-solid))" }}>P</div>
        <div className="kicker mb-2">404</div>
        <h1 className="text-[20px]">{L("העמוד לא נמצא", "Page not found")}</h1>
        <p className="mt-2 text-ink-2">{L("ייתכן שהכתובת שגויה או שהעמוד הועבר.", "The address may be wrong, or the page has moved.")}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {portal ? <Link href="/portal" className="btn btn-primary">{L("לפורטל הספקים", "To the supplier portal")}</Link>
            : <Link href={signedIn ? "/" : "/login"} className="btn btn-primary">{signedIn ? L("ללוח הבקרה", "To the dashboard") : L("לכניסה", "Sign in")}</Link>}
        </div>
      </div>
    </main>
  );
}
