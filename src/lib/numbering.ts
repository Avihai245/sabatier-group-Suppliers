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
    const n = (counters[key] ?? 0) + 1;
    counters[key] = n;
    await tx.organization.update({ where: { id: orgId }, data: { counters: JSON.stringify(counters) } });
    return FORMAT[kind](n, y);
  });
}
