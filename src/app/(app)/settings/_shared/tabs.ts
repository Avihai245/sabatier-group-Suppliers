import "server-only";
import type { Ctx } from "@/lib/auth";
import type { LFn } from "@/i18n";
import { mayViewSettings, mayViewForms } from "./guard";

export type SettingsSection = { key: string; href: string; he: string; en: string; descHe: string; descEn: string; show: (ctx: Ctx) => boolean };

export const SECTIONS: SettingsSection[] = [
  { key: "organization", href: "/settings/organization", he: "ארגון", en: "Organization", descHe: "פרטי חברה, מע״מ ושער דולר, תנאי תשלום, SLA, סגירת חודש, חשבונות מקור, בקרת תקציב ו־MFA", descEn: "Company details, VAT & USD rate, terms, SLA, period close, source accounts, budget control and MFA", show: mayViewSettings },
  { key: "branding", href: "/settings/branding", he: "מיתוג", en: "Branding", descHe: "לוגו, צבע מותג והודעת פתיחה לספקים", descEn: "Logo, brand colour and supplier welcome text", show: mayViewSettings },
  { key: "users", href: "/settings/users", he: "משתמשים", en: "Users", descHe: "הזמנה, תפקידים, תקרות אישור, ממלאי מקום וחריגות אישיות", descEn: "Invites, roles, approval limits, delegates and personal overrides", show: mayViewSettings },
  { key: "roles", href: "/settings/roles", he: "הרשאות ותפקידים", en: "Roles & permissions", descHe: "גישה לפי מסך, מידע רגיש והרשאות פעולה לכל תפקיד", descEn: "Screen access, sensitive data and action permissions per role", show: mayViewSettings },
  { key: "workflow", href: "/settings/workflow", he: "שרשרת אישורים", en: "Approval workflow", descHe: "בניית שרשרת האישורים ובדיקת דרישה היפותטית", descEn: "Build the approval chain and test a hypothetical request", show: mayViewSettings },
  { key: "rules", href: "/settings/workflow?tab=rules", he: "חוקי אוטומציה", en: "Automation rules", descHe: "IF / THEN עם סימולציה על 90 הימים האחרונים לפני הפעלה", descEn: "IF / THEN with a 90-day simulation before activation", show: mayViewSettings },
  { key: "forms", href: "/settings/forms", he: "טפסים ותבניות", en: "Forms & templates", descHe: "טפסי קליטת ספקים, שדות, תנאים ומסמכי חובה", descEn: "Supplier onboarding forms, fields, conditions and required documents", show: mayViewForms },
  { key: "integrations", href: "/settings/integrations", he: "אינטגרציות", en: "Integrations", descHe: "ERP, מפתחות API, Webhooks ולוג סנכרון", descEn: "ERP, API keys, webhooks and sync log", show: mayViewSettings },
  { key: "outbox", href: "/settings/outbox", he: "תיבת דואר יוצא", en: "Email outbox", descHe: "כל המיילים שהמערכת שלחה — כולל קודי אימות במצב הדגמה", descEn: "Every email the system sent — including OTP codes in demo mode", show: (c) => c.realRole === "admin" && c.role === "admin" },
  { key: "jobs", href: "/settings/jobs", he: "משימות מתוזמנות", en: "Jobs", descHe: "תזכורות SLA, תוקף מסמכים, קבלות, הזמנות, איחורים ו־digest", descEn: "SLA reminders, document expiry, receipts, invitations, overdue and digests", show: mayViewSettings },
  { key: "profile", href: "/settings/profile", he: "הפרופיל שלי", en: "My profile", descHe: "שם, שפה, סיסמה, אימות דו־שלבי והתחברויות פעילות", descEn: "Name, language, password, two-factor and active sessions", show: () => true },
];

export function navTabs(ctx: Ctx, L: LFn) {
  const tabs = SECTIONS.filter((s) => s.key !== "rules" && s.show(ctx)).map((s) => ({ href: s.href, label: L(s.he, s.en) }));
  return mayViewSettings(ctx) ? [{ href: "/settings", label: L("סקירה", "Overview") }, ...tabs] : tabs;
}
