import "server-only";
import nodemailer from "nodemailer";
import { db } from "./db";

/**
 * Sends email through SMTP when SMTP_HOST is configured; otherwise the message is stored in the
 * outbox (Settings → Email outbox) so every flow stays testable without a mail server.
 */
export async function sendMail(orgId: string, to: string, subject: string, html: string, kind?: string) {
  const body = wrap(subject, sanitize(html));
  const live = !!process.env.SMTP_HOST;
  // With real delivery the stored copy is a record, not the message: codes and personal links are removed from it.
  // one-time-code mails carry the code in the subject and body: the stored record keeps neither
  const otp = (v: string) => (live && kind === "otp" ? v.replace(/\b\d{6}\b/g, "••••••") : v);
  const row = await db.emailOutbox.create({ data: { organizationId: orgId, to, subject: otp(subject), html: live ? otp(redact(body)) : body, kind, status: "queued" } });
  if (!live) {
    await db.emailOutbox.update({ where: { id: row.id }, data: { status: "logged", sentAt: new Date() } });
    return row;
  }
  try {
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await t.sendMail({ from: process.env.SMTP_FROM || "Payrail <no-reply@payrail.local>", to, subject, html: body });
    await db.emailOutbox.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date() } });
  } catch (e) {
    await db.emailOutbox.update({ where: { id: row.id }, data: { status: "failed", error: String(e).slice(0, 500) } });
  }
  return row;
}

const OK_TAGS = new Set(["p", "b", "strong", "i", "em", "u", "br", "hr", "ul", "ol", "li", "span", "div", "small", "h2", "h3", "table", "thead", "tbody", "tr", "td", "th"]);
/**
 * Message bodies are assembled from templates plus text typed by users and suppliers. Whatever a caller forgot to
 * escape is neutralised here: only plain formatting tags survive, and links only when they point back to this app.
 */
export function sanitize(html: string) {
  const base = appUrl();
  return html.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^<>]*)>|</g, (m, close: string, tag: string, attrs: string) => {
    if (!tag) return "&lt;";
    const t = tag.toLowerCase();
    if (t !== "a" && !OK_TAGS.has(t)) return "";
    if (close) return `</${t}>`;
    const style = /\sstyle="([^"]*)"/i.exec(attrs)?.[1] ?? "";
    // inline styles come from our own templates; anything that could load a resource or cover the page is dropped
    // (CSS escapes and character references are refused outright rather than decoded)
    const st = style && !/[\\&]|url|expression|@import|image|position|behavio|binding/i.test(style) ? ` style="${style}"` : "";
    if (t !== "a") return `<${t}${st}>`;
    const href = /\shref="([^"]*)"/i.exec(attrs)?.[1] ?? "";
    return href === base || href.startsWith(base + "/") ? `<a href="${href}"${st}>` : `<a${st}>`;
  });
}

/** Remove one-time codes and personal links (sign / approve / invite / onboarding / upload) from a stored copy. */
export function redact(html: string) {
  return html
    .replace(/href="[^"]*\/(sign|approve|invite|onboard|upload)\/[^"]*"/g, 'href="#"')
    // the same links printed as plain text
    .replace(/(https?:\/\/[^\s"<]*)?\/(sign|approve|invite|onboard|upload)\/[A-Za-z0-9_-]{8,}/g, "/$2/••••")
    .replace(/(letter-spacing:6px[^>]*>)\s*\d{6}/g, "$1••••••");
}

/** Escape text that goes into an email's HTML (names, titles, free text typed by users or suppliers). */
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export function appUrl(path = "") {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "") + path;
}

function wrap(subject: string, body: string) {
  return `<!doctype html><html dir="rtl"><body style="margin:0;background:#0f1318;font-family:Heebo,Arial,sans-serif;color:#e9edf2">
<div style="max-width:560px;margin:0 auto;padding:28px 20px">
<div style="font-size:12px;letter-spacing:.14em;color:#7aa6d0;margin-bottom:14px">PAYRAIL</div>
<div style="background:#161b22;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:22px">
<h1 style="font-size:18px;margin:0 0 12px">${esc(subject)}</h1>
<div style="font-size:14px;line-height:1.7;color:#c4ccd6">${body}</div></div>
<div style="font-size:11px;color:#78838f;margin-top:14px">הודעה אוטומטית · Automated message</div></div></body></html>`;
}

export const btn = (href: string, label: string) =>
  `<p style="margin:18px 0"><a href="${href}" style="background:#3f6f9e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block">${label}</a></p>`;
