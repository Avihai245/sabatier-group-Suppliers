// POST /api/ai — Payrail AI. Session + useAi permission required; answers only from permission-scoped data.
import { NextResponse } from "next/server";
import { getCtx, can } from "@/lib/auth";
import { getLocale } from "@/i18n";
import { audit } from "@/lib/audit";
import { detectLocale, engineAnswer, modelAnswer } from "@/lib/ai";

export async function POST(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (ctx.user.mfaEnabled && !ctx.session.mfaPassed) return NextResponse.json({ error: "mfa required" }, { status: 401 });
  const ui = await getLocale();
  if (!can(ctx, "useAi")) return NextResponse.json({ error: ui === "en" ? "Payrail AI is not enabled for your role" : "Payrail AI אינו זמין לתפקיד שלך" }, { status: 403 });
  let body: { q?: unknown; history?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid json" }, { status: 400 }); }
  const q = typeof body.q === "string" ? body.q.trim().slice(0, 500) : "";
  if (!q) return NextResponse.json({ error: ui === "en" ? "Type a question" : "נא להקליד שאלה" }, { status: 400 });
  const history = Array.isArray(body.history)
    ? body.history.filter((h): h is { role: "user" | "ai"; text: string } => !!h && typeof h === "object" && (h.role === "user" || h.role === "ai") && typeof h.text === "string").slice(-6)
    : [];
  const locale = detectLocale(q, ui);
  const answer = (await modelAnswer(ctx, q, locale, history)) ?? { ...(await engineAnswer(ctx, q, locale)), source: "engine" as const };
  await audit(ctx, { action: "ai.asked", entityType: "ai", entityLabel: q.slice(0, 120), after: { source: answer.source } });
  return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
}
