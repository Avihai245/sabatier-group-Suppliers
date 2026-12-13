// Smoke crawl: every screen × every role, on a running server. A screen passes when it returns 200, renders
// (either its content or the "no access" notice for that role), throws no browser error and shows no error boundary.
const { BASE, db, chromium, check, login, summary, OUT } = require("./lib");
const fs = require("fs"), path = require("path");

const USERS = ["admin", "dana", "noam", "rotem", "alon", "michal", "ronit", "yoav", "hadar"].map((u) => `${u}@sabatier.demo`);
const STATIC = [
  "/", "/approvals", "/exceptions", "/suppliers", "/suppliers/new", "/suppliers/invite", "/suppliers/import",
  "/contracts", "/contracts?tab=board", "/contracts?tab=tracking", "/contracts?tab=templates", "/contracts/templates/new", "/documents",
  "/payments", "/payments/new", "/finance", "/finance/batches", "/receipts",
  "/clients", "/partners", "/ads", "/media-budgets", "/forecast", "/analytics", "/calendar", "/reports",
  "/notifications", "/help", "/settings", "/settings/organization", "/settings/branding", "/settings/users", "/settings/roles", "/settings/workflow",
  "/settings/forms", "/settings/integrations", "/settings/outbox", "/settings/jobs", "/settings/profile", "/audit",
];

(async () => {
  const one = async (model, where = {}) => (await db[model].findFirst({ where, orderBy: { createdAt: "desc" } }))?.id;
  const dyn = [
    ["/suppliers/", await one("supplier", { status: "active" })], ["/contracts/", await one("contract")], ["/contracts/templates/", await one("contractTemplate")],
    ["/payments/", await one("paymentRequest")], ["/exceptions/", await one("exception")], ["/clients/", await one("client")],
    ["/finance/batches/", await one("paymentBatch")], ["/settings/forms/", await one("formTemplate")],
  ].filter(([, id]) => id).map(([p, id]) => p + id);
  const routes = [...STATIC, ...dyn];
  const browser = await chromium.launch();
  const timings = [];
  for (const email of USERS) {
    const { ctx, page, errors } = await login(browser, email);
    const role = email.split("@")[0];
    const bad = [];
    for (const r of routes) {
      errors.length = 0;
      const t0 = Date.now();
      let status = 0;
      try { const resp = await page.goto(BASE + r, { waitUntil: "domcontentloaded", timeout: 45000 }); status = resp ? resp.status() : 0; await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {}); }
      catch (e) { bad.push(`${r}: ${e.message.split("\n")[0]}`); continue; }
      const ms = Date.now() - t0;
      const text = await page.locator("body").innerText().catch(() => "");
      const boundary = /Application error|Unhandled Runtime Error|Internal Server Error|This page could not be found|משהו השתבש/.test(text);
      const real = errors.filter((e) => !/favicon|Failed to load resource: the server responded with a status of 404/.test(e));
      timings.push({ role, route: r.replace(/c[a-z0-9]{20,}/, ":id"), ms, status });
      if (status !== 200 || boundary || real.length || text.trim().length < 40) bad.push(`${r}: status ${status}${boundary ? " · error boundary" : ""}${real.length ? " · " + real[0].slice(0, 160) : ""}`);
    }
    check(`${role}: ${routes.length} screens render without errors`, bad.length === 0, bad.slice(0, 6).join(" || "));
    await ctx.close();
  }

  // public (no session) pages
  const anon = await browser.newContext();
  const ap = await anon.newPage();
  const sig = await db.signature.findFirst({ where: { status: "pending", signerRole: "supplier" } });
  const pubs = ["/login", "/welcome", "/portal/login", "/onboard/demo-invite-microcopy", "/upload/demo-receipt-technoflow", sig && `/sign/${sig.token}`, "/sign/not-a-real-token-123456"].filter(Boolean);
  for (const r of pubs) {
    const errs = []; ap.removeAllListeners("pageerror"); ap.on("pageerror", (e) => errs.push(e.message));
    const resp = await ap.goto(BASE + r, { waitUntil: "networkidle", timeout: 45000 });
    check(`public ${r.replace(/\/sign\/.{20,}/, "/sign/:token")} renders`, resp.status() === 200 && errs.length === 0, `status ${resp.status()} ${errs[0] || ""}`);
  }
  for (const r of ["/", "/suppliers", "/settings/users", "/audit"]) {
    await ap.goto(BASE + r, { waitUntil: "domcontentloaded" });
    check(`unauthenticated ${r} redirects to sign-in`, /\/login/.test(ap.url()), ap.url());
  }
  for (const r of ["/api/files/x", "/api/search?q=a", "/api/suppliers/export", "/api/audit/export", "/api/reports/export", "/api/v1/suppliers", "/api/v1/clients", "/api/v1/payment-requests"]) {
    const resp = await anon.request.get(BASE + r, { maxRedirects: 0 });
    check(`unauthenticated ${r} is refused`, [401, 403, 404, 302, 307].includes(resp.status()), "status " + resp.status());
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, "smoke-timings.json"), JSON.stringify(timings));
  const s = [...timings].sort((a, b) => a.ms - b.ms);
  console.log(`navigation time incl. network idle: median ${s[Math.floor(s.length / 2)].ms}ms · p95 ${s[Math.floor(s.length * 0.95)].ms}ms · max ${s[s.length - 1].ms}ms (${s[s.length - 1].route}, ${s[s.length - 1].role}) over ${s.length} loads`);
  const failed = summary("smoke");
  await db.$disconnect();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
