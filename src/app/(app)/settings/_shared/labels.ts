// Labels for screens, actions and sensitive data (Settings → Roles / Users). Shared by server and client.
import type { Action, Screen, Sensitive } from "@/lib/perms";

export const SCREEN_LABELS: Record<Screen, [string, string]> = {
  dashboard: ["לוח בקרה", "Dashboard"],
  suppliers: ["ספקים", "Suppliers"],
  payments: ["דרישות תשלום", "Payment requests"],
  approvals: ["האישורים שלי", "My approvals"],
  finance: ["ביצוע תשלומים", "Payment execution"],
  exceptions: ["חריגות", "Exceptions"],
  contracts: ["חוזים וחתימות", "Contracts"],
  documents: ["מסמכי ספקים ותוקף", "Supplier documents"],
  receipts: ["קבלות אחרי תשלום", "Receipts"],
  clients: ["לקוחות ושיתופי פעולה", "Clients & partners"],
  media: ["מדיה ופרסום", "Media & ads"],
  analytics: ["אנליטיקה ויומן", "Analytics & calendar"],
  reports: ["דוחות", "Reports"],
  forecast: ["תחזית", "Forecast"],
  settings: ["הגדרות מערכת", "Settings"],
  audit: ["יומן הביקורת", "Audit log"],
};

export const ACTION_LABELS: Record<Action, [string, string, string, string]> = {
  approve: ["אישור דרישות", "Approve requests", "אישור עבודה / אישור כספי בשרשרת", "Work / financial approval in the chain"],
  pay: ["ביצוע וסימון תשלום", "Execute & mark paid", "אינו יכול לסמן דרישה שאישר", "Cannot mark a request they approved"],
  editBank: ["עריכת פרטי בנק", "Edit bank details", "הזנת חשבון ספק", "Enter supplier accounts"],
  verifyBank: ["אימות שינוי בנק", "Verify bank change", "אינו מי שהזין את החשבון", "Never the person who entered it"],
  invite: ["הזמנת ספקים", "Invite suppliers", "שליחת טופס קליטה", "Send onboarding forms"],
  export: ["ייצוא נתונים", "Export data", "CSV / Excel / דוחות", "CSV / Excel / reports"],
  editBudget: ["עריכת תקציבים", "Edit budgets", "תקציבי ספקים ומדיה", "Supplier & media budgets"],
  manageUsers: ["ניהול משתמשים והרשאות", "Manage users & roles", "כולל הרשאות התפקידים", "Includes role permissions"],
  useAi: ["עוזר AI", "AI assistant", "כפוף להרשאות המסך", "Bound by screen access"],
  sign: ["חתימה על חוזים", "Sign contracts", "חתימה בשם החברה", "Sign on behalf of the company"],
  manageRules: ["חוקי אוטומציה ושרשרת האישורים", "Automation & approval chain", "שרשרת האישורים והחוקים", "Approval chain & rules"],
  batch: ["יצירת אצוות תשלום", "Create payment batches", "אצוות תשלום וקובץ בנק", "Payment batches & bank file"],
};

export const SENSITIVE_LABELS: Record<Sensitive, [string, string]> = {
  bank: ["פרטי חשבון בנק של ספק", "Supplier bank details"],
  profit: ["רווחיות לקוח והכנסות", "Client profitability & revenue"],
  tax: ["מסמכי מס וניכוי במקור", "Tax & withholding documents"],
  audit: ["יומן הביקורת המלא", "Full audit log"],
};
