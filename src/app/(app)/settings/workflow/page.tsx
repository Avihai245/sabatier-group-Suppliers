import { requireUser } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Card, Tabs, Notice, Pill } from "@/components/ui";
import { date } from "@/lib/format";
import { CATEGORIES, DEPARTMENTS } from "@/lib/status";
import { mayViewSettings, mayManageRules } from "../_shared/guard";
import { normalizeConditions, condHash } from "./logic";
import { condText, type Act, type Cond } from "./fields";
import { RulesTable, ChainTester, type RuleRow } from "./WorkflowClient";

const KINDS: Record<string, [string, string]> = {
  manager: ["מנהל מחלקה", "Department manager"], legal: ["יועץ משפטי", "Legal counsel"], finance: ["מנהל כספים", "Finance manager"], cfo: ["סמנכ״ל כספים", "CFO"], ceo: ["מנכ״ל", "CEO"],
};

export default async function WorkflowSettings({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const { tab = "chain" } = await searchParams;
  const O = ctx.org.id;
  const editable = mayManageRules(ctx);
  const [rules, sims, away] = await Promise.all([
    db.automationRule.findMany({ where: { organizationId: O }, orderBy: [{ active: "desc" }, { priority: "asc" }] }),
    db.auditEvent.findMany({ where: { organizationId: O, action: "rule.simulated" }, select: { entityId: true, after: true } }),
    db.user.findMany({ where: { organizationId: O, status: "active", awayUntil: { gt: new Date() } } }),
  ]);
  const names = new Map((await db.user.findMany({ where: { organizationId: O }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const rows: RuleRow[] = rules.map((r) => {
    const conds = normalizeConditions(j(r.conditions, []));
    const h = condHash(conds);
    return {
      id: r.id, code: r.code, name: r.name, nameEn: r.nameEn, priority: r.priority, active: r.active, version: r.version,
      conditions: conds, actions: j<Act[]>(r.actions, []), updatedAt: r.updatedAt.toISOString(),
      simulated: sims.some((s) => s.entityId === r.id && j<{ hash?: string }>(s.after, {}).hash === h),
    };
  });
  const active = rows.filter((r) => r.active);
  const addedBy = (kind: string) => active.filter((r) => r.actions.some((a) => a.type === "add_approver" && a.role === kind));
  const skippedBy = (kind: string) => active.filter((r) => r.actions.some((a) => a.type === "skip_step" && a.step === kind));
  const chain = ["manager", "legal", "finance", "cfo", "ceo"].map((k) => ({ kind: k, base: k === "manager" || k === "finance", added: addedBy(k), skipped: skippedBy(k) }));
  const cond = (r: RuleRow) => r.conditions.map((c: Cond) => condText(c, locale)).join(L(" וגם ", " and "));
  const opt = (xs: [string, string, string][]) => xs.map(([value, he, en]) => ({ value, he, en }));

  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("שרשרת האישורים", "Approval chain")} subtitle={L("כל דרישה מקבלת את שרשרת האישורים שלה ברגע ההגשה", "Each request gets its own approval chain the moment it is submitted")} />
      <Tabs base="/settings/workflow" current={tab} tabs={[{ key: "chain", label: L("השרשרת", "The chain") }, { key: "rules", label: L("חוקי אוטומציה", "Automation rules"), count: rows.length }]} />
      {!editable && <Notice tone="info">{L("צפייה בלבד — עריכת חוקים דורשת הרשאת ״חוקי אוטומציה ושרשרת האישורים״.", "Read-only — editing rules requires the “Automation & approval chain” permission.")}</Notice>}

      {tab === "rules" ? (
        <Card title={L("חוקי אוטומציה · אם / אז", "Automation rules · if / then")} subtitle={L("לפני הפעלת חוק חדש בודקים אותו על 90 הימים האחרונים — כדי שלא יופעל חוק שיחסום חצי מהתשלומים", "Before a new rule goes live, check it against the last 90 days — so no rule blocks half the payments")} pad={false}>
          <RulesTable rules={rows} editable={editable} />
        </Card>
      ) : (
        <>
          <Card title={L("השרשרת כפי שהיא מוגדרת היום", "The chain as configured today")} subtitle={L("שלבים בסיסיים תמיד קיימים; שלבים מקווקווים נוספים לפי חוקים פעילים", "Base steps always exist; dashed steps are added by active rules")}>
            <ol className="flex flex-wrap items-stretch gap-2">
              <li className="flex items-center rounded-lg border border-line px-3 py-2 text-[12.5px] text-ink-3">{L("הגשת דרישה", "Request submitted")}</li>
              {chain.filter((c) => c.base || c.added.length).map((c) => (
                <li key={c.kind} className="flex items-center gap-2">
                  <span className="text-ink-3">{locale === "en" ? "→" : "←"}</span>
                  <div className={`max-w-[240px] rounded-lg border px-3 py-2 ${c.base ? "border-line bg-raised" : "border-dashed border-line-2"}`}>
                    <div className="flex items-center gap-2"><span className="text-[13.5px] font-medium">{locale === "en" ? KINDS[c.kind][1] : KINDS[c.kind][0]}</span>{!c.base && <Pill tone="info">{L("לפי חוק", "by rule")}</Pill>}</div>
                    {c.added.map((r) => <div key={r.id} className="mt-1 text-[11.5px] text-ink-2">{L("אם", "if")} {cond(r)} <span className="text-ink-3">· {locale === "en" ? r.nameEn || r.name : r.name}</span></div>)}
                    {c.skipped.map((r) => <div key={r.id} className="mt-1 text-[11.5px] text-warn-ink">{L("מדולג אם", "skipped if")} {cond(r)} <span className="text-ink-3">· {locale === "en" ? r.nameEn || r.name : r.name}</span></div>)}
                    {c.kind === "manager" && <div className="mt-1 text-[11.5px] text-ink-3">{L("לפי מחלקת הדרישה · מעל תקרת המנהל ← סמנכ״ל כספים", "By request department · above the manager's limit → CFO")}</div>}
                  </div>
                </li>
              ))}
              <li className="flex items-center gap-2"><span className="text-ink-3">{locale === "en" ? "→" : "←"}</span><span className="rounded-lg border border-line px-3 py-2 text-[12.5px] text-ok-ink">{L("מאושר לתשלום", "Approved for payment")}</span></li>
            </ol>
            <div className="mt-4 grid gap-2 text-[12.5px] text-ink-2 sm:grid-cols-3">
              <div>{L("זמן יעד לכל שלב:", "Target time per step:")} <span className="num">{ctx.org.slaDays}</span> {L("ימים ← תזכורת; פי 2 ← העברה לממלא מקום או לדרג הבא", "days → reminder; 2× → escalation to the delegate or the next level")}</div>
              <div>{L("מאשר בחופשה ← ממלא המקום שלו", "Approver on vacation → their delegate")}</div>
              <div>{L("הפרדת סמכויות: מי שאישר אינו מסמן כשולם", "Segregation: the approver never marks paid")}</div>
            </div>
          </Card>

          {away.length > 0 && (
            <Notice tone="warn" title={L("מאשרים בחופשה", "Approvers away")}>
              {away.map((u) => `${u.name} ${L("עד", "until")} ${date(u.awayUntil)} → ${u.delegateId ? names.get(u.delegateId) ?? "—" : L("אין ממלא מקום", "no delegate")}`).join(" · ")}
            </Notice>
          )}

          <Card title={L("בדיקת דרישה היפותטית", "Test a hypothetical request")} subtitle={L("מחשב את השרשרת והמאשרים בפועל לפי החוקים הפעילים — בלי ליצור דרישה", "Computes the chain and actual approvers from the active rules — without creating a request")}>
            <ChainTester categories={opt(CATEGORIES)} departments={opt(DEPARTMENTS)} kinds={KINDS} />
          </Card>
        </>
      )}
    </div>
  );
}
