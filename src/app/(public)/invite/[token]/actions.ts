"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { run, str, type ActionResult } from "@/lib/action";
import { acceptInviteAction } from "@/app/(auth)/actions";

/** Accept a user invitation (sets the password via acceptInviteAction) and record it in the audit trail. */
export async function acceptUserInviteAction(prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async (): Promise<ActionResult> => {
    const t = str(fd, "token");
    if (str(fd, "password") !== str(fd, "confirm")) return { ok: false, error: "הסיסמאות אינן תואמות · Passwords don't match", fieldErrors: { confirm: "הסיסמאות אינן תואמות · Passwords don't match" } };
    const u = t ? await db.user.findUnique({ where: { inviteToken: t } }) : null;
    if (!u || u.status !== "invited") return { ok: false, error: "ההזמנה אינה תקפה · Invitation is not valid" };
    const r = await acceptInviteAction(prev, fd);
    if (r.ok) {
      await db.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
      await audit(null, { orgId: u.organizationId, actorId: u.id, actorName: u.name, action: "user.activated", entityType: "User", entityId: u.id, entityLabel: `${u.name} <${u.email}>`, before: { status: "invited" }, after: { status: "active" }, source: "UI" });
      // Redirect on the server: the session cookie refreshes this page, which then no longer renders the form.
      redirect("/");
    }
    return r;
  });
}
