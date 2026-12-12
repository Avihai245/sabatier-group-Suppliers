import "server-only";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth";
import { sourceAccounts } from "@/lib/payops";
import type { BankLine, BatchHead } from "@/lib/bankfiles";

/** Batch with its transfers (planned/paid/failed) and each payee's active bank account. */
export async function loadBatchFull(ctx: Ctx, id: string) {
  const b = await db.paymentBatch.findFirst({
    where: { id, organizationId: ctx.org.id },
    include: { payments: { orderBy: { createdAt: "asc" }, include: { request: { include: { supplier: { include: { bankAccounts: true } }, steps: true } } } } },
  });
  if (!b) return null;
  const acc = sourceAccounts(ctx);
  return { b, source: acc.find((a) => a.id === b.sourceAccount) ?? null, accounts: acc };
}

export function bankLines(full: NonNullable<Awaited<ReturnType<typeof loadBatchFull>>>, currency: "ILS" | "USD"): BankLine[] {
  // while the batch is still open, a line goes to the bank only if its transfer is still planned and the request still
  // belongs to this batch (never one already paid elsewhere); a paid batch re-downloads what it paid
  const open = ["draft", "exported"].includes(full.b.status);
  return full.b.payments.filter((p) => p.status !== "failed" && p.currency === currency && (!open || (p.status === "planned" && p.request.batchId === full.b.id && p.request.status === "scheduled"))).map((p) => {
    const s = p.request.supplier;
    const a = s.bankAccounts.find((x) => x.status === "active");
    return {
      requestNumber: p.request.number, invoice: p.request.invoiceNumber, supplierName: s.name, supplierLegalId: s.legalId, billingMonth: p.request.billingMonth,
      amount: p.amount, currency: p.currency, bankCode: a?.bankCode ?? null, branch: a?.branch ?? null, account: a?.accountNumber ?? "", iban: a?.iban ?? null, swift: a?.swift ?? null,
      holder: a?.holderName ?? s.name, bankName: a?.bankName ?? "",
    };
  });
}

export function head(ctx: Ctx, full: NonNullable<Awaited<ReturnType<typeof loadBatchFull>>>, latin = false, currency = "ILS"): BatchHead {
  // Each file is debited from a source account in its own currency: the batch's chosen account if it matches, else the org's first one in that currency.
  const source = full.source?.currency === currency ? full.source : (full.accounts.find((a) => a.currency === currency) ?? full.source);
  return { number: full.b.number, name: full.b.name, executeDate: full.b.executeDate, orgName: latin ? ctx.org.nameEn || ctx.org.name : ctx.org.name, orgLegalId: ctx.org.legalId, source };
}
