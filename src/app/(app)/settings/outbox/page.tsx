import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { PageHeader, Denied, Card, Pill, Empty } from "@/components/ui";
import { dateTime, ago } from "@/lib/format";
import { mayViewSettings } from "../_shared/guard";

const PAGE = 40;

export default async function Outbox({ searchParams }: { searchParams: Promise<{ to?: string; kind?: string; id?: string; page?: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  // messages can carry one-time codes and personal links (always, when no SMTP server is configured): administrators only
  if (!mayViewSettings(ctx) || ctx.realRole !== "admin" || ctx.role !== "admin") return <Denied screen={L("הגדרות מערכת", "Settings")} locale={locale} />;
  const sp = await searchParams;
  const to = (sp.to ?? "").trim(), kind = sp.kind ?? "", page = Math.max(1, Number(sp.page) || 1);
  const where = { organizationId: ctx.org.id, ...(to ? { to: { contains: to } } : {}), ...(kind ? { kind } : {}) };
  const [rows, total, kinds, sel] = await Promise.all([
    db.emailOutbox.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, to: true, subject: true, kind: true, status: true, createdAt: true, error: true } }),
    db.emailOutbox.count({ where }),
    db.emailOutbox.groupBy({ by: ["kind"], where: { organizationId: ctx.org.id }, _count: true }),
    sp.id ? db.emailOutbox.findFirst({ where: { id: sp.id, organizationId: ctx.org.id } }) : null,
  ]);
  const qs = (o: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const all = { to, kind, page: page > 1 ? page : undefined, ...o };
    for (const [k, v] of Object.entries(all)) if (v !== undefined && v !== "") p.set(k, String(v));
    return `/settings/outbox?${p.toString()}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const tone = (s: string) => (s === "sent" ? "ok" : s === "failed" ? "bad" : s === "logged" ? "info" : "neutral") as "ok" | "bad" | "info" | "neutral";
  return (
    <div className="space-y-5">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("תיבת דואר יוצא", "Email outbox")}
        subtitle={process.env.SMTP_HOST ? L("SMTP מוגדר — מיילים נשלחים ונשמרים כאן לתיעוד", "SMTP is configured — emails are sent and kept here for reference") : L("מצב הדגמה: אין SMTP — כל מייל (כולל קודי אימות וקישורים) נשמר כאן במקום להישלח", "Demo mode: no SMTP — every email (including OTP codes and links) is stored here instead of being sent")} />
      <form className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="lbl">{L("נמען", "Recipient")}</span><input name="to" defaultValue={to} className="inp inp-sm ltr w-64" placeholder="name@example.com" /></label>
        <label className="block"><span className="lbl">{L("סוג", "Kind")}</span>
          <select name="kind" defaultValue={kind} className="sel inp-sm"><option value="">{L("הכל", "All")}</option>{kinds.map((k) => <option key={k.kind ?? ""} value={k.kind ?? ""}>{k.kind ?? "—"} ({k._count})</option>)}</select>
        </label>
        <button className="btn btn-sm">{L("סינון", "Filter")}</button>
        {(to || kind) && <Link href="/settings/outbox" className="btn btn-ghost btn-sm">{L("ניקוי", "Clear")}</Link>}
        <div className="flex-1" />
        <span className="text-[12.5px] text-ink-3">{total} {L("הודעות", "messages")}</span>
      </form>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card pad={false}>
          {rows.length === 0 ? (
            <Empty title={to || kind ? L("אין הודעות התואמות לסינון", "No messages match the filter") : L("עוד לא נשלחו מיילים", "No emails yet")} body={to || kind ? `${to} ${kind}` : undefined} action={to || kind ? <Link href="/settings/outbox" className="btn btn-sm">{L("ניקוי סינון", "Clear filter")}</Link> : undefined} />
          ) : (
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>{L("נמען", "To")}</th><th>{L("נושא", "Subject")}</th><th>{L("סוג", "Kind")}</th><th>{L("סטטוס", "Status")}</th><th>{L("זמן", "Time")}</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={r.id === sel?.id ? "sel-row" : undefined}>
                      <td><Link href={qs({ id: r.id })} className="ltr hover:text-accent" scroll={false}>{r.to}</Link></td>
                      <td className="max-w-[280px]"><Link href={qs({ id: r.id })} className="block truncate hover:text-accent" scroll={false}>{r.subject}</Link></td>
                      <td><span className="ltr text-[12px] text-ink-3">{r.kind ?? "—"}</span></td>
                      <td><Pill tone={tone(r.status)}>{r.status}</Pill></td>
                      <td className="whitespace-nowrap text-[12.5px] text-ink-2" title={dateTime(r.createdAt)}>{ago(r.createdAt, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px]">
              {page > 1 ? <Link className="btn btn-ghost btn-sm" href={qs({ page: page - 1, id: undefined })}>{L("הקודם", "Previous")}</Link> : <span />}
              <span className="text-ink-3">{page} / {pages}</span>
              {page < pages ? <Link className="btn btn-ghost btn-sm" href={qs({ page: page + 1, id: undefined })}>{L("הבא", "Next")}</Link> : <span />}
            </div>
          )}
        </Card>
        <Card title={sel ? sel.subject : L("תצוגת הודעה", "Message preview")} subtitle={sel ? <span className="ltr">{sel.to} · {dateTime(sel.createdAt)} · {sel.kind}</span> : L("בחרו הודעה מהרשימה", "Pick a message from the list")} pad={false}>
          {sel ? (
            <>
              {sel.error && <div className="notice notice-bad m-4">{sel.error}</div>}
              <iframe title="email" sandbox="" srcDoc={sel.html} className="block h-[620px] w-full rounded-b-[inherit] border-0 bg-canvas" />
            </>
          ) : <div className="px-5 py-16 text-center text-[13px] text-ink-3">{L("ההודעה תוצג כאן כפי שהנמען רואה אותה", "The message renders here as the recipient sees it")}</div>}
        </Card>
      </div>
    </div>
  );
}
