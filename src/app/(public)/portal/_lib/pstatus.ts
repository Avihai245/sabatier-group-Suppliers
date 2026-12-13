// Portal-only request status language: what a supplier needs to know, not the company's internal routing.
// Pure (no server imports) — used by portal pages and the supplier e-mails.

type Tone = "ok" | "warn" | "bad" | "info" | "neutral";
type Shape = "solid" | "half" | "hollow" | "cross";
export type PortalStatus = { he: string; en: string; tone: Tone; shape: Shape; lineHe?: string; lineEn?: string; canHelp?: boolean };

export type PStatusInput = {
  status: string;
  steps?: { decision: string; approverName?: string | null }[];
  dueDate?: Date | null;
  paidAt?: Date | null;
  scheduledFor?: Date | null; // execute date of a planned payment
  duplicateOf?: string | null; // invoice number of a similar request (open duplicate suspicion)
  source?: string | null; // portal | internal | recurring
};

/** Only a request the supplier submitted in the portal goes back to them for a fix. One entered by staff is returned
 *  to the staff member who entered it (the supplier cannot resubmit it). */
export const supplierCanFix = (r: { status: string; source?: string | null }) => r.status === "changes" && (r.source ?? "portal") === "portal";
export const RETURNED_INTERNAL = { he: "הדרישה הוחזרה לגורם בחברה שהזין אותה", en: "The request was returned to the person at the company who entered it" };

const dm = (d: Date | null | undefined) => (d ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}` : "");

export const IN_REVIEW = ["submitted", "review", "manager", "finance"];

/** Step position within the company's checks: "שלב 2 מתוך 3". */
export function stepOf(steps: PStatusInput["steps"]) {
  const live = (steps ?? []).filter((s) => !["cancelled", "skipped"].includes(s.decision));
  if (!live.length) return null;
  const done = live.filter((s) => s.decision === "approved").length;
  const cur = live.find((s) => s.decision === "pending");
  return { x: Math.min(live.length, done + 1), y: live.length, with: cur?.approverName ?? null };
}

export function portalStatus(i: PStatusInput): PortalStatus {
  const s = i.status;
  if (i.duplicateOf && (IN_REVIEW.includes(s) || s === "exception" || s === "hold"))
    return { he: "בבדיקה נוספת", en: "Extra check", tone: "warn", shape: "half", canHelp: true,
      lineHe: `נראית דומה לחשבונית ${i.duplicateOf} — אם היא נפרדת, כתבו לנו כאן`, lineEn: `It looks similar to invoice ${i.duplicateOf}. If it is a separate invoice, write to us here` };
  if (IN_REVIEW.includes(s)) {
    const st = stepOf(i.steps);
    return { he: st ? `בבדיקת החברה · שלב ${st.x} מתוך ${st.y}` : "בבדיקת החברה", en: st ? `With the company · step ${st.x} of ${st.y}` : "With the company", tone: "info", shape: "hollow" };
  }
  switch (s) {
    case "exception":
    case "hold":
      return { he: "בבדיקה נוספת", en: "Extra check", tone: "neutral", shape: "half", lineHe: "אין צורך בפעולה מצדך", lineEn: "Nothing is needed from you" };
    case "approved":
    case "scheduled": {
      const d = i.scheduledFor ?? i.dueDate;
      return d ? { he: `אושרה · צפוי להיות משולם עד ${dm(d)}`, en: `Approved · expected to be paid by ${dm(d)}`, tone: "ok", shape: "half" } : { he: "אושרה לתשלום", en: "Approved for payment", tone: "ok", shape: "half" };
    }
    case "paid":
      return { he: i.paidAt ? `שולם ${dm(i.paidAt)}` : "שולם", en: i.paidAt ? `Paid ${dm(i.paidAt)}` : "Paid", tone: "ok", shape: "solid" };
    case "failed":
      return { he: "ההעברה לא הצליחה — החברה מטפלת", en: "Transfer didn't go through — the company is on it", tone: "warn", shape: "half", lineHe: "אין צורך בפעולה מצדך", lineEn: "Nothing is needed from you" };
    case "changes":
      if (!supplierCanFix(i)) return { he: "בטיפול החברה", en: "With the company", tone: "neutral", shape: "hollow", lineHe: RETURNED_INTERNAL.he, lineEn: RETURNED_INTERNAL.en };
      return { he: "נדרש תיקון ממך", en: "Needs a fix from you", tone: "warn", shape: "hollow" };
    case "rejected":
      return { he: "נדחתה", en: "Rejected", tone: "bad", shape: "cross" };
    case "cancelled":
      return { he: "בוטלה", en: "Cancelled", tone: "neutral", shape: "cross" };
    case "credited":
      return { he: "זוכתה", en: "Credited", tone: "neutral", shape: "solid" };
    case "draft":
      return { he: "טיוטה", en: "Draft", tone: "neutral", shape: "hollow" };
  }
  return { he: s, en: s, tone: "neutral", shape: "hollow" };
}

/** "אצל נועם בר" / "צפוי עד 31.12" — the second line of a request card. */
export function nextLine(i: PStatusInput, locale: "he" | "en") {
  if (IN_REVIEW.includes(i.status)) {
    const st = stepOf(i.steps);
    if (st?.with) return locale === "en" ? `With ${st.with}` : `אצל ${st.with}`;
    return null;
  }
  if (["approved", "scheduled"].includes(i.status)) {
    const d = i.scheduledFor ?? i.dueDate;
    return d ? (locale === "en" ? `Expected by ${dm(d)}` : `צפוי עד ${dm(d)}`) : null;
  }
  return null;
}
