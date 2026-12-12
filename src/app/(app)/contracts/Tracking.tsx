import Link from "next/link";
import { Pager } from "@/components/Pager";
import { dateTime, ago } from "@/lib/format";
import { Pill, Empty, Card, ButtonLink, Kpi } from "@/components/ui";
import { DELIVERY, RECEIVED, deliveryOf, sentAtOf, sorted, type TContract, type Delivery } from "./tracking";

type LFn = (he: string, en: string) => string;
export const TRACK_FILTERS = ["all", "received", "not_received", "opened", "signed"] as const;
type Mail = { id: string; to: string; subject: string; status: string; error: string | null; createdAt: Date };
type Sup = { id: string; name: string; number: string; email: string | null; status: string };

/** Who was sent which contract, whether it reached them, whether they opened it, and whether they signed. */
export function Tracking({ contracts, mails, without, filter, q, page: pageIn = 1, L, locale, edit, roleLabel }: { contracts: TContract[]; mails: Mail[]; without: Sup[]; filter: string; q: string; page?: number; L: LFn; locale: "he" | "en"; edit: boolean; roleLabel: (r: string) => string }) {
  const all = contracts.flatMap((c) => sorted(c).map((s) => ({ c, s, d: deliveryOf(c, s) as Delivery, sent: sentAtOf(c, s) })));
  const count = (f: (d: Delivery) => boolean) => all.filter((r) => f(r.d)).length;
  const match = (d: Delivery) => filter === "received" ? RECEIVED.includes(d) : filter === "not_received" ? !RECEIVED.includes(d) && d !== "cancelled" : filter === "opened" ? d === "opened" : filter === "signed" ? d === "signed" : true;
  const rows = all.filter((r) => match(r.d) && (!q || `${r.c.number} ${r.c.title} ${r.c.supplier.name} ${r.s.name} ${r.s.email ?? ""}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => +(b.sent ?? b.c.createdAt) - +(a.sent ?? a.c.createdAt));
  const PAGE = 50;
  const page = Math.min(pageIn, Math.max(1, Math.ceil(rows.length / PAGE)));
  const pageRows = rows.slice((page - 1) * PAGE, page * PAGE);
  const label = (k: string) => k === "all" ? L("כל הנמענים", "All recipients") : k === "received" ? L("קיבלו את החוזה", "Received") : k === "not_received" ? L("לא קיבלו", "Not received") : k === "opened" ? L("פתחו וטרם חתמו", "Opened, not signed") : L("חתמו", "Signed");
  const n = (k: string) => k === "all" ? all.length : k === "received" ? count((d) => RECEIVED.includes(d)) : k === "not_received" ? count((d) => !RECEIVED.includes(d) && d !== "cancelled") : k === "opened" ? count((d) => d === "opened") : count((d) => d === "signed");
  const href = (k: string) => `/contracts?tab=tracking${k !== "all" ? `&d=${k}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const mailTone = (s: string) => (s === "failed" ? "bad" : s === "sent" ? "ok" : "neutral") as "bad" | "ok" | "neutral";
  const mailLabel = (s: string) => s === "sent" ? L("נשלח", "Sent") : s === "failed" ? L("נכשל", "Failed") : s === "logged" ? L("נרשם בתיבת הדואר היוצא", "Logged to outbox") : L("בתור", "Queued");

  return (
    <div className="space-y-5" data-testid="sign-tracking">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={L("קיבלו חוזה", "Received a contract")} value={n("received")} sub={L(`מתוך ${all.length} נמענים`, `of ${all.length} recipients`)} href={href("received")} />
        <Kpi label={L("לא קיבלו", "Not received")} value={n("not_received")} tone={count((d) => ["failed", "no_email", "not_sent"].includes(d)) ? "bad" : undefined} sub={L("כולל מי שטרם הגיע תורו", "Includes signers waiting their turn")} href={href("not_received")} />
        <Kpi label={L("פתחו וטרם חתמו", "Opened, not signed")} value={n("opened")} tone={n("opened") ? "warn" : undefined} sub={L("כדאי לשלוח תזכורת", "Worth a reminder")} href={href("opened")} />
        <Kpi label={L("חתמו", "Signed")} value={n("signed")} tone="ok" sub={L("חתימות שהושלמו", "Completed signatures")} href={href("signed")} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TRACK_FILTERS.map((k) => <Link key={k} href={href(k)} className="chip" aria-current={filter === k ? "page" : undefined}>{label(k)}<span className="n num">{n(k)}</span></Link>)}
        <form className="ms-auto" action="/contracts">
          <input type="hidden" name="tab" value="tracking" />
          {filter !== "all" && <input type="hidden" name="d" value={filter} />}
          <input name="q" defaultValue={q} className="inp w-64" placeholder={L("חיפוש לפי נמען, אימייל, ספק או חוזה", "Search recipient, email, supplier or contract")} />
        </form>
      </div>

      <div className="card">
        {rows.length === 0 ? <Empty title={L("אין נמענים שתואמים לסינון", "No recipients match")} body={label(filter)} action={<ButtonLink href="/contracts?tab=tracking" size="sm">{L("ניקוי סינון", "Clear filters")}</ButtonLink>} /> : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr>
                <th>{L("נמען", "Recipient")}</th><th>{L("חוזה", "Contract")}</th><th>{L("מצב", "Status")}</th>
                <th>{L("נשלח", "Sent")}</th><th>{L("נפתח", "Opened")}</th><th>{L("נחתם", "Signed")}</th><th>{L("תזכורות", "Reminders")}</th>
              </tr></thead>
              <tbody>
                {pageRows.map(({ c, s, d, sent }) => (
                  <tr key={s.id} data-track={s.id} data-delivery={d}>
                    <td>
                      <div className="font-medium">{s.name} <span className="text-[12px] font-normal text-ink-3">· {roleLabel(s.signerRole)}</span></div>
                      <div className="ltr text-[12px] text-ink-3">{s.email || "—"}</div>
                    </td>
                    <td>
                      <Link href={`/contracts/${c.id}`} className="block hover:text-accent">
                        <div><span className="ltr num">{c.number}</span> · {c.supplier.name}</div>
                        <div className="text-[12px] text-ink-3">{c.title}</div>
                      </Link>
                    </td>
                    <td><Pill tone={DELIVERY[d].tone}>{locale === "en" ? DELIVERY[d].en : DELIVERY[d].he}</Pill>{d === "failed" && s.emailError && <div className="mt-1 max-w-[220px] truncate text-[11.5px] text-bad-ink" title={s.emailError}>{s.emailError}</div>}</td>
                    <td className="text-[13px]">{sent && !["not_sent", "no_email", "failed", "waiting"].includes(d) ? <><span className="num">{dateTime(sent)}</span><div className="text-[12px] text-ink-3">{ago(sent, locale)}</div></> : "—"}</td>
                    <td className="num text-[13px]">{s.viewedAt ? dateTime(s.viewedAt) : "—"}</td>
                    <td className="num text-[13px]">{s.signedAt ? dateTime(s.signedAt) : "—"}</td>
                    <td className="text-[13px]">{s.reminders ? <><span className="num">{s.reminders}</span>{s.remindedAt && <span className="text-[12px] text-ink-3"> · {ago(s.remindedAt, locale)}</span>}</> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={rows.length} size={PAGE} href={(n) => `${href(filter)}&page=${n}`} prev={L("הקודם", "Previous")} next={L("הבא", "Next")} />
          </div>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={L("ספקים שלא קיבלו חוזה", "Suppliers that were never sent a contract")} subtitle={L("ספקים פעילים או בתהליך קליטה, בלי אף חוזה במערכת", "Active or onboarding suppliers with no contract on file")} pad={false}>
          {without.length === 0 ? <div className="px-5 py-4 text-[13px] text-ink-3">{L("לכל הספקים נשלח חוזה", "Every supplier has been sent a contract")}</div> : (
            <ul className="max-h-[420px] divide-y divide-[var(--line)] overflow-y-auto" data-testid="no-contract">
              {without.slice(0, 100).map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <Link href={`/suppliers/${s.id}`} className="font-medium hover:text-accent">{s.name}</Link> <span className="ltr num text-[12px] text-ink-3">{s.number}</span>
                    <div className="ltr truncate text-[12px] text-ink-3">{s.email || L("אין אימייל", "no email")}</div>
                  </div>
                  {edit && <ButtonLink href={`/contracts?tab=tracking&new=${s.id}`} size="sm">{L("שליחת חוזה", "Send contract")}</ButtonLink>}
                </li>
              ))}
            </ul>
          )}
          {without.length > 100 && <div className="border-t border-line px-5 py-2.5 text-[12.5px] text-ink-3">{L(`ועוד ${without.length - 100} ספקים — חפשו ספק כדי לשלוח לו חוזה`, `and ${without.length - 100} more — search for a supplier to send one`)}</div>}
        </Card>
        <Card title={L("יומן מיילים של חוזים", "Contract email log")} subtitle={L("100 ההודעות האחרונות: בקשות חתימה, תזכורות ועותקים חתומים", "Last 100 messages: signing requests, reminders and signed copies")} pad={false}>
          {mails.length === 0 ? <div className="px-5 py-4 text-[13px] text-ink-3">{L("עדיין לא נשלחו מיילים", "No emails yet")}</div> : (
            <ul className="max-h-[420px] divide-y divide-[var(--line)] overflow-y-auto" data-testid="mail-log">
              {mails.map((m) => (
                <li key={m.id} className="px-5 py-2.5 text-[13px]">
                  <div className="flex items-center gap-2"><span className="ltr min-w-0 flex-1 truncate font-medium">{m.to}</span><Pill tone={mailTone(m.status)}>{mailLabel(m.status)}</Pill></div>
                  <div className="truncate text-[12px] text-ink-3">{m.subject}</div>
                  <div className="text-[12px] text-ink-3"><span className="num">{dateTime(m.createdAt)}</span>{m.error && <span className="text-bad-ink"> · {m.error.slice(0, 90)}</span>}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
