import "server-only";
import { db, j } from "./db";

type Kind = "SUP" | "PAY" | "CON" | "BAT" | "EXC" | "TRN" | "DOC" | "BNK" | "INV" | "FRM" | "CTT" | "RUL" | "CL" | "PT" | "USR";

const FORMAT: Record<Kind, (n: number, y: number) => string> = {
  SUP: (n) => `SUP-${String(n).padStart(6, "0")}`,
  PAY: (n, y) => `PAY-${y}-${String(n).padStart(6, "0")}`,
  CON: (n, y) => `CON-${y}-${String(n).padStart(3, "0")}`,
  BAT: (n, y) => `BAT-${y}-${String(n).padStart(3, "0")}`,
  EXC: (n) => `EXC-${String(n).padStart(4, "0")}`,
  TRN: (n) => `TRN-${String(n).padStart(5, "0")}`,
  DOC: (n) => `DOC-${String(n).padStart(5, "0")}`,
  BNK: (n) => `BNK-${String(n).padStart(4, "0")}`,
  INV: (n) => `INV-${String(n).padStart(4, "0")}`,
  FRM: (n) => `FRM-${String(n).padStart(3, "0")}`,
  CTT: (n) => `CTT-${String(n).padStart(3, "0")}`,
  RUL: (n) => `RUL-${String(n).padStart(3, "0")}`,
  CL: (n) => `CL-${n}`,
  PT: (n) => `PT-${String(n).padStart(2, "0")}`,
  USR: (n) => `USR-${String(n).padStart(4, "0")}`,
};

/** Organization-scoped sequential identifiers (spec §2: ids are generated per organization). */
export async function nextNumber(orgId: string, kind: Kind) {
  return db.$transaction(async (tx) => {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: orgId } });
    const counters = j<Record<string, number>>(org.counters, {});
    const y = new Date().getFullYear();
    const key = ["PAY", "CON", "BAT"].includes(kind) ? `${kind}-${y}` : kind;
    let n = (counters[key] ?? 0) + 1;
    // Never hand out a number that already exists (seeded rows may predate the counter) — continue after the highest one.
    const existing = await existingNumbers(tx, orgId, kind);
    if (existing) {
      const prefix = FORMAT[kind](0, y).replace(/0+$/, "");
      n = Math.max(n, 1 + Math.max(0, ...existing.filter((x) => x.startsWith(prefix)).map((x) => Number(x.slice(prefix.length)) || 0)));
    }
    counters[key] = n;
    await tx.organization.update({ where: { id: orgId }, data: { counters: JSON.stringify(counters) } });
    return FORMAT[kind](n, y);
  });
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
async function existingNumbers(tx: Tx, organizationId: string, kind: Kind): Promise<string[] | null> {
  const w = { where: { organizationId }, select: { number: true } } as const;
  const c = { where: { organizationId }, select: { code: true } } as const;
  const codes = (rows: { code: string | null }[]) => rows.map((r) => r.code ?? "");
  switch (kind) {
    case "SUP": return (await tx.supplier.findMany(w)).map((r) => r.number);
    case "PAY": return (await tx.paymentRequest.findMany(w)).map((r) => r.number);
    case "CON": return (await tx.contract.findMany(w)).map((r) => r.number);
    case "BAT": return (await tx.paymentBatch.findMany(w)).map((r) => r.number);
    case "TRN": return (await tx.payment.findMany(w)).map((r) => r.number);
    case "EXC": return (await tx.exception.findMany(w)).map((r) => r.number);
    case "CL": return (await tx.client.findMany(w)).map((r) => r.number);
    case "USR": return codes(await tx.user.findMany(c));
    case "BNK": return codes(await tx.bankAccount.findMany({ where: { supplier: { organizationId } }, select: { code: true } }));
    case "DOC": return codes(await tx.document.findMany(c));
    case "FRM": return codes(await tx.formTemplate.findMany(c));
    case "INV": return codes(await tx.invitation.findMany(c));
    case "CTT": return codes(await tx.contractTemplate.findMany(c));
    case "RUL": return codes(await tx.automationRule.findMany(c));
    case "PT": return codes(await tx.partner.findMany(c));
    default: return null;
  }
}
