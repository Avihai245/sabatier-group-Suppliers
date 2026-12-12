"use server";
import { headers } from "next/headers";
import { requireAction, clientIp } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getI18n } from "@/i18n";
import { run, str, dateOrNull, type ActionResult } from "@/lib/action";
import {
  createContractFromTemplate, sendContract, regenerateSourcePdf, currentSigner, emailSigner, resendContract,
  declineSignature, applySignature,
} from "@/lib/contracts";

async function loadContract(orgId: string, id: string) {
  const c = await db.contract.findFirst({ where: { id, organizationId: orgId }, include: { signatures: true, supplier: true } });
  if (!c) throw new Error("חוזה לא נמצא · Contract not found");
  return c;
}

export async function createContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const supplierId = str(fd, "supplierId"), templateId = str(fd, "templateId");
    const fieldErrors: Record<string, string> = {};
    if (!supplierId) fieldErrors.supplierId = L("יש לבחור ספק", "Choose a supplier");
    if (!templateId) fieldErrors.templateId = L("יש לבחור תבנית", "Choose a template");
    const from = dateOrNull(fd, "validFrom"), to = dateOrNull(fd, "validTo");
    if (from && to && to <= from) fieldErrors.validTo = L("תאריך הסיום חייב להיות אחרי תאריך התחילה", "End date must be after the start date");
    if (Object.keys(fieldErrors).length) return { ok: false, error: L("יש לתקן את השדות המסומנים", "Fix the highlighted fields"), fieldErrors };
    const sup = await db.supplier.findFirst({ where: { id: supplierId, organizationId: ctx.org.id } });
    if (!sup) return { ok: false, error: L("ספק לא נמצא", "Supplier not found") };
    if (["archived", "blocked", "inactive"].includes(sup.status)) return { ok: false, error: L("לא ניתן לשלוח חוזה לספק לא פעיל או חסום", "Cannot send a contract to an inactive or blocked supplier") };

    const { contractId } = await createContractFromTemplate({ orgId: ctx.org.id, supplierId, templateId, createdById: ctx.user.id, title: str(fd, "title"), value: str(fd, "value"), send: false, prefill: Object.fromEntries([...fd.entries()].filter(([k]) => k.startsWith("pf_")).map(([k, v]) => [k.slice(3), String(v)])) });
    if (from || to) {
      const c = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
      await db.contract.update({ where: { id: contractId }, data: { validFrom: from ?? c.validFrom, validTo: to ?? c.validTo } });
      await regenerateSourcePdf(contractId);
    }
    const first = await sendContract(contractId);
    const c = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
    await audit(ctx, { action: "contract.sent", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${sup.name}`, after: { to: first.email, signer: first.name } });
    return { ok: true, message: L(`${c.number} נוצר ונשלח לחתימה · ${first.name}`, `${c.number} created and sent to ${first.name}`), redirect: `/contracts/${c.id}` };
  });
}

export async function remindSigner(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const c = await loadContract(ctx.org.id, str(fd, "contractId"));
    if (!["pending_supplier", "pending_company"].includes(c.status)) return { ok: false, error: L("החוזה אינו ממתין לחתימה", "Contract is not awaiting signature") };
    const cur = currentSigner(c.signatures);
    if (!cur) return { ok: false, error: L("אין חותם ממתין", "No pending signer") };
    await emailSigner(cur.id, { reminder: true });
    await audit(ctx, { action: "contract.reminder", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`, after: { to: cur.email, signer: cur.name } });
    return { ok: true, message: L(`תזכורת נשלחה · ${cur.name}`, `Reminder sent · ${cur.name}`) };
  });
}

export async function resend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const c = await loadContract(ctx.org.id, str(fd, "contractId"));
    if (!["pending_supplier", "pending_company", "declined"].includes(c.status)) return { ok: false, error: L("ניתן לשלוח מחדש רק חוזה שטרם נחתם", "Only unsigned contracts can be resent") };
    await resendContract(c.id);
    await audit(ctx, { action: "contract.resent", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`, before: { status: c.status }, after: { note: "new signing links issued" } });
    return { ok: true, message: L("החוזה נשלח מחדש · הקישורים הקודמים בוטלו", "Contract resent · previous links revoked") };
  });
}

export async function renew(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const c = await loadContract(ctx.org.id, str(fd, "contractId"));
    if (!["active", "renew", "expired"].includes(c.status)) return { ok: false, error: L("ניתן לחדש רק חוזה חתום", "Only signed contracts can be renewed") };
    if (!c.templateId) return { ok: false, error: L("לחוזה אין תבנית", "Contract has no template") };
    const from = dateOrNull(fd, "validFrom"), to = dateOrNull(fd, "validTo");
    if (!from || !to || to <= from) return { ok: false, error: L("יש להזין תוקף חדש תקין", "Enter a valid new validity period"), fieldErrors: { validTo: L("תאריך סיום אחרי תחילה", "End after start") } };
    const { contractId } = await createContractFromTemplate({ orgId: ctx.org.id, supplierId: c.supplierId, templateId: c.templateId, createdById: ctx.user.id, title: str(fd, "title") || c.title, value: str(fd, "value") || c.value || undefined, send: false, prefill: JSON.parse(c.fieldValues || "{}") });
    await db.contract.update({ where: { id: contractId }, data: { validFrom: from, validTo: to } });
    await regenerateSourcePdf(contractId);
    await sendContract(contractId);
    if (c.status === "active") await db.contract.update({ where: { id: c.id }, data: { status: "renew" } });
    const n = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
    await audit(ctx, { action: "contract.renewed", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`, before: { status: c.status }, after: { renewal: n.number, validTo: to.toISOString().slice(0, 10) } });
    return { ok: true, message: L(`חוזה חידוש ${n.number} נשלח לחתימה`, `Renewal ${n.number} sent for signature`), redirect: `/contracts/${n.id}` };
  });
}

export async function cancelContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction(null, "contracts");
    const { L } = await getI18n();
    const c = await loadContract(ctx.org.id, str(fd, "contractId"));
    const reason = str(fd, "reason");
    if (reason.length < 3) return { ok: false, error: L("נדרש נימוק", "A reason is required"), fieldErrors: { reason: L("נימוק חובה", "Reason required") } };
    if (!["pending_supplier", "pending_company", "draft"].includes(c.status)) return { ok: false, error: L("ניתן לבטל רק חוזה שממתין לחתימה", "Only contracts awaiting signature can be cancelled") };
    const cur = currentSigner(c.signatures);
    if (cur) await declineSignature(cur.token, `${L("בוטל על ידי", "Cancelled by")} ${ctx.user.name}: ${reason}`, { byName: ctx.user.name, byUserId: ctx.user.id, ip: await clientIp() });
    else await db.contract.update({ where: { id: c.id }, data: { status: "declined" } });
    await audit(ctx, { action: "contract.cancelled", entityType: "Contract", entityId: c.id, entityLabel: `${c.number} · ${c.supplier.name}`, before: { status: c.status }, after: { status: "declined", reason } });
    return { ok: true, message: L(`${c.number} בוטל`, `${c.number} cancelled`) };
  });
}

/** Internal signing (company / legal signer) from the contract screen. Identity = authenticated session (+MFA when enabled). */
export async function signInternal(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireAction("sign");
    const { L } = await getI18n();
    if (ctx.screens.contracts === "none") return { ok: false, error: L("אין הרשאה למסך החוזים", "No access to contracts") };
    const c = await loadContract(ctx.org.id, str(fd, "contractId"));
    const cur = currentSigner(c.signatures);
    if (!cur || !["pending_company", "pending_supplier"].includes(c.status)) return { ok: false, error: L("החוזה אינו ממתין לחתימה", "Contract is not awaiting signature") };
    if (cur.signerRole === "supplier") return { ok: false, error: L("ממתין לחתימת הספק — החברה חותמת אחריו", "Waiting for the supplier — the company signs after") };
    const isAdmin = ctx.realRole === "admin" && ctx.role === "admin";
    if (cur.userId !== ctx.user.id && !isAdmin) return { ok: false, error: L(`החתימה הנוכחית מוקצית ל־${cur.name}`, `The current signature is assigned to ${cur.name}`) };
    if (!str(fd, "consent")) return { ok: false, error: L("יש לאשר את הצהרת החתימה", "Please confirm the signing statement"), fieldErrors: { consent: L("חובה", "Required") } };
    if (cur.userId !== ctx.user.id) {
      // admin signs instead of the assigned signer → re-assign so the audit trail shows who really signed
      await db.signature.update({ where: { id: cur.id }, data: { userId: ctx.user.id, name: ctx.user.name, email: ctx.user.email } });
      await audit(ctx, { action: "contract.reassigned", entityType: "Contract", entityId: c.id, entityLabel: c.number, before: { signer: cur.name }, after: { signer: ctx.user.name } });
    }
    const h = await headers();
    const r = await applySignature(cur.token, { imageData: str(fd, "imageData"), typedName: str(fd, "typedName"), ip: await clientIp(), userAgent: h.get("user-agent") ?? "", otpVerified: false, values: (() => { try { const v = JSON.parse(str(fd, "values") || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } })() });
    return { ok: true, redirect: `/contracts/${c.id}`, message: r.completed ? L(`${c.number} נחתם במלואו · העותק החתום נשלח לצדדים`, `${c.number} fully signed · signed copy sent`) : L("נחתם · נשלח לחותם הבא", "Signed · sent to the next signer") };
  });
}
