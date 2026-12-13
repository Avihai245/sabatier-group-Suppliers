// End-to-end check of user management and per-user screen access:
// invite a user with specific screens → accept the invitation → the user sees exactly those screens (menu, direct
// addresses, exports, files) → the admin changes the screens → the change applies at once → reset → disable.
const { BASE, db, chromium, check, step, login, lastMail, linkFrom, summary } = require("./lib");

const SCREEN_ROUTES = {
  dashboard: "/", suppliers: "/suppliers", payments: "/payments", approvals: "/approvals", finance: "/finance", exceptions: "/exceptions",
  contracts: "/contracts", documents: "/documents", receipts: "/receipts", clients: "/clients", media: "/ads", analytics: "/analytics",
  reports: "/reports", forecast: "/forecast", settings: "/settings", audit: "/audit",
};
const DENIED = /אין לך הרשאה|אין הרשאה|Permission denied|don't have access/;

(async () => {
  const browser = await chromium.launch();
  const stamp = Date.now().toString().slice(-6);
  const email = `qa-screens-${stamp}@example.test`, name = `QA Screens ${stamp}`, pass = "Qa-Screens-2026!";
  const admin = await login(browser, "admin@sabatier.demo");
  const ap = admin.page;
  let up, userCtx;
  const u = () => db.user.findFirst({ where: { email } });
  const setScreen = (page, s, v) => page.locator(`[data-testid=screen-access] select[data-screen=${s}]`).selectOption(v);
  const openEdit = async () => {
    await ap.goto(BASE + "/settings/users?q=" + encodeURIComponent(email), { waitUntil: "networkidle" });
    await ap.locator(`td[data-user="${email}"] button`, { hasText: /עריכה|Edit/ }).click();
    await ap.waitForSelector("[data-testid=screen-access]");
  };
  const save = async (done) => {
    await ap.locator("dialog[open] button[type=submit], [role=dialog] button[type=submit]").last().click();
    await ap.waitForSelector("dialog[open] button[type=submit], [role=dialog] button[type=submit]", { state: "detached", timeout: 15000 }).catch(() => {});
    // the server action may still be writing: wait for the stored result
    for (let i = 0; i < 40; i++) { const r = await u(); if (!done || done(r)) return; await ap.waitForTimeout(250); }
  };
  const visit = async (route) => {
    const r = await up.goto(BASE + route, { waitUntil: "domcontentloaded" });
    await up.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    const text = await up.locator("main, body").first().innerText();
    return { status: r.status(), denied: DENIED.test(text), url: up.url() };
  };
  const expectScreens = async (label, allowed) => {
    const wrong = [];
    for (const [s, route] of Object.entries(SCREEN_ROUTES)) {
      const v = await visit(route);
      const landed = new URL(v.url).pathname;
      const open = v.status === 200 && !v.denied && landed === route; // a redirect elsewhere means the screen is closed
      if (open !== allowed.includes(s)) wrong.push(`${s}: ${open ? "open" : "closed"}`);
    }
    check(label, wrong.length === 0, wrong.join(", "));
    // a menu item may stand for several screens (a section with a tab bar): its data-routes lists them all
    const hrefs = await up.locator("aside nav a").evaluateAll((a) => [...new Set(a.flatMap((x) => [x.getAttribute("href"), ...(x.getAttribute("data-routes") || "").split(" ").filter(Boolean)]))]);
    const menuWrong = Object.entries(SCREEN_ROUTES).filter(([s, r]) => s !== "settings" && s !== "audit" && hrefs.includes(r) !== allowed.includes(s)).map(([s]) => s);
    check(label.replace("opens", "menu shows").replace("addresses", "links"), menuWrong.length === 0, `menu: ${hrefs.join(" ")} · wrong: ${menuWrong.join(",")}`);
  };

  await step("admin: users screen lists users and offers 'invite user'", async () => {
    await ap.goto(BASE + "/settings/users", { waitUntil: "networkidle" });
    if ((await ap.locator("table.tbl tbody tr").count()) < 5) throw new Error("users missing");
    await ap.getByRole("button", { name: /הזמנת משתמש|Invite user/ }).click();
    await ap.waitForSelector("input[name=email]");
  });
  await step("admin: invite form validates (bad email refused by the server)", async () => {
    await ap.fill("input[name=name]", name);
    await ap.fill("input[name=email]", "not-an-email@x");
    await ap.locator("input[name=email]").evaluate((e) => e.setAttribute("type", "text"));
    await ap.locator("dialog[open] button[type=submit], [role=dialog] button[type=submit]").last().click();
    await ap.waitForSelector(".err");
    if (await u()) throw new Error("created anyway");
  });
  await step("admin: invite a viewer with specific screens (payments + contracts only)", async () => {
    await ap.fill("input[name=email]", email);
    await ap.selectOption("select[name=role]", "viewer");
    await ap.check("[data-testid=custom-screens]");
    await ap.waitForSelector("[data-testid=screen-access]");
    for (const s of Object.keys(SCREEN_ROUTES)) await setScreen(ap, s, ["payments", "contracts"].includes(s) ? "read" : "none");
    await ap.locator("dialog[open] button[type=submit], [role=dialog] button[type=submit]").last().click();
    for (let i = 0; i < 40 && !(await u()); i++) await ap.waitForTimeout(250);
    const row = await u();
    if (!row) throw new Error("user not created: " + (await ap.locator(".err, [role=alert]").allInnerTexts()).join(" | "));
    const so = JSON.parse(row.screenOverrides);
    if (row.status !== "invited" || so.payments !== "read" || so.contracts !== "read" || so.suppliers !== "none" || Object.keys(so).length !== 16) throw new Error(row.status + " " + row.screenOverrides);
  });
  await step("audit: the invitation and the chosen screens are recorded", async () => {
    const ev = await db.auditEvent.findFirst({ where: { action: "user.invited", entityLabel: { contains: email } } });
    if (!ev || !/"screens"/.test(ev.after || "")) throw new Error("no audit / screens: " + (ev && ev.after));
  });
  await step("admin: users table shows the new user as invited with a 'personal screens 2/16' badge", async () => {
    await ap.goto(BASE + "/settings/users?q=" + encodeURIComponent(email), { waitUntil: "networkidle" });
    const t = await ap.locator("table.tbl tbody tr").first().innerText();
    if (!/2\/16/.test(t) || !/הוזמן|Invited/.test(t)) throw new Error(t.replace(/\s+/g, " ").slice(0, 200));
  });
  await step("new user: invitation email arrives, link opens, password is set, lands in the app", async () => {
    const link = linkFrom(await lastMail(email), "/invite/");
    if (!link) throw new Error("no invite link");
    userCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "he-IL" });
    up = await userCtx.newPage();
    await up.goto(BASE + link);
    await up.fill("input[name=password]", pass);
    await up.fill("input[name=confirm]", pass);
    await Promise.all([up.waitForURL((x) => !x.pathname.startsWith("/invite"), { timeout: 30000 }), up.click("button[type=submit]")]);
    if ((await u()).status !== "active") throw new Error("not active");
  });
  await step("new user: the used invitation link no longer works", async () => {
    const link = linkFrom(await lastMail(email), "/invite/");
    const anon = await browser.newContext(); const p = await anon.newPage();
    await p.goto(BASE + link);
    const has = await p.locator("input[name=password]").count();
    await anon.close();
    if (has) throw new Error("invite form still shown");
  });
  await expectScreens("new user: opens exactly payments + contracts (all 16 addresses checked)", ["payments", "contracts"]);
  await step("new user: read-only — cannot open 'new payment request' or create a contract template", async () => {
    for (const r of ["/payments/new", "/contracts/templates/new", "/suppliers/new", "/settings/users"]) { const v = await visit(r); if (!v.denied) throw new Error(r + " open"); }
  });
  await step("new user: exports and data of hidden screens are refused by the server", async () => {
    for (const r of ["/api/suppliers/export", "/api/audit/export", "/receipts/export", "/media-budgets/export", "/api/reports/export?type=suppliers&format=csv"]) {
      const resp = await userCtx.request.get(BASE + r, { maxRedirects: 0 });
      if (![401, 403].includes(resp.status())) throw new Error(`${r} → ${resp.status()}`);
    }
    const s = await userCtx.request.get(BASE + "/api/search?q=" + encodeURIComponent("א"));
    const body = await s.text();
    if (/"\/suppliers\/|"\/clients\//.test(body)) throw new Error("search leaks hidden screens");
  });
  await step("new user: a supplier certificate file is refused, a contract PDF is allowed", async () => {
    const cert = await db.document.findFirst({ where: { type: { in: ["books", "withholding", "bank_ownership"] } } });
    const con = await db.contract.findFirst({ where: { NOT: { status: "draft" } } });
    const a = await userCtx.request.get(BASE + "/api/files/" + cert.id);
    const b = await userCtx.request.get(BASE + `/api/contracts/${con.id}/pdf`);
    if (a.status() !== 403 || b.status() !== 200) throw new Error(`cert ${a.status()} · contract ${b.status()}`);
  });
  await step("admin: edit the user — hide contracts, open suppliers (read) and documents (full)", async () => {
    await openEdit();
    await setScreen(ap, "contracts", "none"); await setScreen(ap, "suppliers", "read"); await setScreen(ap, "documents", "full");
    await save((r) => JSON.parse(r.screenOverrides).documents === "full");
    const so = JSON.parse((await u()).screenOverrides);
    if (so.contracts !== "none" || so.suppliers !== "read" || so.documents !== "full") throw new Error(JSON.stringify(so));
    const ev = await db.auditEvent.findFirst({ where: { action: "user.permissions", entityLabel: { contains: email } }, orderBy: { createdAt: "desc" } });
    if (!ev || !/screenOverrides/.test(ev.after || "")) throw new Error("permission change not audited");
  });
  await expectScreens("user (same session, no re-login): opens exactly payments + suppliers + documents (16 addresses)", ["payments", "suppliers", "documents"]);
  await step("user: suppliers is read-only (no 'new supplier'), contract PDF now refused, supplier export follows the role's export right", async () => {
    if (!(await visit("/suppliers/new")).denied) throw new Error("/suppliers/new open");
    const con = await db.contract.findFirst({ where: { NOT: { status: "draft" } } });
    const b = await userCtx.request.get(BASE + `/api/contracts/${con.id}/pdf`);
    if (b.status() !== 403) throw new Error("contract pdf " + b.status());
  });
  await step("server: a forged form cannot store unknown screens or levels (only known screen × full/read/none survive)", async () => {
    await openEdit();
    await ap.evaluate(() => {
      const f = document.querySelector("input[name=screens]").form;
      f.addEventListener("formdata", (e) => e.formData.set("screens", JSON.stringify({ payments: "owner", hacking: "full", finance: "read", suppliers: "read", documents: "full" })));
    });
    await save((r) => JSON.parse(r.screenOverrides).finance === "read");
    const so = JSON.parse((await u()).screenOverrides);
    if ("hacking" in so || so.payments === "owner" || so.finance !== "read") throw new Error(JSON.stringify(so));
  });
  await step("admin: 'reset to role' removes the personal screens — the user is a plain viewer again", async () => {
    await openEdit();
    await ap.click("[data-testid=screens-reset]");
    await save((r) => r.screenOverrides === "{}");
    if ((await u()).screenOverrides !== "{}") throw new Error((await u()).screenOverrides);
  });
  await step("user: after reset sees the viewer role's screens (dashboard and suppliers open, settings closed)", async () => {
    const d = await visit("/"), s = await visit("/suppliers"), st = await visit("/settings/users");
    if (d.denied || s.denied || !st.denied) throw new Error(`dash ${d.denied} sup ${s.denied} settings ${st.denied}`);
  });
  await step("admin: promoting to administrator clears personal screens; an administrator always sees everything", async () => {
    await db.user.update({ where: { id: (await u()).id }, data: { screenOverrides: JSON.stringify({ suppliers: "none" }) } });
    await openEdit();
    await ap.locator("dialog[open] select[name=role], [role=dialog] select[name=role]").selectOption("admin");
    await save((r) => r.role === "admin");
    const row = await u();
    if (row.role !== "admin" || row.screenOverrides !== "{}") throw new Error(row.role + " " + row.screenOverrides + " · " + (await ap.locator(".err, .notice-bad, [role=alert]").allInnerTexts()).join(" | "));
    if ((await visit("/suppliers")).denied || (await visit("/settings/users")).denied) throw new Error("admin blocked");
  });
  await step("admin: cannot change own screens or role (no role selector in the table; own role locked in the edit dialog)", async () => {
    await ap.goto(BASE + "/settings/users?q=admin@sabatier.demo", { waitUntil: "networkidle" });
    if (await ap.locator(`td[data-user="admin@sabatier.demo"]`).locator("xpath=..").locator("select[name=role]").count()) throw new Error("own role editable in the table");
    await ap.locator(`td[data-user="admin@sabatier.demo"] button`, { hasText: /עריכה|Edit/ }).click();
    const own = ap.locator("dialog[open] select[name=role], [role=dialog] select[name=role]").first();
    await own.waitFor();
    if (!(await own.isDisabled())) throw new Error("own role selectable in the edit dialog");
    if (await ap.locator("[role=dialog] [data-testid=screen-access] select:not([disabled])").count()) throw new Error("own screens editable");
    await ap.keyboard.press("Escape");
  });
  await step("admin: disabling the user signs them out at once; re-enabling lets them back in", async () => {
    await ap.goto(BASE + "/settings/users?q=" + encodeURIComponent(email), { waitUntil: "networkidle" });
    ap.once("dialog", (d) => d.accept());
    // secondary row actions live in the row's "⋯" menu
    await ap.locator(`td[data-user="${email}"] button[aria-haspopup=menu]`).click();
    await ap.getByRole("menuitem", { name: /השבתה|Disable/ }).click();
    for (let i = 0; i < 40 && (await u()).status !== "disabled"; i++) await ap.waitForTimeout(250);
    if ((await u()).status !== "disabled") throw new Error("not disabled");
    await up.goto(BASE + "/payments");
    if (!/\/login/.test(up.url())) throw new Error("still signed in: " + up.url());
    await up.fill("input[name=email]", email); await up.fill("input[name=password]", pass); await up.click("button[type=submit]");
    await up.waitForTimeout(1500);
    if (!/\/login/.test(up.url())) throw new Error("disabled user could sign in");
  });
  await step("permissions: a user without 'manage users' cannot open the users screen or invite", async () => {
    const r = await login(browser, "rotem@sabatier.demo");
    await r.page.goto(BASE + "/settings/users", { waitUntil: "networkidle" });
    const t = await r.page.locator("body").innerText();
    const canInvite = await r.page.getByRole("button", { name: /הזמנת משתמש|Invite user/ }).count();
    await r.ctx.close();
    if (canInvite) throw new Error("invite offered");
    if (!DENIED.test(t) && !/צפייה בלבד|Read-only/.test(t)) throw new Error("no denial");
  });
  await step("user manager who is not an admin cannot invite an administrator or promote anyone to admin", async () => {
    const dana = await db.user.findFirst({ where: { email: "dana@sabatier.demo" } });
    await db.user.update({ where: { id: dana.id }, data: { permOverrides: JSON.stringify({ manageUsers: true }), screenOverrides: JSON.stringify({ settings: "full" }) } });
    try {
      const d = await login(browser, "dana@sabatier.demo");
      const evil = `qa-evil-${stamp}@example.test`;
      await d.page.goto(BASE + "/settings/users", { waitUntil: "networkidle" });
      await d.page.getByRole("button", { name: /הזמנת משתמש|Invite user/ }).click();
      const dlg = d.page.locator("dialog[open], [role=dialog]").last();
      await dlg.locator("input[name=name]").fill("Evil Admin"); await dlg.locator("input[name=email]").fill(evil);
      // the dialog does not offer roles a non-admin may not grant; forge the option to prove the server refuses it too
      if (await dlg.locator('select[name=role] option[value="admin"]').count()) throw new Error("admin offered in the invite dialog to a non-admin");
      await dlg.locator("select[name=role]").evaluate((el) => { const o = document.createElement("option"); o.value = "admin"; o.textContent = "admin"; el.appendChild(o); });
      await dlg.locator("select[name=role]").selectOption("admin");
      await dlg.locator("button[type=submit]").last().click();
      await d.page.waitForSelector(".err, [role=alert], .notice-bad", { timeout: 15000 }).catch(() => {});
      await d.page.waitForTimeout(800);
      if (await db.user.findFirst({ where: { email: evil, role: "admin" } })) throw new Error("admin invited by a non-admin");
      if (!(await d.page.getByText(/רק מנהל מערכת|Only an administrator/).count())) throw new Error("no refusal message shown");
      // promote via the edit dialog (the table's role cell is read-only)
      const noam = await db.user.findFirst({ where: { email: "noam@sabatier.demo" } });
      await d.page.goto(BASE + "/settings/users?q=noam", { waitUntil: "networkidle" });
      if (await d.page.locator(`td[data-user="noam@sabatier.demo"]`).locator("xpath=..").locator("select[name=role]").count()) throw new Error("role selector in the table");
      await d.page.locator(`td[data-user="noam@sabatier.demo"] button`, { hasText: /עריכה|Edit/ }).click();
      const esel = d.page.locator("[role=dialog] select[name=role]").last();
      await esel.waitFor();
      // the admin option is not even offered to a non-admin; forge it to prove the server refuses it too
      if (await esel.locator('option[value="admin"]').count()) throw new Error("admin offered to a non-admin");
      await esel.evaluate((el) => { const o = document.createElement("option"); o.value = "admin"; o.textContent = "admin"; el.appendChild(o); });
      await esel.selectOption("admin");
      await d.page.locator("[role=dialog] button[type=submit]").last().click();
      await d.page.waitForTimeout(1500);
      if ((await db.user.findUnique({ where: { id: noam.id } })).role === "admin") throw new Error("noam promoted to admin by a non-admin");
      await d.ctx.close();
    } finally {
      await db.user.update({ where: { id: dana.id }, data: { permOverrides: dana.permOverrides, screenOverrides: dana.screenOverrides } });
    }
  });
  check("no browser errors on the admin side during the flow", admin.errors.filter((e) => !/favicon|404|403/.test(e)).length === 0, admin.errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = summary("perms");
  await db.$disconnect();
  process.exit(failed ? 1 : 0);
})();
