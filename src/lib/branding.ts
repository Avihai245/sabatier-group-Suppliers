// Organization branding helpers (owned by the settings module).
// Organization.logoPath holds the Document id of the uploaded logo. Signed-in users can also load it
// through /api/files/<id>; supplier-facing pages use the public /api/logo/<orgId> route.
import type { Organization } from "@prisma/client";

export function logoUrl(org: Pick<Organization, "id" | "logoPath">) {
  return org.logoPath ? `/api/logo/${org.id}?v=${org.logoPath}` : null;
}
