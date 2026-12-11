// Server-side loading of an onboarding invitation by its token (the token + invitation email are the supplier's identity).
import "server-only";
import { db, j } from "@/lib/db";
import { parseSteps, effectiveForm, type AltForm, type Answers } from "@/app/(app)/suppliers/_lib/form";

export async function loadInvitation(token: string) {
  if (!token || token.length < 8 || token.length > 100) return null;
  const inv = await db.invitation.findUnique({ where: { token }, include: { supplier: true } });
  if (!inv) return null;
  const org = await db.organization.findUniqueOrThrow({ where: { id: inv.organizationId } });
  return { inv, org };
}

export function invitationState(inv: { status: string; expiresAt: Date | null; supplier: { status: string } | null }) {
  if (inv.status === "cancelled" || inv.supplier?.status === "archived") return "closed" as const;
  if (inv.status === "submitted" || inv.status === "approved") return "submitted" as const;
  if (inv.status === "expired" || (inv.expiresAt && inv.expiresAt < new Date())) return "expired" as const;
  return "open" as const;
}

/** Templates used when a supplier switches between foreign and domestic. */
export async function formContext(inv: { organizationId: string; formTemplateId: string | null; formSnapshot: string | null; requiredDocs: string; contractTemplateId: string | null }) {
  const [tpl, foreignT, domesticT] = await Promise.all([
    inv.formTemplateId ? db.formTemplate.findUnique({ where: { id: inv.formTemplateId } }) : null,
    db.formTemplate.findFirst({ where: { organizationId: inv.organizationId, entityType: "foreign", active: true }, orderBy: { createdAt: "asc" } }),
    db.formTemplate.findFirst({ where: { organizationId: inv.organizationId, entityType: "company", active: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const alt = (t: typeof foreignT): AltForm => (t ? { steps: parseSteps(t.steps), docs: j<string[]>(t.requiredDocs, []) } : null);
  return {
    steps: parseSteps(inv.formSnapshot),
    entity: tpl?.entityType ?? null,
    docs: j<string[]>(inv.requiredDocs, []),
    foreign: alt(foreignT),
    domestic: alt(domesticT),
    hasContract: !!inv.contractTemplateId,
  };
}

export function formFor(fc: Awaited<ReturnType<typeof formContext>>, answers: Answers) {
  return effectiveForm({ ...fc, answers });
}
