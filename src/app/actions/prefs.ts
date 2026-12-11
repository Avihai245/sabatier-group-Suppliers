"use server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { getCtx, destroySession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { ROLES } from "@/lib/perms";

export async function setLang(lang: "he" | "en") {
  const c = await cookies();
  c.set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  const ctx = await getCtx();
  if (ctx) await db.user.update({ where: { id: ctx.user.id }, data: { locale: lang } });
}

export async function setTheme(theme: "dark" | "light") {
  const c = await cookies();
  c.set("theme", theme, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  const ctx = await getCtx();
  if (ctx) await db.user.update({ where: { id: ctx.user.id }, data: { theme } });
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

/** Admin-only role simulation ("view as"): navigation, screens and sensitive data follow the chosen role. */
export async function viewAs(role: string) {
  const ctx = await getCtx();
  if (!ctx || ctx.realRole !== "admin") return;
  const r = role === "admin" || !ROLES.includes(role as never) ? null : role;
  await db.session.update({ where: { id: ctx.session.id }, data: { viewAsRole: r } });
  await audit(ctx, { action: "session.view_as", entityType: "Session", entityId: ctx.session.id, after: { role: r ?? "admin" } });
}
