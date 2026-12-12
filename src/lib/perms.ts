// Role-based access: screen access (full/read/none), sensitive-data exposure, and atomic actions.
// Defaults per spec §3; each organization can edit them in Settings → Roles (stored in RoleConfig).

export const ROLES = ["admin", "vendor", "dept", "finmgr", "finteam", "clientmgr", "viewer", "cfo", "ceo", "legal"] as const;
export type Role = (typeof ROLES)[number];

export const SCREENS = [
  "dashboard", "suppliers", "payments", "approvals", "finance", "exceptions", "contracts", "documents",
  "receipts", "clients", "media", "analytics", "reports", "forecast", "settings", "audit",
] as const;
export type Screen = (typeof SCREENS)[number];
export type Access = "full" | "read" | "none";

export const ACTIONS = ["approve", "pay", "editBank", "verifyBank", "invite", "export", "editBudget", "manageUsers", "useAi", "sign", "manageRules", "batch"] as const;
export type Action = (typeof ACTIONS)[number];

export const SENSITIVE = ["bank", "profit", "tax", "audit"] as const;
export type Sensitive = (typeof SENSITIVE)[number];

export const ROLE_LABELS: Record<Role, [string, string]> = {
  admin: ["מנהל מערכת", "Admin"],
  vendor: ["מנהל ספקים", "Vendor Manager"],
  dept: ["מנהל מחלקה", "Department Manager"],
  finmgr: ["מנהל כספים", "Finance Manager"],
  finteam: ["צוות כספים", "Finance Team"],
  clientmgr: ["מנהל לקוחות", "Client Manager"],
  viewer: ["צופה", "Viewer"],
  cfo: ["סמנכ״ל כספים", "CFO"],
  ceo: ["מנכ״ל", "CEO"],
  legal: ["יועץ משפטי", "Legal Counsel"],
};

type Def = { screens: Record<Screen, Access>; sensitive: Record<Sensitive, boolean>; actions: Record<Action, boolean>; approvalLimit: number | null };

const S = (o: Partial<Record<Screen, Access>>, d: Access = "none") =>
  Object.fromEntries(SCREENS.map((s) => [s, o[s] ?? d])) as Record<Screen, Access>;
const A = (o: Partial<Record<Action, boolean>>) => Object.fromEntries(ACTIONS.map((a) => [a, !!o[a]])) as Record<Action, boolean>;
const X = (o: Partial<Record<Sensitive, boolean>>) => Object.fromEntries(SENSITIVE.map((a) => [a, !!o[a]])) as Record<Sensitive, boolean>;

export const ROLE_DEFAULTS: Record<Role, Def> = {
  admin: { screens: S({}, "full"), sensitive: X({ bank: true, profit: true, tax: true, audit: true }), actions: A({ approve: true, editBank: true, verifyBank: true, invite: true, export: true, editBudget: true, manageUsers: true, useAi: true, sign: true, manageRules: true, batch: true }), approvalLimit: null },
  vendor: { screens: S({ dashboard: "full", suppliers: "full", payments: "read", exceptions: "read", contracts: "full", documents: "full", receipts: "read", analytics: "read", reports: "read" }), sensitive: X({ tax: true }), actions: A({ invite: true, export: true, useAi: true, sign: true }), approvalLimit: 0 },
  dept: { screens: S({ dashboard: "full", suppliers: "read", payments: "read", approvals: "full", exceptions: "read", contracts: "read", documents: "read", clients: "read", analytics: "read", reports: "read" }), sensitive: X({}), actions: A({ approve: true, useAi: true, sign: true }), approvalLimit: 50000 },
  finmgr: { screens: S({ dashboard: "full", suppliers: "full", payments: "full", approvals: "full", finance: "full", exceptions: "full", contracts: "read", documents: "full", receipts: "full", clients: "full", media: "full", analytics: "full", reports: "full", forecast: "full", settings: "read", audit: "full" }), sensitive: X({ bank: true, profit: true, tax: true, audit: true }), actions: A({ approve: true, editBank: true, verifyBank: true, export: true, editBudget: true, useAi: true, sign: true, batch: true }), approvalLimit: 250000 },
  finteam: { screens: S({ dashboard: "full", suppliers: "read", payments: "full", finance: "full", exceptions: "full", documents: "read", receipts: "full", clients: "read", analytics: "read", reports: "full" }), sensitive: X({ bank: true, tax: true }), actions: A({ pay: true, export: true, useAi: true, batch: true }), approvalLimit: 0 },
  clientmgr: { screens: S({ dashboard: "full", suppliers: "read", payments: "read", exceptions: "read", contracts: "read", documents: "read", clients: "full", media: "full", analytics: "read", reports: "read", forecast: "read" }), sensitive: X({ profit: true }), actions: A({ export: true, editBudget: true, useAi: true }), approvalLimit: 0 },
  viewer: { screens: S({ dashboard: "read", suppliers: "read", payments: "read", contracts: "read", documents: "read", analytics: "read", reports: "read" }), sensitive: X({}), actions: A({}), approvalLimit: 0 },
  cfo: { screens: S({ dashboard: "full", suppliers: "read", payments: "full", approvals: "full", finance: "read", exceptions: "full", contracts: "read", documents: "read", receipts: "read", clients: "read", analytics: "full", reports: "full", forecast: "full", audit: "read" }), sensitive: X({ bank: true, profit: true, tax: true, audit: true }), actions: A({ approve: true, export: true, useAi: true, sign: true }), approvalLimit: 1000000 },
  ceo: { screens: S({ dashboard: "full", suppliers: "read", payments: "full", approvals: "full", exceptions: "read", contracts: "read", clients: "read", analytics: "full", reports: "full", forecast: "full" }), sensitive: X({ profit: true }), actions: A({ approve: true, export: true, useAi: true, sign: true }), approvalLimit: null },
  legal: { screens: S({ dashboard: "full", suppliers: "read", payments: "read", approvals: "full", contracts: "full", documents: "read" }), sensitive: X({}), actions: A({ approve: true, sign: true, useAi: true }), approvalLimit: null },
};

export type Perms = Def & { role: Role };

/**
 * Actions that only make sense inside a screen. When a user's personal screen access hides that screen (or makes it
 * read-only), the matching actions are switched off too, so a hidden screen cannot be worked around by an e-mail link
 * or a replayed form. Role-level screens are left to the roles matrix.
 */
const SCREEN_ACTIONS: Partial<Record<Screen, Action[]>> = {
  approvals: ["approve"], finance: ["pay", "batch"], exceptions: ["verifyBank"], suppliers: ["editBank", "invite"],
  contracts: ["sign"], settings: ["manageUsers", "manageRules"],
};
export function restrictActions(actions: Record<string, boolean>, screenOverrides: Record<string, string>, role: string) {
  if (role === "admin") return actions;
  const out = { ...actions };
  for (const [screen, acts] of Object.entries(SCREEN_ACTIONS) as [Screen, Action[]][]) {
    const o = screenOverrides[screen];
    if (o === "none" || o === "read") for (const a of acts) out[a] = false;
  }
  if (screenOverrides.payments === "none") out.approve = false; // approving means reading the request
  return out;
}

/** Powers that move money or control who may: only an administrator grants them (roles, personal overrides). */
export const FIN_POWERS = ["manageUsers", "manageRules", "pay", "batch", "verifyBank"] as const;
/**
 * A role configuration is privileged when it opens settings or the audit log, grants a financial power, or approves
 * with no ceiling. Only a real administrator assigns such roles or edits the users who hold them.
 */
export function privilegedConfig(role: string, screens: Record<string, string>, actions: Record<string, boolean>, limit: number | null | undefined) {
  if (role === "admin") return true;
  return ["settings", "audit"].some((s) => screens[s] && screens[s] !== "none") || FIN_POWERS.some((a) => !!actions[a]) || (!!actions.approve && (limit === null || limit === undefined));
}
