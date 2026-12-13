import Link from "next/link";
import { requireUser, canView, type Ctx } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { ROLES, ROLE_LABELS, type Role, type Screen } from "@/lib/perms";
import { Card, PageHeader } from "@/components/ui";
import { hasMediaAccess } from "@/app/(app)/media-budgets/access";
import { HELP, TIPS, type HelpBullet } from "./content";

export const metadata = { title: "Payrail · עזרה · Help" };

const SCREEN_OF: Record<string, Screen> = {
  suppliers: "suppliers", contracts: "contracts", documents: "documents", payments: "payments", approvals: "approvals", finance: "finance",
  receipts: "receipts", exceptions: "exceptions", clients: "clients", ads: "media", reports: "reports", analytics: "analytics",
  forecast: "forecast", calendar: "analytics", settings: "settings", audit: "audit",
};
/** A bullet links to its screen only when this user may open it. */
function opens(ctx: Ctx, href: string) {
  const seg = href.split("/")[1] ?? "";
  if (!seg) return canView(ctx, "dashboard");
  if (seg === "notifications") return true;
  if (seg === "media-budgets") return hasMediaAccess(ctx);
  const s = SCREEN_OF[seg];
  return s ? canView(ctx, s) : false;
}

/** "[Ctrl K]" → a key cap, always left-to-right inside the Hebrew sentence. */
function withKeys(text: string) {
  return text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? <kbd key={i} dir="ltr" className="mx-0.5 inline-block rounded border border-line-2 bg-fill px-1.5 py-px font-sans text-[12px] leading-[1.5] text-ink-2">{part}</kbd> : part));
}

export default async function HelpPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  const role = ctx.role as Role;
  const roleName = (r: Role) => (locale === "en" ? ROLE_LABELS[r][1] : ROLE_LABELS[r][0]);
  const List = ({ items, linked }: { items: HelpBullet[]; linked: boolean }) => (
    <ul className="space-y-2.5">
      {items.map((b, i) => (
        <li key={i} className={`flex gap-2.5 text-[14px] leading-relaxed ${b.keyboard ? "pointer-coarse:hidden" : ""}`}>
          <span aria-hidden className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
          <span className="min-w-0">
            {withKeys(L(b.he, b.en))}
            {linked && b.href && opens(ctx, b.href) && <> <Link href={b.href} className="whitespace-nowrap text-accent hover:underline">{L("למסך ←", "Open →")}</Link></>}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader kicker={L("עזרה", "Help")} title={L("מה עושים כאן ביום רגיל", "What you do here on a normal day")}
        subtitle={L(`לפי התפקיד שלך: ${roleName(role)}`, `For your role: ${roleName(role)}`)} />

      <Card title={roleName(role)}>
        <List items={HELP[role] ?? HELP.viewer} linked />
      </Card>

      <Card title={L("טיפים לכולם", "Tips for everyone")}>
        <List items={TIPS} linked />
      </Card>

      <Card title={L("תפקידים אחרים", "Other roles")} subtitle={L("מה עושים עמיתים בתפקידים אחרים", "What colleagues in other roles do")} pad={false}>
        <div className="divide-y divide-[var(--line)]">
          {ROLES.filter((r) => r !== role).map((r) => (
            <details key={r} className="group px-5 py-3">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-[14px] font-medium">
                <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-90 rtl:group-open:-rotate-90">›</span>
                {roleName(r)}
              </summary>
              <div className="pt-3"><List items={HELP[r]} linked={false} /></div>
            </details>
          ))}
        </div>
      </Card>
    </div>
  );
}
