// Secured media-budget area: access is granted to named users (Organization.mediaAccess), never derived from role.
import "server-only";
import { j } from "@/lib/db";
import type { Ctx } from "@/lib/auth";

export const MEDIA_SLOTS = 3;
export const mediaUsers = (ctx: Ctx) => j<string[]>(ctx.org.mediaAccess, []);
/** Named users only — and a personal screen setting that hides Media closes it for them too. */
export const hasMediaAccess = (ctx: Ctx) => mediaUsers(ctx).includes(ctx.user.id) && j<Record<string, string>>(ctx.user.screenOverrides, {}).media !== "none";
/** Only the account owner (a real admin, not "view as") may change the authorized list. */
export const canManageMediaAccess = (ctx: Ctx) => ctx.realRole === "admin" && ctx.role === "admin";
