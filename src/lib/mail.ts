import "server-only";
import nodemailer from "nodemailer";
import { db } from "./db";

/**
 * Sends email through SMTP when SMTP_HOST is configured; otherwise the message is stored in the
 * outbox (Settings → Email outbox) so every flow stays testable without a mail server.
 */
export async function sendMail(orgId: string, to: string, subject: string, html: string, kind?: string) {
  const row = await db.emailOutbox.create({ data: { organizationId: orgId, to, subject, html: wrap(subject, html), kind, status: "queued" } });
  if (!process.env.SMTP_HOST) {
    await db.emailOutbox.update({ where: { id: row.id }, data: { status: "logged", sentAt: new Date() } });
    return row;
  }
  try {
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await t.sendMail({ from: process.env.SMTP_FROM || "Payrail <no-reply@payrail.local>", to, subject, html: wrap(subject, html) });
    await db.emailOutbox.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date() } });
  } catch (e) {
    await db.emailOutbox.update({ where: { id: row.id }, data: { status: "failed", error: String(e).slice(0, 500) } });
  }
  return row;
}

export function appUrl(path = "") {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "") + path;
}

function wrap(subject: string, body: string) {
  return `<!doctype html><html dir="rtl"><body style="margin:0;background:#0f1318;font-family:Heebo,Arial,sans-serif;color:#e9edf2">
<div style="max-width:560px;margin:0 auto;padding:28px 20px">
<div style="font-size:12px;letter-spacing:.14em;color:#7aa6d0;margin-bottom:14px">PAYRAIL</div>
<div style="background:#161b22;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:22px">
<h1 style="font-size:18px;margin:0 0 12px">${subject}</h1>
<div style="font-size:14px;line-height:1.7;color:#c4ccd6">${body}</div></div>
<div style="font-size:11px;color:#78838f;margin-top:14px">הודעה אוטומטית · Automated message</div></div></body></html>`;
}

export const btn = (href: string, label: string) =>
  `<p style="margin:18px 0"><a href="${href}" style="background:#3f6f9e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block">${label}</a></p>`;
