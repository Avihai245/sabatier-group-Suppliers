// Notification event kinds (same keys as NotifyKind in @/lib/notify) with labels and icons.
export const NOTIF_EVENTS: { key: string; he: string; en: string; icon: string; tone: "ok" | "warn" | "bad" | "info" }[] = [
  { key: "approval", he: "דרישה ממתינה לאישורי", en: "Request awaiting my approval", icon: "CheckCheck", tone: "warn" },
  { key: "exception", he: "חריגה או חשד לכפילות", en: "Exception or suspected duplicate", icon: "TriangleAlert", tone: "bad" },
  { key: "bank", he: "שינוי פרטי בנק", en: "Bank details change", icon: "Landmark", tone: "bad" },
  { key: "paid", he: "תשלום בוצע", en: "Payment made", icon: "CircleCheck", tone: "ok" },
  { key: "doc", he: "מסמך לקראת פקיעה", en: "Document expiring", icon: "FileWarning", tone: "warn" },
  { key: "client", he: "חריגת רווחיות או חיוב לקוח", en: "Client profitability or charge issue", icon: "Briefcase", tone: "bad" },
  { key: "contract", he: "חוזה וחתימות", en: "Contracts & signatures", icon: "FileSignature", tone: "info" },
  { key: "budget", he: "חריגת תקציב", en: "Budget overrun", icon: "Wallet", tone: "warn" },
  { key: "system", he: "הודעות מערכת", en: "System messages", icon: "Info", tone: "info" },
];
