// Server-only operations shared by the suppliers module and the public onboarding wizard.
// (Kept out of "use server" files so they are never exposed as client-callable actions.)
import "server-only";
import { db, j } from "@/lib/db";
import { token as mkToken, type Ctx } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { nextNumber } from "@/lib/numbering";
import { sendMail, appUrl, btn } from "@/lib/mail";
import { createContractFromTemplate, applySignature } from "@/lib/contracts";
import { CATEGORIES, DEPARTMENTS, DOC_TYPES } from "@/lib/status";
import { bankCodeOf, bankNameOf } from "./form";

export type OnbSignature = { image: string; name: string; at: string; ip: string; ua: string; contractId?: string; applied?: boolean; error?: string };

/**
 * Turn the agreement the supplier signed in the onboarding wizard into a real Contract:
 * create it from the invitation's template and apply the supplier's signature (identity = invitation token + email).
 * Idempotent; when the contracts service is unavailable the signature stays on the invitation and this is retried
 * at approval time. Returns "done" | "none" (nothing to do) | "failed".
 */
export async function finishSupplierContract(invitationId: string): Promise<"done" | "none" | "failed"> {
  const inv = await db.invitation.findUnique({ where: { id: invitationId } });
  if (!inv?.supplierId || !inv.contractTemplateId) return "none";
  const a = j<Record<string, unknown>>(inv.answers, {});
  const sig = a._sig as OnbSignature | undefined;
  if (!sig?.image || !sig.name) return "none";
  if (sig.applied) return "done";
  try {
    let contractId = sig.contractId;
    let tokenForSupplier: string | null = null;
    if (!contractId || !(await db.contract.findUnique({ where: { id: contractId } }))) {
      const r = await createContractFromTemplate({ orgId: inv.organizationId, supplierId: inv.supplierId, templateId: inv.contractTemplateId, createdById: inv.sentById, send: false });
      contractId = r.contractId;
      tokenForSupplier = r.firstSignatureToken;
      sig.contractId = contractId;
      await db.invitation.update({ where: { id: inv.id }, data: { answers: JSON.stringify({ ...a, _sig: sig }) } });
    }
    const supSig = await db.signature.findFirst({ where: { contractId, signerRole: "supplier" }, orderBy: { order: "asc" } });
    if (supSig?.status === "signed") tokenForSupplier = null;
    else tokenForSupplier = supSig?.token ?? tokenForSupplier;
    if (tokenForSupplier) {
      await applySignature(tokenForSupplier, { imageData: sig.image, typedName: sig.name, ip: sig.ip, userAgent: sig.ua, otpVerified: false }); // signed inside the onboarding form: identified by the personal invitation link, not by a one-time code
    }
    sig.applied = true;
    delete sig.error;
    await db.invitation.update({ where: { id: inv.id }, data: { answers: JSON.stringify({ ...a, _sig: sig }), signedAt: inv.signedAt ?? new Date(sig.at) } });
    return "done";
  } catch (e) {
    sig.error = e instanceof Error ? e.message : String(e);
    await db.invitation.update({ where: { id: inv.id }, data: { answers: JSON.stringify({ ...a, _sig: sig }) } });
    console.error("[onboarding] contract creation failed, will retry at approval:", sig.error);
    return "failed";
  }
}

/** Pending bank account from onboarding answers (idempotent). Never active — finance verifies. */
export async function bankFromAnswers(orgId: string, s: { id: string; name: string; currency: string; contactName: string | null }, a: Record<string, string>) {
  const acct = (a.accountNumber || a.iban || "").replace(/\s/g, "");
  if (!acct) return null;
  // the ownership letter uploaded in the documents step backs this account (finance checks it when verifying)
  const own = await db.document.findFirst({ where: { supplierId: s.id, type: "bank_ownership", status: { not: "rejected" } }, orderBy: { createdAt: "desc" } });
  const existing = await db.bankAccount.findFirst({ where: { supplierId: s.id, accountNumber: acct, status: { in: ["pending", "active"] } } });
  if (existing) return !existing.documentId && own ? db.bankAccount.update({ where: { id: existing.id }, data: { documentId: own.id } }) : existing;
  // a corrected account from a returned form replaces the previous pending one
  await db.bankAccount.updateMany({ where: { supplierId: s.id, status: "pending", enteredBy: "supplier" }, data: { status: "rejected" } });
  return db.bankAccount.create({
    data: {
      supplierId: s.id, code: await nextNumber(orgId, "BNK"), bankName: bankNameOf(a.bankName) || a.bankName || "—", bankCode: a.bankCode || bankCodeOf(a.bankName),
      branch: a.branch || null, accountNumber: acct, iban: a.iban ? a.iban.replace(/\s/g, "") : null, swift: a.swift || null, holderName: a.holderName || s.name,
      currency: s.currency, status: "pending", enteredBy: "supplier", documentId: own?.id ?? null, enteredByName: a.contactName || s.contactName || s.name,
    },
  });
}

export async function sendPortalAccessMail(ctx: Ctx, s: { id: string; number: string; name: string; email: string | null }) {
  if (!s.email) return;
  const link = appUrl("/portal/login");
  const org = ctx.org;
  await sendMail(org.id, s.email, `גישה לפורטל הספקים של ${org.name} · Supplier portal access`,
    `<p>שלום ${s.name},</p><p>נפתחה עבורכם גישה לפורטל הספקים של ${org.name}. מספר הספק שלכם: <b>${s.number}</b>. הכניסה בקוד חד־פעמי שנשלח לכתובת זו.</p><p>Your supplier portal at ${org.nameEn || org.name} is ready. Supplier number <b>${s.number}</b>. Sign in with a one-time code sent to this address.</p>${btn(link, "כניסה לפורטל · Open portal")}<p style="font-size:12px;color:#78838f">${link}</p>`, "portal_access");
  await audit(ctx, { action: "supplier.portal_access", entityType: "Supplier", entityId: s.id, entityLabel: s.number, after: { email: s.email } });
}

export type InviteBase = {
  phone?: string; category?: string; department?: string; ownerId?: string; currency?: string; paymentTerms?: number;
  formTemplateId: string; contractTemplateId?: string | null; requiredDocs: string[]; expiryDays: number; // 0 = unlimited
};

export async function createInvitation(ctx: Ctx, i: InviteBase & { email: string; name?: string; legalId?: string }) {
  const tpl = await db.formTemplate.findFirst({ where: { id: i.formTemplateId, organizationId: ctx.org.id } });
  if (!tpl) throw new Error("form template not found");
  const ctt = i.contractTemplateId ? await db.contractTemplate.findFirst({ where: { id: i.contractTemplateId, organizationId: ctx.org.id } }) : null;
  const owner = i.ownerId ? await db.user.findFirst({ where: { id: i.ownerId, organizationId: ctx.org.id } }) : null;
  const email = i.email.trim().toLowerCase();
  const number = await nextNumber(ctx.org.id, "SUP");
  const name = i.name?.trim() || email.split("@")[0];
  const currency = ["ILS", "USD", "EUR"].includes(i.currency ?? "") ? i.currency! : "ILS";
  const terms = Number.isFinite(Number(i.paymentTerms)) ? Number(i.paymentTerms) : ctx.org.defaultTerms;
  const s = await db.supplier.create({
    data: {
      organizationId: ctx.org.id, number, name, legalId: i.legalId?.trim() || null, entityType: tpl.entityType ?? null,
      category: i.category && CATEGORIES.some((c) => c[0] === i.category) ? i.category : null, department: i.department && DEPARTMENTS.some((c) => c[0] === i.department) ? i.department : null,
      ownerId: owner?.id ?? ctx.user.id, status: "invited", currency, paymentTerms: terms, email, phone: i.phone?.trim() || null,
    },
  });
  const t = mkToken(24);
  const expiresAt = i.expiryDays > 0 ? new Date(Date.now() + i.expiryDays * 86400000) : null;
  const docs = i.requiredDocs.filter((d) => DOC_TYPES[d]);
  const inv = await db.invitation.create({
    data: {
      organizationId: ctx.org.id, code: await nextNumber(ctx.org.id, "INV"), token: t, supplierId: s.id, email, phone: i.phone?.trim() || null, name,
      formTemplateId: tpl.id, formSnapshot: tpl.steps, contractTemplateId: ctt?.id ?? null, category: s.category, department: s.department, ownerId: s.ownerId,
      currency, paymentTerms: terms, requiredDocs: JSON.stringify(docs), expiresAt, status: "sent", sentById: ctx.user.id,
    },
  });
  const link = appUrl(`/onboard/${t}`);
  const org = ctx.org;
  await sendMail(org.id, email, `${org.name} מזמינה אתכם להצטרף כספק · Supplier invitation from ${org.nameEn || org.name}`,
    `<p>שלום ${name},</p><p>${org.welcomeText || "שמחים לעבוד איתכם."}</p><p>כדי שנוכל לעבוד ולשלם לכם, נבקש למלא שאלון קליטה קצר${docs.length ? ` ולהעלות ${docs.length} מסמכים` : ""}${ctt ? " ולחתום על ההסכם" : ""}. הפרטים נשמרים אוטומטית ואפשר לצאת ולחזור מאותו קישור.${expiresAt ? ` הקישור בתוקף עד ${expiresAt.toLocaleDateString("he-IL")}.` : ""}</p>
<p dir="ltr" style="text-align:left">${org.welcomeTextEn || "We're glad to work with you."} Please complete a short onboarding form${docs.length ? ` and upload ${docs.length} documents` : ""}${ctt ? " and sign the agreement" : ""}. Progress is saved automatically.</p>${btn(link, "מילוי פרטי הספק · Start onboarding")}<p style="font-size:12px;color:#78838f">${link}</p>`, "invitation");
  await audit(ctx, { action: "supplier.invited", entityType: "Supplier", entityId: s.id, entityLabel: number, after: { email, invitation: inv.code, template: tpl.code, contract: ctt?.code ?? null, expiresAt } });
  return { supplierId: s.id, number, invitationId: inv.id, code: inv.code, token: t, email, link };
}
