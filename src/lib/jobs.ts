// Scheduled jobs. INTERFACE OWNED BY THE SETTINGS/AUTOMATION MODULE (implement body there).
import "server-only";

export type JobReport = { name: string; affected: number; note?: string }[];

/** Run all daily jobs for an org: SLA reminders/escalation, document expiry scan, receipt reminders,
 *  invitation reminders/expiry, recurring commitment gaps, overdue exceptions, contract renewal status, digests. */
export async function runDailyJobs(_orgId: string): Promise<JobReport> {
  return [];
}
