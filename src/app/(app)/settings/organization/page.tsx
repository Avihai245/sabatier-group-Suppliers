import Link from "next/link";
import { requireUser, sees, recentlyAuthed } from "@/lib/auth";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Card, Denied, Pill, Notice } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { monthLabel, ym, addMonths } from "@/lib/format";
import { catLabel } from "@/lib/status";
import { mayViewSettings, mayEditOrg, mayClosePeriod } from "../_shared/guard";
import { ReauthBox, ToggleForm } from "../_shared/client";
import { OrgDetailsForm, SourceAccountsEditor } from "./OrgClient";
import { closeMonthAction, setBudgetControlAction, cycleSupplierBudgetAction, setMfaRequiredAction } from "./actions";

export default async function OrganizationSettings({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!mayViewSettings(ctx)) return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const { q = "" } = await searchParams;
  const org = ctx.org;
  const editable = mayEditOrg(ctx);
  const authed = recentlyAuthed(ctx);
  const showBank = sees(ctx, "bank");
  const accounts = j<{ id: string; label: string; bank: string; branch: string; account: string; currency: string }[]>(org.sourceAccounts, []);
  const current = ym();
  const nextClose = org.lockedMonth ? addMonths(org.lockedMonth, 1) : addMonths(current, -1);
  const canCloseNext = nextClose < current;

  const suppliers = await db.supplier.findMany({
    where: { organizationId: org.id, status: { notIn: ["archived"] }, ...(q ? { OR: [{ name: { contains: q } }, { number: { contains: q } }] } : {}) },
    include: { budgets: { where: { status: "open" }, select: { id: true } } },
    orderBy: [{ budgetMode: "desc" }, { name: "asc" }], take: 60,
  });
  const lastClose = await db.auditEvent.findFirst({ where: { organizationId: org.id, action: { in: ["period.closed", "period.reopened"] } }, orderBy: { createdAt: "desc" } });
  const openInNext = canCloseNext ? await db.paymentRequest.count({ where: { organizationId: org.id, billingMonth: { lte: nextClose }, status: { in: ["draft", "submitted", "review", "manager", "finance", "changes"] } } }) : 0;
  const modeLabel = (m: string) => (m === "on" ? L("מופעל לספק זה", "On for this supplier") : m === "off" ? L("כבוי לספק זה", "Off for this supplier") : org.budgetControl ? L("לפי המערכת · מופעל", "System default · on") : L("לפי המערכת · כבוי", "System default · off"));

  return (
    <div className="space-y-6">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("ארגון", "Organization")} subtitle={L("פרטי חברה, כספים, סגירת תקופה ואבטחה", "Company, finance defaults, period close and security")} />
      {!editable && <Notice tone="info">{L("צפייה בלבד — עריכת הגדרות הארגון שמורה למנהל המערכת.", "Read-only — only system administrators can edit organization settings.")}</Notice>}

      <Card title={L("פרטי החברה וברירות מחדל", "Company details & defaults")}>
        <OrgDetailsForm editable={editable} org={{ name: org.name, nameEn: org.nameEn ?? "", legalId: org.legalId ?? "", defaultCurrency: org.defaultCurrency, vatRate: org.vatRate, usdRate: org.usdRate, defaultTerms: org.defaultTerms, slaDays: org.slaDays }} />
      </Card>

      <Card title={L("סגירת חודש חשבונאי", "Accounting period close")} subtitle={L("חודש נעול וכל מה שלפניו סגורים לחשבוניות חדשות — כדי שההתאמה מול הנהלת החשבונות לא תישבר", "The locked month and everything before it are closed for new invoices — so reconciliation with bookkeeping holds")}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div>
            <div className="text-[12.5px] text-ink-3">{L("חודש נעול אחרון", "Last locked month")}</div>
            <div className="mt-0.5 text-[18px] font-medium">{monthLabel(org.lockedMonth, locale)}</div>
            {lastClose && <div className="text-[12px] text-ink-3">{lastClose.actorName} · {lastClose.createdAt.toLocaleDateString("en-GB")}</div>}
          </div>
          <div className="flex-1" />
          {mayClosePeriod(ctx) && (
            <div className="flex flex-wrap items-center gap-2">
              {canCloseNext ? (
                <>
                  {openInNext > 0 && <span className="text-[12.5px] text-warn-ink">{L(`${openInNext} דרישות פתוחות בתקופה`, `${openInNext} open requests in the period`)}</span>}
                  <ActionButton action={closeMonthAction} fields={{ month: nextClose }} variant="primary" confirm={L(`לסגור את ${monthLabel(nextClose, "he")}? חשבוניות לחודש זה ולפניו לא יתקבלו.`, `Close ${monthLabel(nextClose, "en")}? Invoices for it and earlier will be rejected.`)}>
                    {L("סגירת", "Close")} {monthLabel(nextClose, locale)}
                  </ActionButton>
                </>
              ) : (
                <span className="text-[12.5px] text-ink-3">{L("אין חודש שהסתיים לסגירה", "No finished month left to close")}</span>
              )}
              {editable && org.lockedMonth && <ActionButton action={closeMonthAction} fields={{ mode: "reopen" }} variant="ghost" confirm={L("לפתוח מחדש את החודש הנעול האחרון?", "Reopen the last locked month?")}>{L("פתיחה מחדש", "Reopen")}</ActionButton>}
            </div>
          )}
        </div>
      </Card>

      <Card title={L("חשבונות מקור לתשלום", "Source bank accounts")} subtitle={L("החשבונות שמהם יוצאים תשלומים — נבחרים במרוכז תשלומים ובקובץ הבנק", "Accounts payments are made from — chosen in batches and the bank file")}>
        {showBank ? (
          <div className="space-y-3">
            {editable && !authed && <ReauthBox />}
            <SourceAccountsEditor initial={accounts} editable={editable} authed={authed} />
          </div>
        ) : (
          <ul className="space-y-1.5 text-[13.5px]">{accounts.map((a) => <li key={a.id}>{a.label.replace(/\d{4,}/g, "••••")} · <span className="ltr">••{a.account.slice(-4)}</span> · {a.currency}</li>)}</ul>
        )}
      </Card>

      <Card title={L("הגשה מול תקציב מאושר · ברמת מערכת", "Submit against an approved budget · system level")} subtitle={L("כשמופעל, כל ספק חייב לשייך דרישת תשלום לפרויקט ולחודש שנפתחו לו, ועד גובה היתרה. אפשר לעקוף לכל ספק בנפרד.", "When on, every supplier must link a payment request to a project & month opened for them, up to the remaining balance. Override per supplier.")}
        actions={<div className="flex items-center gap-2 text-[13px]"><span>{org.budgetControl ? L("מופעל", "On") : L("כבוי", "Off")}</span><ToggleForm action={setBudgetControlAction} on={org.budgetControl} disabled={!editable} label={L("בקרת תקציב", "Budget control")} /></div>} pad={false}>
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <div className="text-[13px] text-ink-2">{L("עקיפה לפי ספק · לחיצה על המצב מחליפה: לפי המערכת → מופעל → כבוי", "Per-supplier override · click the mode to cycle: system → on → off")}</div>
          <div className="flex-1" />
          <form className="flex gap-2"><input name="q" defaultValue={q} className="inp inp-sm w-52" placeholder={L("חיפוש ספק…", "Search supplier…")} /><button className="btn btn-sm">{L("סינון", "Filter")}</button>{q && <Link href="/settings/organization" className="btn btn-ghost btn-sm">{L("ניקוי", "Clear")}</Link>}</form>
        </div>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>{L("ספק", "Supplier")}</th><th>{L("קטגוריה", "Category")}</th><th>{L("תקציבים פתוחים", "Open budgets")}</th><th>{L("מצב", "Mode")}</th></tr></thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/suppliers/${s.id}`} className="font-medium hover:text-accent">{s.name}</Link> <span className="ltr text-[12px] text-ink-3">{s.number}</span></td>
                  <td>{catLabel(s.category, locale)}</td>
                  <td><span className="num">{s.budgets.length}</span></td>
                  <td>
                    {editable ? (
                      <ActionButton action={cycleSupplierBudgetAction} fields={{ id: s.id }} size="sm" variant={s.budgetMode === "system" ? "ghost" : "secondary"}>{modeLabel(s.budgetMode)}</ActionButton>
                    ) : <Pill tone={s.budgetMode === "on" ? "ok" : s.budgetMode === "off" ? "warn" : "neutral"}>{modeLabel(s.budgetMode)}</Pill>}
                  </td>
                </tr>
              ))}
              {!suppliers.length && <tr><td colSpan={4} className="py-6 text-center text-ink-3">{L("לא נמצאו ספקים", "No suppliers found")}{q && <> · <Link className="text-accent" href="/settings/organization">{L("ניקוי סינון", "Clear filter")}</Link></>}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={L("אימות דו־שלבי (MFA) חובה", "Require two-factor (MFA)")} subtitle={L("חובה לכל תפקיד עם הרשאת תשלום או אימות בנק, ולמנהלי מערכת (spec §11)", "Required for every role with pay or bank-verify permission, and for admins (spec §11)")}
        actions={<div className="flex items-center gap-2 text-[13px]"><span>{org.mfaRequired ? L("חובה", "Required") : L("רשות", "Optional")}</span><ToggleForm action={setMfaRequiredAction} on={org.mfaRequired} disabled={!editable || !authed || (!org.mfaRequired && !ctx.user.mfaEnabled)} label="MFA" /></div>}>
        <div className="space-y-2 text-[13px] text-ink-2">
          {editable && !authed && <ReauthBox />}
          {editable && !org.mfaRequired && !ctx.user.mfaEnabled && <div className="text-warn-ink">{L("כדי להפעיל חובה — הפעילו קודם MFA לחשבון שלכם ב", "To require it — first enable MFA on your own account in ")}<Link href="/settings/profile" className="underline">{L("הפרופיל שלי", "My profile")}</Link></div>}
          <div>{L("משתמשים בלי MFA בתפקידים אלה יופנו להגדרה בכניסה הבאה.", "Users in these roles without MFA will be sent to set it up on their next request.")}</div>
        </div>
      </Card>
    </div>
  );
}
