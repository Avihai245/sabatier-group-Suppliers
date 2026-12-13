import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getPortalSupplier, safePortalNext } from "@/lib/portal";
import { logoUrl } from "@/lib/branding";
import { initials } from "@/lib/format";
import { getI18n } from "@/i18n";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { LoginFlow } from "./LoginFlow";
import { BLOCKED_STATUSES } from "../_lib/ctx";

export const metadata = { title: "Payrail · פורטל ספקים · Supplier portal" };

export default async function PortalLogin({ searchParams }: { searchParams: Promise<{ closed?: string; next?: string }> }) {
  const sp = await searchParams;
  const next = safePortalNext(sp.next);
  const sup = await getPortalSupplier();
  if (sup && sup.portalEnabled && !BLOCKED_STATUSES.includes(sup.status)) redirect(next);
  const { L, locale } = await getI18n();
  // The portal serves one organization per installation; with several, the page stays neutral (no name revealed).
  const orgs = await db.organization.findMany({ take: 2, select: { id: true, name: true, nameEn: true, logoPath: true, brandColor: true } });
  const org = sup?.organization ?? (orgs.length === 1 ? orgs[0] : null);
  const orgName = org ? (locale === "en" ? org.nameEn || org.name : org.name) : null;
  const logo = org ? logoUrl(org) : null;
  return (
    <div className="flex min-h-screen flex-col px-5 py-5 sm:px-10">
      <div className="flex items-center justify-between gap-3">
        <div className="kicker min-w-0 truncate">Payrail · {orgName ? L(`עבור ${orgName}`, `for ${orgName}`) : L("פורטל ספקים", "Supplier portal")}</div>
        <LangSwitch />
      </div>
      <div className="m-auto w-full max-w-[380px] py-10">
        <div className="mb-8">
          {logo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logo} alt={orgName ?? ""} className="mb-4 h-12 w-12 rounded-xl object-cover shadow-[var(--edge)]" />
            : <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl font-[family-name:var(--font-display)] text-lg font-semibold text-white shadow-[var(--edge)]" style={{ background: org?.brandColor ? `linear-gradient(145deg, ${org.brandColor}, var(--accent-solid))` : "var(--accent-solid)" }} aria-hidden="true">{orgName ? initials(org?.nameEn || orgName) : "P"}</div>}
          <h1 className="text-[26px] leading-tight">{L("כניסה לפורטל הספקים", "Supplier portal sign-in")}</h1>
          {orgName && <div className="mt-1 text-[14px] font-medium text-ink-2">{orgName}</div>}
          <p className="mt-1.5 text-[14px] text-ink-2">{L("הגשת דרישות תשלום, מעקב אחר אישורים ותשלומים, מסמכים וחוזים — במקום אחד.", "Submit payment requests, track approvals and payments, documents and contracts — in one place.")}</p>
        </div>
        {(sp.closed || sup) && <div className="notice notice-warn mb-4">{L("הגישה לפורטל סגורה כרגע. לפרטים פנו לאיש הקשר שלכם בחברה.", "Portal access is currently closed. Please contact your company representative.")}</div>}
        <LoginFlow next={next} />
        <p className="mt-8 border-t border-line pt-5 text-[12.5px] text-ink-3">{L("כל פעולה רגישה (כמו שינוי פרטי בנק) דורשת קוד אימות נוסף.", "Every sensitive action (such as changing bank details) asks for a fresh code.")}</p>
      </div>
    </div>
  );
}
