// Notification event kinds (same keys as NotifyKind in @/lib/notify) with labels and icons.
import type { Screen, Action, Access } from "@/lib/perms";

export const NOTIF_EVENTS: { key: string; he: string; en: string; icon: string; tone: "ok" | "warn" | "bad" | "info" }[] = [
  { key: "approval", he: "דרישה ממתינה לאישורי", en: "Request awaiting my approval", icon: "CheckCheck", tone: "warn" },
  { key: "ready", he: "מוכן לתשלום", en: "Ready for payment", icon: "Landmark", tone: "ok" },
  { key: "exception", he: "חריגה או חשד לכפילות", en: "Exception or suspected duplicate", icon: "TriangleAlert", tone: "bad" },
  { key: "bank", he: "שינוי פרטי בנק", en: "Bank details change", icon: "Landmark", tone: "bad" },
  { key: "paid", he: "תשלום בוצע", en: "Payment made", icon: "CircleCheck", tone: "ok" },
  { key: "doc", he: "מסמך לקראת פקיעה", en: "Document expiring", icon: "FileWarning", tone: "warn" },
  { key: "client", he: "חריגת רווחיות או חיוב לקוח", en: "Client profitability or charge issue", icon: "Briefcase", tone: "bad" },
  { key: "contract", he: "חוזה וחתימות", en: "Contracts & signatures", icon: "FileSignature", tone: "info" },
  { key: "budget", he: "חריגת תקציב", en: "Budget overrun", icon: "Wallet", tone: "warn" },
  { key: "system", he: "הודעות מערכת", en: "System messages", icon: "Info", tone: "info" },
];

/** Category a stored notification is shown under ("ready for payment" used to be stored as an approval). */
export const displayKind = (n: { kind: string; link: string | null }) => (n.kind === "approval" && n.link === "/finance" ? "ready" : n.kind);

/** Event types this user can receive at all (others are not offered in the preferences). */
export function receivable(p: { screens: Record<Screen, Access>; actions: Record<Action, boolean> }) {
  const sees = (s: Screen) => p.screens[s] !== "none";
  // view-only screens do not generate work for this user, so their events are not offered
  const full = (s: Screen) => p.screens[s] === "full";
  const ok: Record<string, boolean> = {
    approval: !!p.actions.approve,
    ready: sees("finance") && (!!p.actions.pay || !!p.actions.batch || p.screens.finance === "full"),
    exception: full("exceptions") || !!p.actions.verifyBank,
    bank: !!p.actions.verifyBank || !!p.actions.editBank,
    paid: full("payments") || full("finance"),
    doc: full("documents") || full("suppliers") || full("receipts"),
    client: sees("clients"),
    contract: full("contracts") || !!p.actions.sign,
    budget: sees("clients") || sees("media") || sees("suppliers"),
    system: true,
  };
  return NOTIF_EVENTS.filter((e) => ok[e.key]).map((e) => e.key);
}
