// Shared helpers for the QA scripts (plain Node + Playwright; run against a server started with the demo seed).
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");
const { PrismaClient } = require("@prisma/client");

const BASE = process.env.QA_BASE || "http://localhost:3000";
const OUT = process.env.QA_OUT || path.resolve(__dirname, "../../.qa-out");
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = "Payrail2026!";
const db = new PrismaClient();

const results = [];
let failed = 0;
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail: String(detail ?? "") });
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? `  — ${detail}` : ""}`);
  return !!ok;
}
async function step(name, fn) {
  try { const r = await fn(); return check(name, r !== false, r === false ? "returned false" : ""); }
  catch (e) { check(name, false, (e && e.message ? e.message : String(e)).split("\n")[0].slice(0, 300)); return false; }
}

async function login(browser, email, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 1000 }, locale: "he-IL", acceptDownloads: true });
  if (opts.lang) await ctx.addCookies([{ name: "lang", value: opts.lang, url: BASE }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  await page.goto(BASE + "/login");
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), page.click("button[type=submit]")]);
  return { ctx, page, errors };
}

/** Latest email of a kind sent to an address (the demo has no SMTP: everything lands in the outbox table). */
async function lastMail(to, match) {
  const rows = await db.emailOutbox.findMany({ where: { to }, orderBy: { createdAt: "desc" }, take: 10 });
  return rows.find((r) => !match || match.test(r.subject) || match.test(r.html)) || null;
}
const otpFrom = (mail) => (mail && mail.html.replace(/<[^>]+>/g, " ").match(/\b(\d{6})\b/) || [])[1];
const linkFrom = (mail, prefix) => { const m = mail && mail.html.match(new RegExp(`href="([^"]*${prefix}[^"]*)"`)); return m ? m[1].replace(/^https?:\/\/[^/]+/, "") : null; };

async function pdfText(buf) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(doc, { mergePages: true });
  return { pages: totalPages, text: Array.isArray(text) ? text.join("\n") : text };
}

function summary(title) {
  const pass = results.filter((r) => r.ok).length;
  console.log(`\n${title}: ${pass}/${results.length} passed${failed ? ` · ${failed} FAILED` : ""}`);
  fs.writeFileSync(path.join(OUT, `${title.replace(/\W+/g, "-").toLowerCase()}.json`), JSON.stringify({ title, pass, total: results.length, results }, null, 2));
  return failed;
}

module.exports = { BASE, OUT, PASSWORD, db, chromium, check, step, login, lastMail, otpFrom, linkFrom, pdfText, summary, results };
