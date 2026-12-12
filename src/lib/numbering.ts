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

/**
 * Organization-scoped sequential identifiers (spec §2: ids are generated per organization).
 *
 * One atomic statement per number (`UPDATE … RETURNING` on a counter row): no interactive transaction, so concurrent
 * writers never hold SQLite's write lock across round trips. The first use of a key in an organization seeds its counter
 * after the highest number already on file (seeded or imported rows), or the legacy counter, whichever is higher.
 */
export async function nextNumber(orgId: string, kind: Kind) {
  const y = new Date().getFullYear();
  const key = ["PAY", "CON", "BAT"].includes(kind) ? `${kind}-${y}` : kind;
  for (let attempt = 0; attempt < 2; attempt++) {
    const rows = await db.$queryRaw<{ value: number | bigint }[]>`UPDATE "NumberCounter" SET "value" = "value" + 1 WHERE "organizationId" = ${orgId} AND "key" = ${key} RETURNING "value"`;
    if (rows.length) return FORMAT[kind](Number(rows[0].value), y);
    const floor = await currentFloor(orgId, kind, key, y);
    await db.$executeRaw`INSERT INTO "NumberCounter" ("organizationId", "key", "value") VALUES (${orgId}, ${key}, ${floor}) ON CONFLICT DO NOTHING`;
  }
  throw new Error("numbering: counter could not be allocated");
}

async function currentFloor(orgId: string, kind: Kind, key: string, y: number) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { counters: true } });
  let n = j<Record<string, number>>(org.counters, {})[key] ?? 0;
  const existing = await existingNumbers(db, orgId, kind);
  if (existing) {
    const prefix = FORMAT[kind](0, y).replace(/0+$/, "");
    n = Math.max(n, ...existing.filter((x) => x.startsWith(prefix)).map((x) => Number(x.slice(prefix.length)) || 0));
  }
  return n;
}

type Tx = Pick<typeof db, "supplier" | "paymentRequest" | "contract" | "paymentBatch" | "payment" | "exception" | "client" | "user" | "bankAccount" | "document" | "formTemplate" | "invitation" | "contractTemplate" | "automationRule" | "partner">;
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
