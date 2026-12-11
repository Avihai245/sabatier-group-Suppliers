// Human labels for audit actions. Unknown actions fall back to the raw key.
const MAP: Record<string, [string, string]> = {
  "auth.login": ["התחבר/ה למערכת", "signed in"],
  "request.submitted": ["הגיש/ה דרישת תשלום", "submitted a payment request"],
  "request.resubmitted": ["הגיש/ה מחדש דרישה", "resubmitted a request"],
  "request.approved": ["אישר/ה דרישה", "approved a request"],
  "request.rejected": ["דחה/תה דרישה", "rejected a request"],
  "request.changes": ["החזיר/ה דרישה לתיקון", "requested changes"],
  "request.paid": ["סימן/ה דרישה כשולמה", "marked a request paid"],
  "request.cancelled": ["ביטל/ה דרישה", "cancelled a request"],
  "request.hold": ["הקפיא/ה דרישה", "put a request on hold"],
  "supplier.created": ["יצר/ה ספק", "created a supplier"],
  "supplier.updated": ["עדכן/ה ספק", "updated a supplier"],
  "supplier.approved": ["אישר/ה ספק", "approved a supplier"],
  "supplier.status": ["שינה/תה סטטוס ספק", "changed supplier status"],
  "supplier.invited": ["הזמין/ה ספק", "invited a supplier"],
  "bank.requested": ["ביקש/ה שינוי חשבון בנק", "requested a bank change"],
  "bank.verified": ["אימת/ה חשבון בנק", "verified a bank account"],
  "bank.rejected": ["דחה/תה חשבון בנק", "rejected a bank account"],
  "contract.sent": ["שלח/ה חוזה לחתימה", "sent a contract for signature"],
  "contract.signed": ["חתם/ה על חוזה", "signed a contract"],
  "contract.declined": ["סירב/ה לחתום", "declined to sign"],
  "exception.closed": ["סגר/ה חריגה", "closed an exception"],
  "batch.created": ["יצר/ה מרוכז תשלומים", "created a payment batch"],
  "batch.exported": ["ייצא/ה קובץ בנק", "exported a bank file"],
  "batch.paid": ["סימן/ה מרוכז כשולם", "marked a batch paid"],
  "document.uploaded": ["העלה/תה מסמך", "uploaded a document"],
  "user.mfa_enabled": ["הפעיל/ה אימות דו־שלבי", "enabled MFA"],
  "session.view_as": ["צפה/תה בתור תפקיד", "viewed as role"],
  "org.setup": ["הקים/ה את הארגון", "set up the organization"],
  "org.updated": ["עדכן/ה הגדרות ארגון", "updated organization settings"],
  "roles.updated": ["עדכן/ה הרשאות", "updated permissions"],
  "rule.updated": ["עדכן/ה חוק אוטומציה", "updated an automation rule"],
};
export function auditLabel(action: string, l: "he" | "en") {
  const m = MAP[action];
  return m ? (l === "en" ? m[1] : m[0]) : action;
}
