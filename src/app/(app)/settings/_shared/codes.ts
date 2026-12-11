// Unique sequential codes for rows keyed by `code` (USR / FRM / RUL / DOC): seeded rows may predate the
// org counter, so skip any number that already exists.
import "server-only";
import { db } from "@/lib/db";
import { nextNumber } from "@/lib/numbering";

type CodeKind = "USR" | "FRM" | "RUL" | "DOC";

async function exists(orgId: string, kind: CodeKind, code: string) {
  const w = { where: { organizationId: orgId, code } };
  if (kind === "USR") return (await db.user.count(w)) > 0;
  if (kind === "FRM") return (await db.formTemplate.count(w)) > 0;
  if (kind === "RUL") return (await db.automationRule.count(w)) > 0;
  return (await db.document.count(w)) > 0;
}

export async function nextCode(orgId: string, kind: CodeKind) {
  for (let i = 0; i < 5000; i++) {
    const c = await nextNumber(orgId, kind);
    if (!(await exists(orgId, kind, c))) return c;
  }
  throw new Error("could not allocate a code");
}
