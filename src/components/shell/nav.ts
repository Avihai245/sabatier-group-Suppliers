import type { Screen } from "@/lib/perms";

export type NavKey =
  | "dashboard" | "approvals" | "exceptions" | "suppliers" | "contracts" | "documents" | "payments" | "finance" | "receipts"
  | "clients" | "media" | "insights" | "notifications" | "settings" | "audit";

/** A route an item (or a section tab bar) covers. `media`: the named-user media-budget area (not role based). */
export type NavSub = { href: string; screen: Screen; he: string; en: string; media?: boolean };

export type NavItem = {
  key: NavKey; href: string; he: string; en: string; screen: Screen; icon: string; count?: string; tone?: "bad" | "warn";
  /** Sections that merge several screens under one item (a tab bar on each of those pages). */
  subs?: NavSub[];
  /** Resolved routes this item stands for (active state, and data-routes on the link). Filled per user. */
  routes?: string[];
};
export type NavGroup = { key: string; he: string; en: string; items: NavItem[]; collapsible?: boolean; defaultCollapsed?: boolean };

// Section tab bars: one sidebar item each, a shared tab bar on every page of the section (src/components/SectionTabs.tsx).
export const SECTION_INSIGHTS: NavSub[] = [
  { href: "/reports", screen: "reports", he: "דוחות", en: "Reports" },
  { href: "/analytics", screen: "analytics", he: "אנליטיקה", en: "Analytics" },
  { href: "/forecast", screen: "forecast", he: "תחזית וסימולציה", en: "Forecast & simulation" },
  { href: "/calendar", screen: "analytics", he: "יומן פיננסי", en: "Financial calendar" },
];
export const SECTION_MEDIA: NavSub[] = [
  { href: "/ads", screen: "media", he: "חיבורי פרסום", en: "Ad connections" },
  { href: "/media-budgets", screen: "media", he: "תקציבי מדיה", en: "Media budgets", media: true },
];
export const SECTION_CLIENTS: NavSub[] = [
  { href: "/clients", screen: "clients", he: "לקוחות", en: "Clients" },
  { href: "/partners", screen: "clients", he: "שיתופי פעולה", en: "Partnerships" },
];

// Sidebar information architecture: daily work → suppliers → payments → clients & planning; system items at the bottom.
export const NAV: NavGroup[] = [
  {
    key: "daily", he: "עבודה יומית", en: "Daily work",
    items: [
      { key: "dashboard", href: "/", he: "לוח בקרה", en: "Dashboard", screen: "dashboard", icon: "LayoutDashboard" },
      { key: "approvals", href: "/approvals", he: "האישורים שלי", en: "My approvals", screen: "approvals", icon: "CheckCheck", count: "myApprovals", tone: "warn" },
      { key: "exceptions", href: "/exceptions", he: "חריגות", en: "Exceptions", screen: "exceptions", icon: "TriangleAlert", count: "exceptions", tone: "bad" },
    ],
  },
  {
    key: "suppliers", he: "ספקים · עם מי עובדים", en: "Suppliers",
    items: [
      { key: "suppliers", href: "/suppliers", he: "ספקים", en: "Suppliers", screen: "suppliers", icon: "Building2", count: "pendingSuppliers", tone: "warn" },
      { key: "contracts", href: "/contracts", he: "חוזים וחתימות", en: "Contracts & signatures", screen: "contracts", icon: "FileSignature", count: "contractsPending" },
      { key: "documents", href: "/documents", he: "מסמכי ספקים ותוקף", en: "Supplier documents & validity", screen: "documents", icon: "ShieldCheck", count: "docsExpiring", tone: "warn" },
    ],
  },
  {
    key: "payments", he: "תשלומים · מה יוצא ומתי", en: "Payments",
    items: [
      { key: "payments", href: "/payments", he: "דרישות תשלום", en: "Payment requests", screen: "payments", icon: "Receipt", count: "openRequests" },
      { key: "finance", href: "/finance", he: "ביצוע תשלומים", en: "Payment execution", screen: "finance", icon: "Landmark", count: "finance" },
      { key: "receipts", href: "/receipts", he: "קבלות אחרי תשלום", en: "Receipts after payment", screen: "receipts", icon: "FileCheck2", count: "receiptsMissing", tone: "warn" },
    ],
  },
  {
    key: "clients", he: "לקוחות ותכנון", en: "Clients & planning",
    items: [
      { key: "clients", href: "/clients", he: "לקוחות", en: "Clients", screen: "clients", icon: "Briefcase", subs: SECTION_CLIENTS },
      { key: "media", href: "/ads", he: "מדיה", en: "Media", screen: "media", icon: "Megaphone", count: "unassignedCampaigns", tone: "warn", subs: SECTION_MEDIA },
      { key: "insights", href: "/reports", he: "דוחות ותובנות", en: "Reports & insights", screen: "reports", icon: "BarChart3", subs: SECTION_INSIGHTS },
    ],
  },
];

export const NAV_BOTTOM: NavItem[] = [
  { key: "notifications", href: "/notifications", he: "התראות", en: "Notifications", screen: "dashboard", icon: "Bell", count: "unread" },
];

/** Administration: collapsed at the bottom of the sidebar. */
export const NAV_ADMIN: NavGroup = {
  key: "admin", he: "ניהול", en: "Administration", collapsible: true, defaultCollapsed: true,
  items: [
    { key: "settings", href: "/settings", he: "הגדרות מערכת", en: "Settings", screen: "settings", icon: "Settings" },
    { key: "audit", href: "/audit", he: "יומן הביקורת", en: "Audit log", screen: "audit", icon: "ScrollText" },
  ],
};

/**
 * What each role works with every day. Items outside this list that the user can only read move into a collapsed
 * "עוד" group (nothing is hidden and no permission changes). Roles not listed keep every item in place.
 */
export const ROLE_CORE: Partial<Record<string, NavKey[]>> = {
  clientmgr: ["dashboard", "clients", "media", "insights"],
  ceo: ["dashboard", "approvals", "payments", "clients", "insights"],
  cfo: ["dashboard", "approvals", "payments", "clients", "insights"],
  dept: ["dashboard", "approvals", "payments"],
  finteam: ["dashboard", "approvals", "payments", "finance", "receipts", "exceptions", "suppliers", "documents"],
  finmgr: ["dashboard", "approvals", "payments", "finance", "receipts", "exceptions", "suppliers", "documents"],
  vendor: ["dashboard", "suppliers", "contracts", "documents"],
  legal: ["dashboard", "contracts", "suppliers", "documents"],
};
