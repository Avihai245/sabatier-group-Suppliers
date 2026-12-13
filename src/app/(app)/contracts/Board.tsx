import Link from "next/link";
import { ago, date } from "@/lib/format";
import { clsx, Pill, ButtonLink } from "@/components/ui";
import { RemindButton, ResendButton } from "./[id]/ContractActions";
import { COLUMNS, STAGES, DELIVERY, stageOf, currentOf, deliveryOf, sentAtOf, sorted, type TContract } from "./tracking";

type LFn = (he: string, en: string) => string;
/** Cards rendered per column (newest first); the count stays exact and the rest are in the contracts list. */
const CAP = 40;
const TONE = { ok: "bg-ok", bad: "bg-bad", warn: "bg-warn", info: "bg-accent", neutral: "bg-[var(--ink-3)]" } as const;

/** Kanban board of every contract by who holds it now. Columns are derived from real signing events. */
export function Board({ contracts, L, locale, edit, userId, canSign }: { contracts: TContract[]; L: LFn; locale: "he" | "en"; edit: boolean; userId: string; canSign: boolean }) {
  const cols = COLUMNS.map((col) => ({ ...col, items: contracts.filter((c) => col.stages.includes(stageOf(c))).sort((a, b) => +(b.sentAt ?? b.createdAt) - +(a.sentAt ?? a.createdAt)) }));
  const stageMeta = (c: TContract) => STAGES.find((s) => s.key === stageOf(c))!;
  return (
    <div className="pb-2" data-testid="sign-board">
      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
        {cols.map((col) => (
          <section key={col.key} data-col={col.key} className="flex min-w-0 flex-col rounded-xl border border-line bg-fill/40">
            <header className="flex items-start gap-2 border-b border-line px-3 py-2.5">
              <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", TONE[col.tone])} />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium">{locale === "en" ? col.en : col.he}</div>
                <div className="text-[11.5px] text-ink-3">{locale === "en" ? col.hintEn : col.hintHe}</div>
              </div>
              <span className="num rounded-md bg-fill px-1.5 py-0.5 text-[12px] text-ink-2" data-col-count>{col.items.length}</span>
            </header>
            <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto p-2">
              {col.items.length === 0 && <div className="px-2 py-6 text-center text-[12.5px] text-ink-3">{L("אין חוזים בשלב זה", "Nothing here")}</div>}
              {col.items.slice(0, CAP).map((c) => {
                const sigs = sorted(c);
                const cur = currentOf(c);
                const d = cur ? deliveryOf(c, cur) : null;
                const sent = cur ? sentAtOf(c, cur) : c.sentAt;
                const mine = !!cur && cur.userId === userId && canSign && cur.signerRole !== "supplier";
                const st = stageMeta(c);
                return (
                  <article key={c.id} data-card={c.number} data-stage={st.key} className="card px-3 py-2.5 text-[13px]">
                    <div className="flex items-center gap-2">
                      <Link href={`/contracts/${c.id}`} className="ltr num text-[12px] text-ink-3 hover:text-accent">{c.number}</Link>
                      <span className="ms-auto inline-flex items-center gap-1" title={`${sigs.filter((s) => s.status === "signed").length}/${sigs.length}`}>
                        {sigs.map((s) => <i key={s.id} className={clsx("dot", s.status === "signed" ? "dot-solid text-ok" : s.status === "declined" ? "dot-cross text-bad" : "dot-hollow text-ink-3")} />)}
                      </span>
                    </div>
                    <Link href={`/contracts/${c.id}`} className="mt-1 block hover:text-accent">
                      <div className="font-medium leading-snug">{c.supplier.name}</div>
                      <div className="truncate text-[12px] text-ink-3">{c.title}</div>
                    </Link>
                    {col.key === "done" && <div className="mt-1.5"><Pill tone={st.key === "signed" ? "ok" : "bad"} shape={st.key === "signed" ? "solid" : "cross"}>{c.status === "expired" ? L("פג תוקף", "Expired") : c.status === "declined" ? L("נדחה / בוטל", "Declined / cancelled") : locale === "en" ? st.en : st.he}</Pill></div>}
                    {cur && (
                      <div className="mt-2 border-t border-line pt-2 text-[12px] text-ink-2">
                        <div className="truncate">{L("אצל", "With")}: <span className="text-ink">{cur.name}</span></div>
                        <div className="ltr truncate text-ink-3">{cur.email || "—"}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {d && <Pill tone={DELIVERY[d].tone}>{locale === "en" ? DELIVERY[d].en : DELIVERY[d].he}</Pill>}
                          {sent && <span className="text-ink-3">{ago(sent, locale)}</span>}
                          {cur.reminders > 0 && <span className="text-ink-3">· {L(`${cur.reminders} תזכורות`, `${cur.reminders} reminders`)}</span>}
                        </div>
                      </div>
                    )}
                    {!cur && c.validTo && <div className="mt-2 border-t border-line pt-2 text-[12px] text-ink-3">{c.status === "declined" ? sigs.find((s) => s.declineReason)?.declineReason?.slice(0, 80) ?? L("בוטל", "Cancelled") : <>{L("בתוקף עד", "Valid to")} <span className="num">{date(c.validTo)}</span></>}</div>}
                    {(mine || (edit && (cur || c.status === "declined"))) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {mine && <ButtonLink href={`/contracts/${c.id}/sign`} size="sm" variant="primary">{L("חתימה", "Sign")}</ButtonLink>}
                        {edit && cur && !mine && d !== "no_email" && <RemindButton contractId={c.id} label={L("תזכורת", "Remind")} size="sm" />}
                        {edit && (c.status === "declined" || d === "failed" || d === "not_sent") && <ResendButton contractId={c.id} size="sm" label={L("שליחת גרסה חדשה", "Send a new version")} confirm={L("לשלוח גרסה חדשה עם קישורים חדשים לכל החותמים? הקישורים הקודמים יפסיקו לעבוד.", "Send a new version with new links to every signer? Previous links will stop working.")} />}
                      </div>
                    )}
                  </article>
                );
              })}
              {col.items.length > CAP && <Link href="/contracts" className="px-2 py-2 text-center text-[12.5px] text-ink-3 hover:text-accent">{L(`ועוד ${col.items.length - CAP} — לרשימת החוזים`, `${col.items.length - CAP} more — open the contracts list`)}</Link>}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
