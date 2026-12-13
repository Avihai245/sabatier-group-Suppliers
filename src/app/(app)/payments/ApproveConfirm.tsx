"use client";
// Approving with eyes open: a request that carries warnings or open exceptions is approved only after a dialog that
// lists them, and a bulk approval always confirms the count, the sum and how many carry warnings.
import { useI18n } from "@/i18n/client";
import { ActionForm, SubmitButton, ModalButton } from "@/components/ui/client";
import { bulkApproveAction, decideAction } from "./actions";

export type Warn = { text: string; block?: boolean; href?: string };

const ils = (n: number) => "₪" + Math.round(n).toLocaleString("en-US");
const SYM: Record<string, string> = { ILS: "₪", USD: "$", EUR: "€" };

/** The sum as the requests are written: "₪12,400", "$8,600 (≈₪31,562)", or "₪5,000 + $8,600 (≈₪36,562)" when mixed. */
function sumLabel(items: { amountIls: number; total?: number; currency?: string }[]) {
  const byCur = new Map<string, number>();
  for (const x of items) { const c = x.currency ?? "ILS"; byCur.set(c, (byCur.get(c) ?? 0) + (x.currency ? x.total ?? 0 : x.amountIls)); }
  const ilsTotal = items.reduce((a, x) => a + x.amountIls, 0);
  if (byCur.size <= 1 && (byCur.has("ILS") || !byCur.size)) return ils(ilsTotal);
  const parts = [...byCur.entries()].sort(([a], [b]) => (a === "ILS" ? -1 : b === "ILS" ? 1 : a.localeCompare(b)))
    .map(([c, v]) => (SYM[c] ?? `${c} `) + Math.round(v).toLocaleString("en-US"));
  return `${parts.join(" + ")} (≈${ils(ilsTotal)})`;
}

function WarnList({ items }: { items: Warn[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((w, i) => (
        <li key={i} className="flex items-start gap-2 text-[13px] text-warn-ink">
          <span className={`mt-[7px] dot ${w.block ? "dot-cross text-bad" : "dot-hollow text-warn"}`} />
          {w.href ? <a href={w.href} className="underline underline-offset-2">{w.text}</a> : <span>{w.text}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Single approve. Without warnings it posts at once; with warnings it opens a confirm dialog listing them. */
export function ApproveButton({ id, number, warnings, disabled, size, className, label }: { id: string; number: string; warnings: Warn[]; disabled?: boolean; size?: "sm" | "lg"; className?: string; label?: string }) {
  const { L } = useI18n();
  const text = label ?? L("אישור", "Approve");
  if (!warnings.length || disabled) {
    return (
      <ActionForm action={decideAction} className="inline">
        <input type="hidden" name="id" value={id} /><input type="hidden" name="decision" value="approved" />
        <SubmitButton size={size} variant="ok" className={className} disabled={disabled}>{text}</SubmitButton>
      </ActionForm>
    );
  }
  return (
    <ModalButton label={text} title={L(`לאשר את ${number} למרות האזהרות?`, `Approve ${number} despite the warnings?`)} variant="ok" size={size} className={className}>
      {(close) => (
        <ActionForm action={decideAction} onDone={close} className="space-y-3">
          <input type="hidden" name="id" value={id} /><input type="hidden" name="decision" value="approved" />
          <p className="text-[13px] text-ink-2">{warnings.length === 1 ? L("לדרישה יש אזהרה אחת שכדאי לבדוק לפני האישור:", "This request has a warning to check before approving:") : L(`לדרישה יש ${warnings.length} אזהרות שכדאי לבדוק לפני האישור:`, `This request has ${warnings.length} warnings to check before approving:`)}</p>
          <WarnList items={warnings} />
          <label className="block"><span className="lbl">{L("הערה לאישור (רשות)", "Approval note (optional)")}</span><textarea name="comment" className="txt" rows={2} /></label>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button>
            <SubmitButton variant="ok">{L("אישור בכל זאת", "Approve anyway")}</SubmitButton>
          </div>
        </ActionForm>
      )}
    </ModalButton>
  );
}

/** Bulk approve — always confirmed: "Approve N requests · ₪X? (K with warnings)". */
export function BulkApproveButton({ items, onDone, size = "sm" }: { items: { id: string; number: string; amountIls: number; total?: number; currency?: string; warnings: Warn[] }[]; onDone?: () => void; size?: "sm" | "lg" }) {
  const { L } = useI18n();
  const n = items.length;
  // an LTR island keeps "$8,600 (≈₪31,562)" in order inside the Hebrew sentence
  const sum = <bdi dir="ltr" className="num">{sumLabel(items)}</bdi>;
  const warned = items.filter((x) => x.warnings.length);
  const k = warned.length;
  const label = n === 1 ? L("אישור דרישה אחת", "Approve 1 request") : L(`אישור ${n} דרישות`, `Approve ${n} requests`);
  const question = <>{n === 1 ? L("לאשר דרישה אחת · ", "Approve 1 request · ") : L(`לאשר ${n} דרישות · `, `Approve ${n} requests · `)}{sum}?</>;
  return (
    <ModalButton label={label} title={question} variant="ok" size={size} disabled={!n}>
      {(close) => (
        <ActionForm action={bulkApproveAction} onDone={() => { close(); onDone?.(); }} className="space-y-3">
          <input type="hidden" name="ids" value={items.map((x) => x.id).join(",")} />
          <p className="text-[13.5px] text-ink">
            {question}{" "}
            <span className={k ? "font-medium text-warn-ink" : "text-ink-3"}>({k === 0 ? L("ללא אזהרות", "no warnings") : k === 1 ? L("אחת עם אזהרות", "1 with warnings") : L(`${k} עם אזהרות`, `${k} with warnings`)})</span>
          </p>
          {k > 0 && (
            <div className="max-h-[40vh] space-y-3 overflow-y-auto rounded-lg border border-line p-3">
              {warned.map((x) => (
                <div key={x.id}><div className="ltr mb-1 text-[12.5px] font-medium text-ink">{x.number}</div><WarnList items={x.warnings} /></div>
              ))}
            </div>
          )}
          <div className="text-[12px] text-ink-3">{L("כל דרישה נבדקת שוב בשרת; דרישה שאינה בסמכותך או שנחסמה בבדיקה תדולג.", "Each request is re-checked on the server; one that isn't yours or is blocked by a check is skipped.")}</div>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" className="btn" onClick={close}>{L("חזרה", "Back")}</button>
            <SubmitButton variant="ok">{n === 1 ? L("אישור הדרישה", "Approve the request") : L(`אישור ${n} דרישות`, `Approve ${n} requests`)}</SubmitButton>
          </div>
        </ActionForm>
      )}
    </ModalButton>
  );
}
