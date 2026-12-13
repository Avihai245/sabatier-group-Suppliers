// E-mails to suppliers. The supplier's language is not stored, so every notice goes out in Hebrew and English
// (Hebrew first) unless a caller passes a language. Links lead into the portal (sign-in required), never to files.
import "server-only";
import { db } from "./db";
import { sendMail, appUrl, btn, esc } from "./mail";
import { termsLabel } from "./format";

export type MailLang = "he" | "en" | null;
type Bi = { he: string; en: string };

const block = (html: string, dir: "rtl" | "ltr") => `<div style="direction:${dir};text-align:${dir === "rtl" ? "right" : "left"}">${html}</div>`;
const dm = (d: Date | null | undefined) => (d ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}` : "");
const amt = (n: number, cur: string) => `${cur === "USD" ? "$" : cur === "ILS" ? "₪" : cur + " "}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Compose a subject + body in one language or both (Hebrew first). */
export function compose(subject: Bi, body: Bi, lang: MailLang = null) {
  if (lang === "he") return { subject: subject.he, html: block(body.he, "rtl") };
  if (lang === "en") return { subject: subject.en, html: block(body.en, "ltr") };
  return { subject: `${subject.he} · ${subject.en}`, html: `${block(body.he, "rtl")}<hr>${block(body.en, "ltr")}` };
}

/** The supplier's main address plus contacts (all contacts with an address, or only those who asked for notices). */
export async function supplierRecipients(supplierId: string, all = false) {
  const s = await db.supplier.findUnique({ where: { id: supplierId }, include: { contacts: true } });
  if (!s) return [];
  const list = [s.email, ...s.contacts.filter((c) => all || c.notify).map((c) => c.email)].filter((e): e is string => !!e && e.includes("@")).map((e) => e.toLowerCase().trim());
  return [...new Set(list)];
}

async function sendAll(orgId: string, to: string[], m: { subject: string; html: string }, kind: string) {
  for (const t of to) await sendMail(orgId, t, m.subject, m.html, kind);
}

export const requestLink = (id: string) => appUrl(`/portal/requests/${id}`);
const portalBtn = (href: string) => btn(href, "לצפייה בפורטל · View in the portal");

/** On submission: "קיבלנו את דרישה PAY-…" with the expected payment date (subject to approval). */
export async function mailRequestReceived(requestId: string, lang: MailLang = null) {
  const r = await db.paymentRequest.findUnique({ where: { id: requestId }, include: { supplier: true, organization: true } });
  if (!r) return;
  const to = await supplierRecipients(r.supplierId);
  if (!to.length) return;
  const org = r.organization, terms = r.supplier.paymentTerms;
  const due = r.dueDate ? dm(r.dueDate) : "";
  const m = compose(
    { he: `קיבלנו את דרישה ${r.number}`, en: `We received request ${r.number}` },
    {
      he: `<p>שלום ${esc(r.supplier.contactName ?? r.supplier.name)},</p><p>${esc(org.name)} קיבלה את דרישת התשלום <b>${r.number}</b> — חשבונית ${esc(r.invoiceNumber)}, ${amt(r.total, r.currency)}.</p>${due ? `<p>לפי ${termsLabel(terms, "he")} · תשלום צפוי עד <b>${due}</b> (בכפוף לאישור).</p>` : ""}<p>נעדכן אתכם כאן ובמייל בכל שלב.</p>${portalBtn(requestLink(r.id))}`,
      en: `<p>Hello ${esc(r.supplier.contactName ?? r.supplier.name)},</p><p>${esc(org.nameEn || org.name)} received payment request <b>${r.number}</b> — invoice ${esc(r.invoiceNumber)}, ${amt(r.total, r.currency)}.</p>${due ? `<p>${termsLabel(terms, "en")} · expected payment by <b>${due}</b> (subject to approval).</p>` : ""}<p>We'll keep you posted at every step.</p>`,
    }, lang);
  await sendAll(r.organizationId, to, m, "supplier");
}

/** Approved / returned for a fix / rejected — the supplier's view of a decision, with a link to the request. */
export function requestUpdateText(kind: "approved" | "changes" | "rejected", r: { number: string; invoiceNumber: string; dueDate: Date | null }, comment: string) {
  const c = comment.trim();
  if (kind === "approved")
    return { subject: { he: `דרישה ${r.number} אושרה`, en: `Request ${r.number} was approved` }, body: { he: `חשבונית ${r.invoiceNumber} אושרה לתשלום.${r.dueDate ? ` צפוי להיות משולם עד ${dm(r.dueDate)}.` : ""}`, en: `Invoice ${r.invoiceNumber} was approved for payment.${r.dueDate ? ` Expected to be paid by ${dm(r.dueDate)}.` : ""}` } };
  if (kind === "changes")
    return { subject: { he: `נדרש תיקון בדרישה ${r.number}`, en: `A fix is needed on request ${r.number}` }, body: { he: `החברה ביקשה תיקון בחשבונית ${r.invoiceNumber}${c ? `: ${c}` : "."} אפשר לתקן ולהגיש מחדש באותו מסך.`, en: `The company asked for a fix on invoice ${r.invoiceNumber}${c ? `: ${c}` : "."} You can correct and resubmit it on the same screen.` } };
  return { subject: { he: `דרישה ${r.number} נדחתה`, en: `Request ${r.number} was rejected` }, body: { he: `חשבונית ${r.invoiceNumber} נדחתה${c ? `. נימוק: ${c}` : "."}`, en: `Invoice ${r.invoiceNumber} was rejected${c ? `. Reason: ${c}` : "."}` } };
}

export async function mailRequestUpdate(requestId: string, kind: "approved" | "changes" | "rejected", comment: string, lang: MailLang = null) {
  const r = await db.paymentRequest.findUnique({ where: { id: requestId }, include: { supplier: true } });
  if (!r) return;
  const to = await supplierRecipients(r.supplierId);
  if (!to.length) return;
  const t = requestUpdateText(kind, r, comment);
  const m = compose(t.subject, { he: `<p>${esc(t.body.he)}</p>${portalBtn(requestLink(r.id))}`, en: `<p>${esc(t.body.en)}</p>` }, lang);
  await sendAll(r.organizationId, to, m, "supplier");
}

/** "Not you?" line of the bank-change e-mail: contact the company owner at once — "· טלפון …" only when a phone is
 *  known (company users have no phone on file today, so it reads "פנו מיד ל־דנה לוי · dana@…"). */
function bankAlertContact(owner: { name: string; email: string; phone?: string | null } | null) {
  const phone = owner?.phone?.trim();
  const who = owner ? `${esc(owner.name)} · <span dir="ltr">${esc(owner.email)}</span>` : "";
  return {
    he: owner ? `פנו מיד ל־${who}${phone ? ` · טלפון <span dir="ltr">${esc(phone)}</span>` : ""}` : "פנו מיד לאיש הקשר שלכם בחברה",
    en: owner ? `Contact ${who}${phone ? ` · phone <span dir="ltr">${esc(phone)}</span>` : ""} right away` : "Contact your company contact right away",
  };
}

/** Bank change requested in the portal: every contact and the main address hear about it ("not you? contact…"). */
export async function mailBankChangeRequested(supplierId: string, acc: { bankName: string; accountNumber: string }, actor: string) {
  const s = await db.supplier.findUnique({ where: { id: supplierId }, include: { organization: true } });
  if (!s) return;
  const to = await supplierRecipients(s.id, true);
  if (!to.length) return;
  const owner = s.ownerId ? await db.user.findFirst({ where: { id: s.ownerId, organizationId: s.organizationId }, select: { name: true, email: true } }) : null;
  const contact = bankAlertContact(owner);
  const acct = `${esc(acc.bankName)} ••••${esc(acc.accountNumber.slice(-4))}`;
  const m = compose(
    { he: `בקשה לשינוי פרטי הבנק של ${s.name}`, en: `Bank details change requested for ${s.name}` },
    {
      he: `<p>${esc(actor)} ביקש/ה בפורטל הספקים של ${esc(s.organization.name)} להחליף את חשבון הבנק של ${esc(s.name)} לחשבון ${acct}.</p><p>עד לאימות על ידי החברה לא יבוצעו תשלומים.</p><p><b>לא אתם?</b> ${contact.he} — אל תשיבו למייל הזה.</p>${btn(appUrl("/portal/bank"), "פרטי הבנק בפורטל · Bank details")}`,
      en: `<p>${esc(actor)} asked, in the ${esc(s.organization.nameEn || s.organization.name)} supplier portal, to change the bank account of ${esc(s.name)} to ${acct}.</p><p>No payments are made until the company verifies it.</p><p><b>Not you?</b> ${contact.en} — don't reply to this email.</p>`,
    });
  await sendAll(s.organizationId, to, m, "supplier_bank");
}
