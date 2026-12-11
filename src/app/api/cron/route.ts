// Daily jobs endpoint for an external scheduler (cron, GitHub Actions, Vercel Cron…).
//
//   curl -X POST -H "x-cron-secret: $CRON_SECRET" https://<host>/api/cron
//
// Set CRON_SECRET in the environment; without it the endpoint is disabled (503). Runs runDailyJobs()
// for every organization (SLA reminders/escalation, document expiry, receipt reminders, invitation
// reminders/expiry, recurring gaps, overdue, contract renewal, digests, webhook retries). Idempotent:
// calling it more than once a day does not duplicate reminders or exceptions. Schedule once a day (e.g. 06:00).
import { NextResponse } from "next/server";
import crypto from "crypto";
import { db } from "@/lib/db";
import { runDailyJobs, recordJobRun } from "@/lib/jobs";

export const dynamic = "force-dynamic";

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return "disabled" as const;
  const got = req.headers.get("x-cron-secret") ?? "";
  const a = Buffer.from(got), b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? ("ok" as const) : ("denied" as const);
}

async function handle(req: Request) {
  const auth = authorized(req);
  if (auth === "disabled") return NextResponse.json({ ok: false, error: "CRON_SECRET is not configured" }, { status: 503 });
  if (auth === "denied") return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const orgs = await db.organization.findMany({ select: { id: true, code: true } });
  const results = [];
  for (const o of orgs) {
    const report = await runDailyJobs(o.id);
    await recordJobRun(o.id, report, { name: "cron", source: "API" });
    results.push({ org: o.code, report });
  }
  return NextResponse.json({ ok: true, ranAt: new Date().toISOString(), results });
}

export const POST = handle;
export const GET = handle;
