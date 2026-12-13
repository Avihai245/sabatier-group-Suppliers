// Signature tracking: derive, from the signing records, where every contract and every recipient stands.
// Nothing here is editable state — the board and the tracking list always reflect what actually happened.
export type TSig = { id: string; name: string; email: string | null; signerRole: string; order: number; status: string; userId: string | null; sentAt: Date | null; viewedAt: Date | null; signedAt: Date | null; remindedAt: Date | null; reminders: number; emailStatus: string | null; emailError: string | null; declineReason: string | null };
export type TContract = { id: string; number: string; title: string; status: string; sentAt: Date | null; createdAt: Date; validTo: Date | null; value: string | null; supplier: { id: string; name: string; number: string }; signatures: TSig[] };

export type Delivery = "signed" | "declined" | "cancelled" | "waiting" | "no_email" | "failed" | "not_sent" | "sent" | "opened";
export const DELIVERY: Record<Delivery, { he: string; en: string; tone: "ok" | "bad" | "warn" | "info" | "neutral" }> = {
  signed: { he: "חתם/ה", en: "Signed", tone: "ok" },
  opened: { he: "נפתח · טרם נחתם", en: "Opened · not signed", tone: "info" },
  sent: { he: "נשלח · טרם נפתח", en: "Sent · not opened", tone: "warn" },
  waiting: { he: "טרם הגיע תורו", en: "Not their turn yet", tone: "neutral" },
  not_sent: { he: "לא נשלח", en: "Not sent", tone: "bad" },
  failed: { he: "שליחת המייל נכשלה", en: "Email failed", tone: "bad" },
  no_email: { he: "אין כתובת אימייל", en: "No email address", tone: "bad" },
  declined: { he: "סירב/ה לחתום", en: "Declined", tone: "bad" },
  cancelled: { he: "בוטל", en: "Cancelled", tone: "neutral" },
};
/** Did the signing request actually reach this recipient's inbox? */
export const RECEIVED: Delivery[] = ["sent", "opened", "signed", "declined"];

export const sorted = (c: TContract) => [...c.signatures].sort((a, b) => a.order - b.order);
export const currentOf = (c: TContract) => (["pending_supplier", "pending_company"].includes(c.status) ? sorted(c).find((s) => s.status !== "signed") ?? null : null);
/** When the request went out to this signer (legacy rows only know the contract's sentAt). */
export const sentAtOf = (c: TContract, s: TSig) => s.sentAt ?? (s.order === 1 ? c.sentAt : null);

export function deliveryOf(c: TContract, s: TSig): Delivery {
  if (s.status === "signed") return "signed";
  if (s.status === "declined") return "declined";
  if (c.status === "declined") return "cancelled";
  const cur = currentOf(c);
  if (!cur || cur.id !== s.id) return c.status === "draft" ? "not_sent" : "waiting";
  if (!s.email) return "no_email";
  if (s.emailStatus === "failed") return "failed";
  if (!sentAtOf(c, s) && !s.emailStatus) return "not_sent";
  return s.viewedAt ? "opened" : "sent";
}

export type Stage = "not_sent" | "sent" | "viewed" | "company" | "signed" | "closed";
export const STAGES: { key: Stage; he: string; en: string; hintHe: string; hintEn: string; tone: "ok" | "bad" | "warn" | "info" | "neutral" }[] = [
  { key: "not_sent", he: "לא הגיע לנמען", en: "Not delivered", hintHe: "טיוטה, אין אימייל או שליחה שנכשלה", hintEn: "Draft, no email or failed send", tone: "bad" },
  { key: "sent", he: "נשלח · טרם נפתח", en: "Sent · not opened", hintHe: "הספק קיבל מייל ועוד לא פתח", hintEn: "Supplier got the email, hasn't opened", tone: "warn" },
  { key: "viewed", he: "נפתח · ממתין לחתימת הספק", en: "Opened · awaiting supplier", hintHe: "הספק אימת זהות וצפה במסמך", hintEn: "Supplier verified and viewed", tone: "info" },
  { key: "company", he: "ממתין לחתימת החברה", en: "Awaiting company", hintHe: "הספק חתם · תור החברה / היועץ", hintEn: "Supplier signed · our turn", tone: "warn" },
  { key: "signed", he: "נחתם במלואו", en: "Fully signed", hintHe: "כל הצדדים חתמו", hintEn: "All parties signed", tone: "ok" },
  { key: "closed", he: "נדחה / בוטל / פג", en: "Declined / cancelled / expired", hintHe: "דורש שליחה מחדש או חידוש", hintEn: "Needs resend or renewal", tone: "neutral" },
];

/** The board's four columns: where the ball is. Each groups one or more stages (a card keeps its exact stage). */
export type Column = "not_sent" | "supplier" | "company" | "done";
export const COLUMNS: { key: Column; stages: Stage[]; he: string; en: string; hintHe: string; hintEn: string; tone: "ok" | "bad" | "warn" | "info" | "neutral" }[] = [
  { key: "not_sent", stages: ["not_sent"], he: "לא נשלח", en: "Not sent", hintHe: "טיוטה, אין אימייל או שליחה שנכשלה", hintEn: "Draft, no email or failed send", tone: "bad" },
  { key: "supplier", stages: ["sent", "viewed"], he: "אצל הספק", en: "With the supplier", hintHe: "נשלח לספק · ממתין לחתימתו", hintEn: "Sent to the supplier · awaiting their signature", tone: "warn" },
  { key: "company", stages: ["company"], he: "אצלנו", en: "With us", hintHe: "הספק חתם · תור החברה / היועץ", hintEn: "Supplier signed · our turn", tone: "info" },
  { key: "done", stages: ["signed", "closed"], he: "הושלם / נכשל", en: "Completed / failed", hintHe: "נחתם במלואו, או נדחה / בוטל / פג", hintEn: "Fully signed, or declined / cancelled / expired", tone: "ok" },
];

export function stageOf(c: TContract): Stage {
  if (c.status === "declined" || c.status === "expired") return "closed";
  if (c.status === "active" || c.status === "renew") return "signed";
  const cur = currentOf(c);
  if (!cur) return "not_sent";
  const d = deliveryOf(c, cur);
  if (d === "no_email" || d === "failed" || d === "not_sent") return "not_sent";
  if (cur.signerRole !== "supplier") return "company";
  return d === "opened" ? "viewed" : "sent";
}
