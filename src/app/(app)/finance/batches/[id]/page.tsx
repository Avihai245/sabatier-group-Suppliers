import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canView, canEdit, can, sees } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { money, date, dateTime } from "@/lib/format";
import { PageHeader, Card, Pill, Denied, Empty, Notice } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { maskAccount, isoMasked, pullPendingBankFromBatches } from "@/lib/payops";
import { loadBatchFull, bankLines } from "../data";
import { masavConfigured } from "@/lib/bankfiles";
import { BatchSettings, BatchPayButton, ExportFileLink, FilePreviewButton, type PreviewRow } from "./BatchClient";
import { removeFromBatchAction, cancelBatchAction } from "../actions";

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "finance")) return <Denied screen={L("אצוות תשלום", "Payment batch")} locale={locale} />;
  const { id } = await params;
  const pulled = await pullPendingBankFromBatches(ctx.org.id);
  const full = await loadBatchFull(ctx, id);
  if (!full) notFound();
  const { b, source, accounts } = full;
  const rate = ctx.org.usdRate;
  const pays = b.payments.filter((p) => p.status !== "failed" || b.status === "paid");
  const live = b.payments.filter((p) => p.status !== "failed");
  const ils = live.filter((p) => p.currency !== "USD").reduce((a, p) => a + p.amount, 0);
  const usd = live.filter((p) => p.currency === "USD").reduce((a, p) => a + p.amount, 0);
  const editable = ["draft", "exported"].includes(b.status) && canEdit(ctx, "finance") && can(ctx, "batch");
  const canPay = canEdit(ctx, "finance") && (can(ctx, "pay") || ctx.realRole === "admin");
  const planned = b.payments.filter((p) => p.status === "planned");

  // pre-execution checks
  const notVerified = planned.filter((p) => !p.request.supplier.bankAccounts.some((x) => x.status === "active") || p.request.supplier.bankAccounts.some((x) => x.status === "pending"));
  const keys = planned.map((p) => `${p.request.supplierId}|${p.request.invoiceNumber}`);
  const dups = planned.filter((p, i) => keys.indexOf(`${p.request.supplierId}|${p.request.invoiceNumber}`) !== i);
  const notFinance = planned.filter((p) => p.request.steps.some((s) => ["finance", "cfo", "ceo"].includes(s.kind) && s.decision !== "approved") || !p.request.steps.some((s) => s.kind === "finance" && s.decision === "approved"));
  const whSuppliers = new Set(planned.filter((p) => p.request.supplier.withholdingRate > 0).map((p) => p.request.supplierId));
  const whMissing = planned.filter((p) => p.request.supplier.withholdingRate > 0 && !(p.request.withholding > 0));
  const mineApproved = planned.filter((p) => p.request.steps.some((s) => s.decidedById === ctx.user.id && s.decision === "approved"));
  const checks = [
    { ok: notVerified.length === 0, label: L("כל החשבונות מאומתים", "All accounts verified"), note: notVerified.map((p) => p.request.number).join(", ") },
    { ok: dups.length === 0, label: L("אין חשבוניות כפולות באצווה", "No duplicate invoices in the batch"), note: dups.map((p) => p.request.number).join(", ") },
    { ok: notFinance.length === 0, label: L("כל הדרישות אושרו כספית", "All requests finance-approved"), note: notFinance.map((p) => p.request.number).join(", ") },
    { ok: whMissing.length === 0, label: L(`ניכוי במקור חושב ל־${whSuppliers.size} ספקים`, `Withholding computed for ${whSuppliers.size} suppliers`), note: whMissing.map((p) => p.request.number).join(", ") },
  ];
  const allOk = checks.every((c) => c.ok);
  const statusMeta: Record<string, [string, string, "info" | "ok" | "neutral" | "warn"]> = { draft: ["טיוטה", "Draft", "neutral"], exported: ["קובץ יוצא", "File exported", "info"], paid: ["שולמה", "Paid", "ok"], cancelled: ["בוטלה", "Cancelled", "neutral"] };
  const sm = statusMeta[b.status] ?? [b.status, b.status, "neutral"];
  const showBank = sees(ctx, "bank");
  const open = ["draft", "exported"].includes(b.status);
  const mayExport = open && can(ctx, "batch");
  // readable preview of each bank file: payee, bank, branch, account, amount
  const preview = (cur: "ILS" | "USD"): PreviewRow[] => bankLines(full, cur).map((l) => ({
    payee: l.holder || l.supplierName, bank: [l.bankName, l.bankCode && `(${l.bankCode})`, l.swift].filter(Boolean).join(" "), branch: l.branch ?? "—",
    account: showBank ? l.iban || l.account : maskAccount(l.iban || l.account), amount: money(l.amount, l.currency, { decimals: true }),
  }));
  const ilsRows = mayExport && ils > 0 ? preview("ILS") : [];
  const usdRows = mayExport && usd > 0 ? preview("USD") : [];

  return (
    <div className="space-y-5">
      <PageHeader back={{ href: "/finance/batches", label: L("אצוות תשלום", "Payment batches") }}
        kicker={<span className="flex items-center gap-2"><span className="ltr">{b.number}</span><Pill tone={sm[2]} shape={b.status === "paid" ? "solid" : "hollow"}>{L(sm[0], sm[1])}</Pill></span>}
        title={b.name}
        subtitle={<><span className="num">{live.length}</span> {L("העברות", "transfers")} · <span className="num">{money(ils)}</span>{usd > 0 && <> · <span className="num">{money(usd, "USD")}</span></>} · {L("ביצוע", "execution")} <span className="num">{date(b.executeDate)}</span>{b.exportedAt && <> · {L("יוצא", "exported")} {dateTime(b.exportedAt)}</>}{b.paidAt && <> · {L("שולם", "paid")} {date(b.paidAt)}</>}</>}
        actions={<>
          {mayExport && ils > 0 && <ExportFileLink href={`/finance/batches/${b.id}/file?type=masav`}>{L("ייצוא קובץ מס״ב", "Export MASAV file")}</ExportFileLink>}
          {mayExport && usd > 0 && <ExportFileLink href={`/finance/batches/${b.id}/file?type=swift`}>{L("ייצוא SWIFT MT103", "Export SWIFT MT103")}</ExportFileLink>}
          {["draft", "exported"].includes(b.status) && canPay && planned.length > 0 && (mineApproved.length === planned.length
            ? <span className="err">{L("הפרדת סמכויות: אישרת את כל הדרישות באצווה", "Segregation of duties: you approved every request in this batch")}</span>
            : <BatchPayButton id={b.id} title={b.number} sum={[ils ? money(ils) : "", usd ? money(usd, "USD") : ""].filter(Boolean).join(" · ")} count={planned.length} />)}
        </>}
      />
      {!masavConfigured() && open && ils > 0 && (ctx.realRole === "admin"
        ? <Notice tone="warn" title={L("קודי מס״ב לא הוגדרו", "MASAV codes are not configured")}>{L("קובץ מס״ב ייווצר עם קוד מוסד זמני שנגזר מח.פ החברה — מתאים לבדיקת מבנה בלבד, הבנק לא יקבל אותו. יש להגדיר MASAV_INSTITUTE_CODE ו־MASAV_SENDING_INSTITUTE לפי הקודים שקיבלתם ממס״ב.", "The MASAV file will use a placeholder institute code derived from the company ID — good for a format check only, the bank will not accept it. Set MASAV_INSTITUTE_CODE and MASAV_SENDING_INSTITUTE to the codes MASAV assigned you.")}</Notice>
        : <Notice tone="warn">{L("קובץ לבדיקה בלבד — הבנק לא יקבל אותו. פנו למנהל המערכת.", "Test file only — the bank will not accept it. Contact your system administrator.")}</Notice>)}
      {b.status === "exported" && (
        <Notice tone="info" title={L("הקובץ יוצא · השלב הבא", "File exported · next step")}>
          {L("העלו את הקובץ באתר הבנק ואשרו את ההעברה שם. לאחר שהבנק ביצע אותה, לחצו כאן על ״סימון האצווה כשולמה״ והזינו את אסמכתת הבנק — הספקים יקבלו הודעת תשלום.", "Upload the file on your bank's website and approve the transfer there. Once the bank has executed it, click \"Mark batch paid\" here and enter the bank reference — suppliers get a payment notice.")}
        </Notice>
      )}
      {pulled.length > 0 && <Notice tone="warn" title={L("דרישות הוצאו מאצוות תשלום", "Requests removed from batches")}>{L(`שינוי חשבון בנק ממתין לאימות: ${pulled.join(", ")} הוצאו וסומנו בדגל.`, `Bank change pending verification: ${pulled.join(", ")} were removed and flagged.`)}</Notice>}
      {mineApproved.length > 0 && mineApproved.length < planned.length && ["draft", "exported"].includes(b.status) && <Notice tone="warn">{L(`הפרדת סמכויות: ${mineApproved.map((p) => p.request.number).join(", ")} אושרו על ידך ולא יסומנו כשולמו בסימון האצווה.`, `Segregation of duties: ${mineApproved.map((p) => p.request.number).join(", ")} were approved by you and won't be marked paid.`)}</Notice>}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={L("הגדרות ביצוע", "Execution settings")}>
          <BatchSettings id={b.id} name={b.name} executeDate={b.executeDate.toISOString().slice(0, 10)} sourceAccount={b.sourceAccount ?? ""} accounts={accounts.map((a) => ({ v: a.id, l: isoMasked(showBank ? a.label : a.label.replace(/\d{4,}/g, (m) => maskAccount(m))) }))} editable={editable && b.status === "draft"} />
          {b.status === "exported" && editable && <div className="mt-2 text-[12px] text-ink-3">{L("הקובץ יוצא — הסרת דרישה תחזיר את האצווה לטיוטה.", "File exported — removing a request returns the batch to draft.")}</div>}
          {editable && <div className="mt-4 border-t border-line pt-3"><ActionButton action={cancelBatchAction} fields={{ id: b.id }} variant="ghost" size="sm" confirm={L("לבטל את האצווה? כל הדרישות יחזרו ל״מוכן לתשלום״.", "Cancel this batch? All requests go back to \"Ready to pay\".")}>{L("ביטול האצווה", "Cancel batch")}</ActionButton></div>}
        </Card>
        <Card title={L("סיכום לביצוע", "Execution summary")}>
          <dl className="kv">
            <div className="contents"><dt>{L("העברות בשקלים", "ILS transfers")}</dt><dd className="num">{money(ils, "ILS", { decimals: true })} · {live.filter((p) => p.currency !== "USD").length}</dd></div>
            <div className="contents"><dt>{L("העברות בדולר", "USD transfers")}</dt><dd className="num">{money(usd, "USD", { decimals: true })} · {live.filter((p) => p.currency === "USD").length}</dd></div>
            <div className="contents"><dt>{L("מספר העברות", "Transfers")}</dt><dd className="num">{live.length}</dd></div>
            <div className="contents"><dt>{L("שער המרה", "FX rate")}</dt><dd className="num">{rate} ₪/$ · ≈ {money(ils + usd * rate)}</dd></div>
            <div className="contents"><dt>{L("חשבון מקור", "Source account")}</dt><dd>{source ? isoMasked(showBank ? source.label : source.label.replace(/\d{4,}/g, (m) => maskAccount(m))) : "—"}</dd></div>
          </dl>
          <div className="mt-3 text-[12px] text-ink-3">{L("שקלים ודולרים מיוצאים לשני קבצים — מס״ב להעברות מקומיות, SWIFT MT103 לחו״ל.", "ILS and USD export to two files — MASAV for domestic transfers, SWIFT MT103 abroad.")}</div>
          {(ilsRows.length > 0 || usdRows.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {ilsRows.length > 0 && <FilePreviewButton label={L("תצוגה מקדימה · מס״ב", "Preview · MASAV")} title={L(`מה יישלח לבנק · קובץ מס״ב · ${b.number}`, `What goes to the bank · MASAV file · ${b.number}`)} rows={ilsRows} total={money(ilsRows.length ? bankLines(full, "ILS").reduce((a, l) => a + l.amount, 0) : 0, "ILS", { decimals: true })}
                note={L("העברות בשקלים שייכללו בקובץ, לפי פרטי הבנק המאומתים של כל ספק.", "ILS transfers in the file, using each supplier's verified bank details.")} />}
              {usdRows.length > 0 && <FilePreviewButton label={L("תצוגה מקדימה · SWIFT", "Preview · SWIFT")} title={L(`מה יישלח לבנק · SWIFT · ${b.number}`, `What goes to the bank · SWIFT · ${b.number}`)} rows={usdRows} total={money(bankLines(full, "USD").reduce((a, l) => a + l.amount, 0), "USD", { decimals: true })}
                note={L("העברות בדולרים (MT103) לספקים בחו״ל.", "USD transfers (MT103) to foreign suppliers.")} />}
            </div>
          )}
        </Card>
        <Card title={L("בדיקות לפני ביצוע", "Pre-execution checks")} subtitle={allOk ? L("הכל תקין", "All clear") : L("יש לטפל לפני ביצוע", "Fix before execution")}>
          <ul className="space-y-2.5">
            {checks.map((c, i) => (
              <li key={i} className="flex items-start gap-2 text-[13.5px]">
                <span className={`mt-[7px] dot ${c.ok ? "dot-solid text-ok" : "dot-cross text-bad"}`} />
                <div><div>{c.label}</div>{!c.ok && c.note && <div className="text-[12px] text-bad-ink ltr">{c.note}</div>}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title={L("העברות באצווה", "Transfers in batch")} pad={false}>
        {pays.length === 0 ? <Empty title={L("האצווה ריקה", "The batch is empty")} body={L("הוסיפו דרישות מתור ״מוכן לתשלום״ במסך ביצוע תשלומים.", "Add requests from the \"Ready to pay\" queue in finance.")} /> : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>{L("דרישה", "Request")}</th><th>{L("ספק", "Supplier")}</th><th>{L("חשבונית", "Invoice")}</th><th className="text-end">{L("סכום", "Amount")}</th><th>{L("חשבון יעד", "Target account")}</th><th>{L("מועד", "Due")}</th><th>{L("מצב", "State")}</th><th /></tr></thead>
              <tbody>
                {pays.map((p) => {
                  const a = p.request.supplier.bankAccounts.find((x) => x.status === "active");
                  const pending = p.status === "planned" && p.request.supplier.bankAccounts.some((x) => x.status === "pending");
                  return (
                    <tr key={p.id}>
                      <td><Link href={`/payments/${p.requestId}`} className="ltr num text-[12.5px] hover:text-accent">{p.request.number}</Link></td>
                      <td className="font-medium">{p.request.supplier.name}</td>
                      <td className="ltr num">{p.request.invoiceNumber}</td>
                      <td className="num text-end">{money(p.amount, p.currency, { decimals: true })}{p.currency === "USD" && p.rate && <div className="text-[11.5px] text-ink-3">@{p.rate}</div>}</td>
                      <td className="text-[12.5px] text-ink-2">{a ? <><span>{a.bankName}</span> · <span className="ltr" dir="ltr">{a.swift ? `${a.swift} · ` : ""}{a.bankCode ?? ""}{a.branch ? `-${a.branch}` : ""}-{showBank ? a.iban || a.accountNumber : maskAccount(a.iban || a.accountNumber)}</span></> : <span className="text-bad-ink">{L("אין חשבון מאומת", "No verified account")}</span>}{pending && <div className="text-bad-ink">{L("שינוי בנק ממתין", "Bank change pending")}</div>}</td>
                      <td className="num text-ink-2">{date(p.request.dueDate)}</td>
                      <td><Pill tone={p.status === "paid" ? "ok" : p.status === "failed" ? "bad" : "info"} shape={p.status === "paid" ? "solid" : p.status === "failed" ? "cross" : "half"}>{p.status === "paid" ? L("שולם", "Paid") : p.status === "failed" ? L("נכשל", "Failed") : L("מתוכנן", "Planned")}</Pill>{p.reference && <div className="text-[11.5px] text-ink-3 ltr">{p.reference}</div>}</td>
                      <td className="text-end">{editable && p.status === "planned" && <ActionButton action={removeFromBatchAction} fields={{ id: b.id, requestId: p.requestId }} size="sm" variant="ghost">{L("הוצאה מהאצווה", "Remove")}</ActionButton>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
