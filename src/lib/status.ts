// Central status vocabulary: label (he/en) + tone + shape (spec §12: status reads from shape, not only colour).
export type Tone = "ok" | "warn" | "bad" | "info" | "neutral";
export type Shape = "solid" | "hollow" | "cross" | "half";
type Meta = { he: string; en: string; tone: Tone; shape: Shape };
const m = (he: string, en: string, tone: Tone, shape: Shape = tone === "ok" ? "solid" : tone === "bad" ? "cross" : "hollow"): Meta => ({ he, en, tone, shape });

export const SUPPLIER_STATUS: Record<string, Meta> = {
  invited: m("הוזמן", "Invitation sent", "info"),
  onboarding: m("בקליטה", "Onboarding", "info"),
  missing: m("חסרים פרטים", "Missing information", "warn"),
  review: m("ממתין לאישור", "Pending review", "warn"),
  signature: m("ממתין לחתימה", "Pending signature", "warn"),
  active: m("פעיל", "Active", "ok"),
  hold: m("מושהה", "On hold", "warn", "half"),
  blocked: m("חסום", "Blocked", "bad"),
  inactive: m("לא פעיל", "Inactive", "neutral"),
  archived: m("בארכיון", "Archived", "neutral"),
  expired: m("הזמנה פגה", "Invitation expired", "neutral"),
};

export const SUPPLIER_TRANSITIONS: Record<string, string[]> = {
  invited: ["onboarding", "expired"],
  onboarding: ["missing", "review"],
  missing: ["review"],
  review: ["signature", "missing", "archived", "active"],
  signature: ["active"],
  active: ["hold", "blocked", "inactive"],
  hold: ["active", "blocked"],
  blocked: ["active"],
  inactive: ["active", "archived"],
  expired: ["invited"],
  archived: [],
};

export const REQUEST_STATUS: Record<string, Meta> = {
  draft: m("טיוטה", "Draft", "neutral"),
  submitted: m("הוגשה", "Submitted", "info"),
  review: m("בבדיקה", "Under review", "info"),
  manager: m("אישור מנהל", "Manager approval", "warn"),
  finance: m("אישור כספים", "Finance approval", "warn"),
  approved: m("מאושר לתשלום", "Approved", "ok", "half"),
  scheduled: m("מתוזמן לתשלום", "Scheduled", "info", "half"),
  paid: m("שולם", "Paid", "ok"),
  failed: m("תשלום נכשל", "Payment failed", "bad"),
  changes: m("הוחזר לתיקון", "Changes requested", "warn"),
  rejected: m("נדחה", "Rejected", "bad"),
  cancelled: m("בוטל", "Cancelled", "neutral", "cross"),
  hold: m("מוקפא", "On hold", "warn", "half"),
  exception: m("בחריגה", "Exception", "bad"),
  credited: m("זוכה", "Credited", "neutral"),
};

export const REQUEST_TRANSITIONS: Record<string, string[]> = {
  draft: ["submitted", "cancelled"],
  submitted: ["review", "manager", "finance", "changes", "exception"],
  review: ["manager", "rejected"],
  manager: ["finance", "approved", "changes", "rejected", "exception"],
  finance: ["approved", "changes", "rejected", "exception", "finance"],
  changes: ["submitted", "cancelled"],
  approved: ["scheduled", "hold", "paid", "credited"],
  scheduled: ["paid", "failed", "hold", "approved"],
  failed: ["scheduled", "exception", "approved"],
  hold: ["approved", "scheduled", "cancelled"],
  exception: ["manager", "finance", "approved", "changes", "cancelled", "rejected"],
  paid: ["credited"],
  rejected: [],
  cancelled: [],
  credited: [],
};

export const OPEN_REQUEST = ["submitted", "review", "manager", "finance", "approved", "scheduled", "changes", "hold", "exception", "failed"];

export const CONTRACT_STATUS: Record<string, Meta> = {
  draft: m("טיוטה", "Draft", "neutral"),
  pending_supplier: m("ממתין לחתימת הספק", "Awaiting supplier signature", "warn"),
  pending_company: m("ממתין לחתימת החברה", "Awaiting company signature", "warn"),
  active: m("בתוקף", "Active", "ok"),
  renew: m("לחידוש בתוך 30 יום", "Renewal due", "info"),
  expired: m("פג תוקף", "Expired", "bad"),
  declined: m("נדחה לחתימה", "Declined", "bad"),
};

export const DOC_STATUS: Record<string, Meta> = {
  valid: m("בתוקף", "Valid", "ok"),
  expiring: m("לקראת פקיעה", "Expiring soon", "warn"),
  expired: m("פג תוקף", "Expired", "bad"),
  pending: m("ממתין לבדיקה", "Pending review", "info"),
  rejected: m("נדחה", "Rejected", "bad"),
  missing: m("חסר", "Missing", "bad"),
};

export const BANK_STATUS: Record<string, Meta> = {
  pending: m("ממתין לאימות", "Pending verification", "warn"),
  active: m("מאומת · פעיל", "Verified · active", "ok"),
  history: m("היסטורי", "Historical", "neutral"),
  rejected: m("נדחה", "Rejected", "bad"),
};

export const EXCEPTION_TYPES: Record<string, [string, string]> = {
  duplicate_invoice: ["חשבונית כפולה", "Duplicate invoice"],
  duplicate_file: ["קובץ שהוגש בעבר", "Duplicate file"],
  missing_doc: ["מסמך חסר או פג", "Missing / expired document"],
  bank_change: ["שינוי פרטי בנק", "Bank details change"],
  amount_gap: ["פער סכום", "Amount discrepancy"],
  overdue: ["תשלום באיחור", "Overdue payment"],
  sla: ["חריגה מיעד האישור", "Approval deadline missed"],
  budget: ["חריגת תקציב", "Budget overrun"],
  client_loss: ["רווחיות לקוח", "Client profitability"],
  charge_failed: ["חיוב לקוח נכשל", "Client charge failed"],
  other: ["אחר", "Other"],
};

export const SEVERITY: Record<string, Meta> = {
  high: m("גבוהה", "High", "bad"),
  medium: m("בינונית", "Medium", "warn"),
  low: m("נמוכה", "Low", "neutral"),
};

export const DOC_TYPES: Record<string, [string, string]> = {
  books: ["אישור ניהול ספרים", "Bookkeeping certificate"],
  withholding: ["אישור ניכוי מס במקור", "Tax withholding certificate"],
  incorporation: ["תעודת התאגדות / עוסק", "Incorporation / dealer certificate"],
  bank_ownership: ["אישור בעלות חשבון בנק", "Bank account ownership"],
  insurance: ["אישור ביטוח", "Insurance certificate"],
  w8: ["W-8 / W-9", "W-8 / W-9"],
  invoice: ["חשבונית", "Invoice"],
  receipt: ["קבלה", "Receipt"],
  tax_invoice_receipt: ["חשבונית מס / קבלה", "Tax invoice / receipt"],
  tax_invoice: ["חשבונית מס", "Tax invoice"],
  contract: ["הסכם חתום", "Signed contract"],
  proof: ["אישור העברה", "Transfer confirmation"],
  other: ["אחר", "Other"],
};

export const ENTITY_TYPES: Record<string, [string, string]> = {
  company: ["חברה בע״מ", "Company Ltd"],
  licensed: ["עוסק מורשה", "Licensed dealer"],
  exempt: ["עוסק פטור", "Exempt dealer"],
  foreign: ["ספק חו״ל", "Foreign supplier"],
};

export const CATEGORIES: [string, string, string][] = [
  ["marketing", "שיווק", "Marketing"], ["advertising", "פרסום", "Advertising"], ["infrastructure", "תשתיות", "Infrastructure"],
  ["technology", "טכנולוגיה", "Technology"], ["software", "תוכנה", "Software"], ["consulting", "ייעוץ", "Consulting"],
  ["legal", "משפטי", "Legal"], ["operations", "תפעול", "Operations"], ["food", "מזון", "Food"], ["realestate", "נדל״ן", "Real estate"],
  ["payroll", "שכר", "Payroll"],
];
export const DEPARTMENTS: [string, string, string][] = [
  ["marketing", "שיווק", "Marketing"], ["infrastructure", "תשתיות", "Infrastructure"], ["product", "מוצר", "Product"],
  ["legal", "משפטי", "Legal"], ["operations", "תפעול", "Operations"], ["hr", "משאבי אנוש", "HR"], ["finance", "כספים", "Finance"],
];
export const catLabel = (k: string | null | undefined, l: "he" | "en") => {
  const c = CATEGORIES.find((x) => x[0] === k); return c ? (l === "en" ? c[2] : c[1]) : k ?? "—";
};
export const deptLabel = (k: string | null | undefined, l: "he" | "en") => {
  const c = DEPARTMENTS.find((x) => x[0] === k); return c ? (l === "en" ? c[2] : c[1]) : k ?? "—";
};
export const label = (map: Record<string, Meta>, k: string, l: "he" | "en") => (map[k] ? (l === "en" ? map[k].en : map[k].he) : k);
export const pair = (map: Record<string, [string, string]>, k: string | null | undefined, l: "he" | "en") => (k && map[k] ? (l === "en" ? map[k][1] : map[k][0]) : k ?? "—");
