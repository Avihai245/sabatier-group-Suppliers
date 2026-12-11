import type { Screen } from "@/lib/perms";

export type NavItem = { href: string; he: string; en: string; screen: Screen; icon: string; count?: string; tone?: "bad" | "warn" };
export type NavGroup = { he: string; en: string; items: NavItem[] };

// Sidebar information architecture (spec §4 + design): daily work → clients → planning → system.
export const NAV: NavGroup[] = [
  {
    he: "עבודה יומית", en: "Daily work",
    items: [
      { href: "/", he: "לוח בקרה", en: "Dashboard", screen: "dashboard", icon: "LayoutDashboard" },
      { href: "/approvals", he: "האישורים שלי", en: "My approvals", screen: "approvals", icon: "CheckCheck", count: "myApprovals", tone: "warn" },
      { href: "/exceptions", he: "חריגות", en: "Exceptions", screen: "exceptions", icon: "TriangleAlert", count: "exceptions", tone: "bad" },
    ],
  },
  {
    he: "ספקים · עם מי עובדים", en: "Suppliers",
    items: [
      { href: "/suppliers", he: "ספקים", en: "Suppliers", screen: "suppliers", icon: "Building2", count: "pendingSuppliers", tone: "warn" },
      { href: "/contracts", he: "חוזים וחתימות", en: "Contracts & signatures", screen: "contracts", icon: "FileSignature", count: "contractsPending" },
      { href: "/documents", he: "אישורים ותוקף", en: "Certificates", screen: "documents", icon: "ShieldCheck", count: "docsExpiring", tone: "warn" },
    ],
  },
  {
    he: "תשלומים · מה יוצא ומתי", en: "Payments",
    items: [
      { href: "/payments", he: "דרישות תשלום", en: "Payment requests", screen: "payments", icon: "Receipt", count: "openRequests" },
      { href: "/finance", he: "ביצוע תשלומים", en: "Payment execution", screen: "finance", icon: "Landmark", count: "finance" },
      { href: "/receipts", he: "קבלות אחרי תשלום", en: "Receipts after payment", screen: "receipts", icon: "FileCheck2", count: "receiptsMissing", tone: "warn" },
    ],
  },
  {
    he: "לקוחות · מה נכנס", en: "Clients",
    items: [
      { href: "/clients", he: "לקוחות", en: "Clients", screen: "clients", icon: "Briefcase" },
      { href: "/partners", he: "שיתופי פעולה", en: "Partnerships", screen: "clients", icon: "Handshake" },
      { href: "/ads", he: "חיבורי פרסום", en: "Ad connections", screen: "media", icon: "Megaphone", count: "unassignedCampaigns", tone: "warn" },
      { href: "/media-budgets", he: "תקציבי מדיה", en: "Media budgets", screen: "media", icon: "Wallet" },
    ],
  },
  {
    he: "תכנון ותובנות", en: "Planning & insight",
    items: [
      { href: "/forecast", he: "תחזית וסימולציה", en: "Forecast & simulation", screen: "forecast", icon: "LineChart" },
      { href: "/analytics", he: "אנליטיקה", en: "Analytics", screen: "analytics", icon: "BarChart3" },
      { href: "/calendar", he: "יומן פיננסי", en: "Financial calendar", screen: "analytics", icon: "CalendarDays" },
      { href: "/reports", he: "דוחות", en: "Reports", screen: "reports", icon: "FileSpreadsheet" },
    ],
  },
];

export const NAV_BOTTOM: NavItem[] = [
  { href: "/notifications", he: "התראות", en: "Notifications", screen: "dashboard", icon: "Bell", count: "unread" },
  { href: "/settings", he: "הגדרות מערכת", en: "Settings", screen: "settings", icon: "Settings" },
  { href: "/audit", he: "יומן ביקורת", en: "Audit log", screen: "audit", icon: "ScrollText" },
];
