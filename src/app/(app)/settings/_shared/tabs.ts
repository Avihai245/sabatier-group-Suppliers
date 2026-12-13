import "server-only";
import type { Ctx } from "@/lib/auth";
import type { LFn } from "@/i18n";
import { mayViewSettings, mayViewForms } from "./guard";

export type SettingsSection = { key: string; group: GroupKey; href: string; he: string; en: string; descHe: string; descEn: string; show: (ctx: Ctx) => boolean };
export type GroupKey = "org" | "people" | "chain" | "integrations" | "advanced";

/** The settings side menu: five groups, in this order. */
export const GROUPS: { key: GroupKey; he: string; en: string }[] = [
  { key: "org", he: "ארגון", en: "Organization" },
  { key: "people", he: "משתמשים והרשאות", en: "Users & permissions" },
  { key: "chain", he: "שרשרת אישורים", en: "Approval chain" },
  { key: "integrations", he: "אינטגרציות", en: "Integrations" },
  { key: "advanced", he: "מתקדם", en: "Advanced" },
];

const adminOnly = (c: Ctx) => c.realRole === "admin" && c.role === "admin";

export const SECTIONS: SettingsSection[] = [
  { key: "organization", group: "org", href: "/settings/organization", he: "פרטי הארגון", en: "Organization details", descHe: "פרטי חברה, מע״מ ושער דולר, תנאי תשלום, זמן יעד לאישור, סגירת חודש, חשבונות מקור, בקרת תקציב ואימות דו־שלבי", descEn: "Company details, VAT & USD rate, terms, approval target time, period close, source accounts, budget control and two-factor", show: mayViewSettings },
  { key: "branding", group: "org", href: "/settings/branding", he: "מיתוג", en: "Branding", descHe: "לוגו, צבע מותג והודעת פתיחה לספקים", descEn: "Logo, brand colour and supplier welcome text", show: mayViewSettings },
  { key: "users", group: "people", href: "/settings/users", he: "משתמשים", en: "Users", descHe: "הזמנה, תפקידים, תקרות אישור, ממלאי מקום וחריגות אישיות", descEn: "Invites, roles, approval limits, delegates and personal overrides", show: mayViewSettings },
  { key: "roles", group: "people", href: "/settings/roles", he: "תפקידים והרשאות", en: "Roles & permissions", descHe: "לכל תפקיד: אילו מסכים רואים, איזה מידע רגיש נחשף ומה מותר לעשות", descEn: "Per role: which screens are visible, which sensitive data is exposed and what is allowed", show: mayViewSettings },
  { key: "workflow", group: "chain", href: "/settings/workflow", he: "שרשרת האישורים", en: "Approval chain", descHe: "מי מאשר כל דרישה, ובדיקת דרישה היפותטית", descEn: "Who approves each request, and a hypothetical-request test", show: mayViewSettings },
  { key: "rules", group: "chain", href: "/settings/workflow?tab=rules", he: "חוקי אוטומציה", en: "Automation rules", descHe: "אם / אז, עם בדיקה על 90 הימים האחרונים לפני הפעלה", descEn: "If / then, with a 90-day check before activation", show: mayViewSettings },
  { key: "integrations", group: "integrations", href: "/settings/integrations", he: "חיבורים למערכות", en: "Connected systems", descHe: "קליטת לקוחות מה־CRM, קארדקום, מפתחות גישה והודעות למערכות אחרות", descEn: "CRM client intake, Cardcom, API keys and outbound webhooks", show: mayViewSettings },
  { key: "forms", group: "advanced", href: "/settings/forms", he: "טפסים ותבניות", en: "Forms & templates", descHe: "טפסי קליטת ספקים, שדות, תנאים ומסמכי חובה", descEn: "Supplier onboarding forms, fields, conditions and required documents", show: mayViewForms },
  { key: "outbox", group: "advanced", href: "/settings/outbox", he: "דואר יוצא", en: "Email outbox", descHe: "כל המיילים שהמערכת שלחה — כולל קודי אימות במצב הדגמה", descEn: "Every email the system sent — including one-time codes in demo mode", show: adminOnly },
  { key: "jobs", group: "advanced", href: "/settings/jobs", he: "משימות מתוזמנות", en: "Scheduled jobs", descHe: "תזכורות לפי זמן יעד, תוקף מסמכים, קבלות, הזמנות, איחורים וסיכום יומי", descEn: "Target-time reminders, document expiry, receipts, invitations, overdue and daily digests", show: mayViewSettings },
];

export type NavItem = { href: string; label: string };
export type NavGroup = { label: string; items: NavItem[] };

/** Grouped side menu for the settings area. Empty when the user sees nothing here (e.g. only their own profile). */
export function navGroups(ctx: Ctx, L: LFn): { overview: NavItem | null; groups: NavGroup[] } {
  const groups = GROUPS.map((g) => ({
    label: L(g.he, g.en),
    items: SECTIONS.filter((s) => s.group === g.key && s.show(ctx)).map((s) => ({ href: s.href, label: L(s.he, s.en) })),
  })).filter((g) => g.items.length > 0);
  const overview = mayViewSettings(ctx) ? { href: "/settings", label: L("סקירה", "Overview") } : null;
  return { overview, groups };
}
