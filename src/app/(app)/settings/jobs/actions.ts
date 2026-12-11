"use server";
import { run, type ActionResult } from "@/lib/action";
import { runDailyJobs, recordJobRun, type JobReport } from "@/lib/jobs";
import { actionCtx, mayEditOrg } from "../_shared/guard";

export async function runJobsAction(): Promise<ActionResult<JobReport>> {
  return run(async (): Promise<ActionResult<JobReport>> => {
    const { ctx, L } = await actionCtx(mayEditOrg);
    const report = await runDailyJobs(ctx.org.id);
    await recordJobRun(ctx.org.id, report, { id: ctx.user.id, name: ctx.user.name, source: "UI" });
    const n = report.reduce((s, r) => s + r.affected, 0);
    return { ok: true, message: L(`המשימות הורצו · ${n} פעולות`, `Jobs ran · ${n} actions`), data: report };
  });
}
