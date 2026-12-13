// End-to-end check of the e-signature module, driven through a real browser:
// upload a PDF → place fields (who fills what) → send with sender pre-fill → supplier verifies by OTP, fills & signs
// → company fills & signs → final stamped PDF + audit page → tracking list, board, reminders, resend, decline.
const path = require("path");
const fs = require("fs");
const { PDFDocument, StandardFonts } = require("pdf-lib");
const { BASE, OUT, db, chromium, check, step, login, lastMail, otpFrom, linkFrom, pdfText, summary } = require("./lib");

const stamp = Date.now().toString().slice(-6);
const TPL = `QA Agreement ${stamp}`;
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `esign-${name}.png`), fullPage: true });

async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 1; p <= 2; p++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawText(`QA SERVICES AGREEMENT - page ${p} of 2`, { x: 56, y: 780, size: 16, font });
    for (let i = 0; i < 14; i++) page.drawText(`${i + 1}. Clause ${i + 1} of the uploaded agreement, page ${p}.`, { x: 56, y: 740 - i * 22, size: 11, font });
    if (p === 1) { page.drawText("Monthly fee:", { x: 56, y: 380, size: 11, font }); page.drawText("Purchase order no.:", { x: 56, y: 340, size: 11, font }); page.drawText("I accept the terms:", { x: 56, y: 300, size: 11, font }); }
    if (p === 2) page.drawText("Company remark:", { x: 56, y: 330, size: 11, font });
  }
  const file = path.join(OUT, `qa-agreement-${stamp}.pdf`);
  fs.writeFileSync(file, await doc.save());
  return file;
}

/** Drag a palette chip onto the PDF overlay at a point given in PDF points (origin bottom-left). */
async function place(page, type, xPt, yPt) {
  const chip = page.locator(`[data-palette="${type}"]`);
  const overlay = page.locator('[data-testid="pdf-overlay"]');
  const before = await page.locator("aside ul li").count();
  const cb = await chip.boundingBox(), ob = await overlay.boundingBox();
  const scale = ob.width / 595.28;
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await page.mouse.down();
  await page.mouse.move(ob.x + xPt * scale, ob.y + (841.89 - yPt) * scale, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction((n) => document.querySelectorAll("aside ul li").length === n + 1, before, { timeout: 5000 });
}
const setLabel = (page, text) => page.locator('[data-testid="inspector"] input.inp').first().fill(text);
const pickParty = (page, re) => page.locator(".seg button", { hasText: re }).first().click();

async function drawSignature(page) {
  await page.waitForSelector('[role="dialog"] canvas');
  const b = await page.locator('[role="dialog"] canvas').first().boundingBox();
  await page.mouse.move(b.x + 40, b.y + b.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(b.x + 40 + i * 12, b.y + b.height * (0.6 + 0.25 * Math.sin(i / 2)), { steps: 2 });
  await page.mouse.up();
  await page.click('[data-testid="adopt-signature"]');
}

(async () => {
  const browser = await chromium.launch();
  const pdfFile = await makePdf();
  const supplier = await db.supplier.findFirst({ where: { status: "active", email: { not: null }, contracts: { none: {} } }, orderBy: { number: "asc" } });
  check("fixture: an active supplier with an email and no contract exists", !!supplier, "none found");
  if (!supplier) { summary("esign"); process.exit(1); }

  const A = await login(browser, "alon@sabatier.demo", { viewport: { width: 1440, height: 1500 } });
  const page = A.page;
  let templateId = "", contractId = "", contractNumber = "";

  // ── 1. upload a PDF as a template ──
  await step("template: upload an existing PDF", async () => {
    await page.goto(BASE + "/contracts/templates/new");
    await page.fill("input[name=name]", TPL);
    await page.locator(".seg button", { hasText: /PDF/ }).click();
    await page.setInputFiles("input[name=file]", pdfFile);
    await Promise.all([page.waitForURL(/\/contracts\/templates\/c[a-z0-9]+(\?.*)?$/, { timeout: 30000 }), page.locator("button[type=submit]").last().click()]);
    templateId = new URL(page.url()).pathname.split("/").pop();
  });
  await step("editor: the uploaded PDF renders with 2 pages and default signature blocks", async () => {
    await page.waitForSelector('[data-testid="pdf-overlay"] canvas');
    const ind = await page.locator('[data-testid="page-indicator"]').innerText();
    if (!/2/.test(ind.split(/מתוך|of/)[1] || "")) throw new Error("page indicator: " + ind);
    // the editor opens on the page where the default fields were placed (the last one), with a banner saying so
    await page.waitForFunction(() => document.querySelectorAll("[data-field]").length === 6, null, { timeout: 8000 });
    const banner = await page.locator('[data-testid="placed-banner"]').innerText();
    if (!/6/.test(banner) || !/2/.test(banner)) throw new Error("placed banner: " + banner);
    await page.locator('[data-testid="placed-banner"] button[aria-label]').click();
    await page.locator("button", { hasText: /הקודם|Prev/ }).click();
    await page.waitForFunction(() => document.querySelectorAll("[data-field]").length === 0);
  });

  // ── 2. choose areas, what each holds, and who fills it ──
  await step("editor: sender party offers only pre-fill types", async () => {
    await pickParty(page, /השולח|Sender/);
    const types = await page.locator("[data-palette]").evaluateAll((els) => els.map((e) => e.getAttribute("data-palette")));
    if (types.includes("signature") || !types.includes("input") || !types.includes("checkbox")) throw new Error(types.join(","));
  });
  await step("editor: place a sender pre-fill text field on page 1", async () => {
    await place(page, "input", 250, 384);
    await setLabel(page, "Monthly fee");
  });
  await step("editor: place supplier text + checkbox fields on page 1", async () => {
    await pickParty(page, /^ספק$|^Supplier$/);
    await place(page, "input", 280, 344);
    await setLabel(page, "PO number");
    await place(page, "checkbox", 175, 304);
    await setLabel(page, "Accept terms");
    const how = await page.locator('[data-testid="field-how"]').innerText();
    if (!/ספק|Supplier/.test(how)) throw new Error("inspector does not say who fills: " + how);
  });
  await step("editor: place a company text field on page 2", async () => {
    await page.locator("button", { hasText: /הבא|Next/ }).first().click();
    await page.waitForFunction(() => document.querySelectorAll("[data-field]").length === 6);
    await pickParty(page, /מנהל ספקים|Company/);
    await place(page, "input", 260, 334);
    await setLabel(page, "Company remark");
  });
  await step("editor: move and resize a field with the mouse, nudge with the keyboard", async () => {
    const f = page.locator("[data-field]").last();
    const b = await f.boundingBox();
    await page.mouse.move(b.x + 10, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + 40, b.y + b.height / 2 + 6, { steps: 5 }); await page.mouse.up();
    const b2 = await f.boundingBox();
    if (Math.abs(b2.x - b.x - 30) > 3) throw new Error(`move: ${b.x} → ${b2.x}`);
    const h = f.locator("[data-resize]");
    const hb = await h.boundingBox();
    await page.mouse.move(hb.x + 4, hb.y + 4); await page.mouse.down(); await page.mouse.move(hb.x + 34, hb.y + 4, { steps: 4 }); await page.mouse.up();
    const b3 = await f.boundingBox();
    if (b3.width - b2.width < 20) throw new Error(`resize: ${b2.width} → ${b3.width}`);
    await page.keyboard.press("ArrowLeft");
  });
  await shot(page, "1-editor");
  await step("editor: save persists all 10 fields with party + type", async () => {
    await page.locator("button[type=submit]", { hasText: /שמירת התבנית|Save template/ }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("button[type=submit]")].some((b) => /•/.test(b.textContent || "")), null, { timeout: 15000 });
    for (let i = 0; i < 40 && JSON.parse((await db.contractTemplate.findUnique({ where: { id: templateId } })).fields).length !== 10; i++) await page.waitForTimeout(250);
    const t = await db.contractTemplate.findUnique({ where: { id: templateId } });
    const fields = JSON.parse(t.fields);
    const key = fields.map((f) => `${f.signer}:${f.type}:${f.page}`).sort().join(" ");
    for (const want of ["sender:input:0", "supplier:input:0", "supplier:checkbox:0", "company:input:1", "supplier:signature:1", "company:signature:1"]) if (!key.includes(want)) throw new Error(`missing ${want} in ${key}`);
    if (fields.length !== 10) throw new Error(`fields: ${fields.length}`);
    if (!t.basePdfPath || t.pageCount !== 2) throw new Error("base pdf / page count not stored");
  });
  await step("editor: reload shows the saved fields", async () => {
    await page.reload();
    await page.waitForSelector('[data-testid="pdf-overlay"] canvas');
    const total = await page.locator("aside ul li").count();
    if (total !== 10) throw new Error(`list shows ${total}`);
  });

  // ── 3. send: sender fills own fields ──
  await step("send: new contract asks the sender for the pre-fill field and requires it", async () => {
    await page.goto(BASE + "/contracts");
    await page.locator("button", { hasText: /חוזה חדש|New contract/ }).first().click();
    await page.locator('[role="dialog"] .seg button', { hasText: /מתבנית|From a template/ }).click();
    await page.selectOption("select[name=supplierId]", supplier.id);
    await page.selectOption("select[name=templateId]", templateId);
    const summary = await page.locator('[data-testid="send-summary"]').innerText();
    if (!summary.includes(supplier.email)) throw new Error("send summary lacks the recipient: " + summary);
    await page.waitForSelector('[data-testid="prefill"] input');
    const req = await page.locator('[data-testid="prefill"] input').first().getAttribute("required");
    if (req === null) throw new Error("pre-fill input is not required");
    await page.locator('[data-testid="prefill"] input').first().fill("ILS 12,345 / month");
    await Promise.all([page.waitForURL(/\/contracts\/c[a-z0-9]+$/, { timeout: 30000 }), page.locator('[role="dialog"] button[type=submit]').click()]);
    contractId = page.url().split("/").pop();
    const c = await db.contract.findUnique({ where: { id: contractId }, include: { signatures: true } });
    contractNumber = c.number;
    if (c.status !== "pending_supplier") throw new Error(c.status);
    if (JSON.parse(c.fields).length !== 10) throw new Error("field snapshot missing on the contract");
    const s1 = c.signatures.find((s) => s.order === 1);
    if (!s1.sentAt || s1.emailStatus !== "logged") throw new Error(`send tracking: ${s1.sentAt} ${s1.emailStatus}`);
  });
  await step("send: sender value is stamped into the document that gets signed", async () => {
    const r = await page.request.get(`${BASE}/api/contracts/${contractId}/pdf`);
    const { pages, text } = await pdfText(await r.body());
    if (pages !== 2 || !text.includes("12,345")) throw new Error(`pages ${pages}; has value: ${text.includes("12,345")}`);
  });
  await step("board: the contract sits in 'sent · not opened'", async () => {
    await page.goto(BASE + "/contracts?tab=board");
    await page.waitForSelector('[data-testid="sign-board"]');
    if (!(await page.locator(`[data-card="${contractNumber}"][data-stage="sent"]`).count())) throw new Error("card not in column 'sent'");
  });
  await shot(page, "2-board");
  await step("tracking: recipient listed as 'sent', next signer as 'waiting'", async () => {
    await page.goto(BASE + "/contracts?tab=tracking&q=" + contractNumber);
    const ds = await page.locator("[data-track]").evaluateAll((els) => els.map((e) => e.getAttribute("data-delivery")).sort());
    if (ds.join(",") !== "sent,waiting") throw new Error(ds.join(","));
    if (!(await page.locator('[data-testid="mail-log"] li').count())) throw new Error("email log empty");
  });
  await step("tracking: suppliers that were never sent a contract are listed (and exclude this one)", async () => {
    await page.goto(BASE + "/contracts?tab=tracking");
    const html = await page.locator('[data-testid="no-contract"]').innerText();
    if (html.includes(supplier.number)) throw new Error("supplier with a contract still listed");
    const left = await db.supplier.count({ where: { status: { in: ["active", "signature", "review", "hold", "missing", "onboarding"] }, contracts: { none: {} } } });
    const shown = await page.locator('[data-testid="no-contract"] li').count();
    if (left !== shown) throw new Error(`db ${left} vs shown ${shown}`);
  });
  await shot(page, "3-tracking");

  // ── 4. the supplier ──
  const mail = await lastMail(supplier.email, /\/sign\//);
  const link = linkFrom(mail, "/sign/");
  check("email: signing request with a personal link reached the supplier's address", !!link, "no /sign/ link in outbox");
  const anon = await browser.newContext({ viewport: { width: 1280, height: 950 }, locale: "he-IL" });
  const sp = await anon.newPage();
  const spErrors = [];
  sp.on("pageerror", (e) => spErrors.push(e.message));
  await step("security: the document is not served before identity verification", async () => {
    const r = await anon.request.get(BASE + link.replace("/sign/", "/api/sign/") + "/pdf");
    if (r.status() !== 403) throw new Error("status " + r.status());
  });
  await step("supplier: wrong code is rejected, right code verifies", async () => {
    await sp.goto(BASE + link);
    await sp.locator("button[type=submit]").first().click();
    await sp.waitForSelector("input[name=code]");
    await sp.fill("input[name=code]", "000000");
    await sp.locator("button[type=submit]").last().click();
    await sp.waitForSelector(".err");
    const code = otpFrom(await lastMail(supplier.email, /code/i));
    await sp.fill("input[name=code]", code);
    await sp.locator("button[type=submit]").last().click();
    await sp.waitForSelector("[data-sign-field]", { timeout: 30000 });
  });
  await step("supplier: sees only own fields on the document (5), signing is blocked until filled", async () => {
    const types = await sp.locator("[data-sign-field]").evaluateAll((els) => els.map((e) => e.getAttribute("data-type")).sort());
    if (types.join(",") !== "checkbox,date,input,name,signature") throw new Error(types.join(","));
    if (!(await sp.locator("button[type=submit]").last().isDisabled())) throw new Error("submit enabled with empty fields");
    const prog = await sp.locator('[data-testid="fields-progress"]').innerText();
    if (!/3/.test(prog)) throw new Error("progress: " + prog);
  });
  await step("tracking: opening the document is recorded (board → 'opened')", async () => {
    const s = await db.signature.findFirst({ where: { contractId, order: 1 } });
    if (!s.viewedAt) throw new Error("viewedAt not set");
    await page.goto(BASE + "/contracts?tab=board");
    if (!(await page.locator(`[data-card="${contractNumber}"][data-stage="viewed"]`).count())) throw new Error("card not in column 'viewed'");
  });
  await step("security: server refuses a signature when a required field is empty", async () => {
    await sp.locator('[data-sign-field][data-type="signature"]').click();
    await drawSignature(sp);
    await sp.check("input[name=consent]");
    await sp.evaluate(() => { const b = [...document.querySelectorAll("button[type=submit]")].pop(); b.disabled = false; b.removeAttribute("disabled"); b.click(); });
    await sp.waitForSelector('[role="status"]');
    const s = await db.signature.findFirst({ where: { contractId, order: 1 } });
    if (s.status !== "pending") throw new Error("signature was accepted without required fields");
  });
  await step("supplier: fill text, tick checkbox, sign", async () => {
    await sp.click('[data-testid="next-field"]');
    await sp.locator('[data-sign-field][data-type="input"]').fill("PO-7781");
    await sp.locator('[data-sign-field][data-type="checkbox"]').click();
    const prog = await sp.locator('[data-testid="fields-progress"]').innerText();
    if (!/✓/.test(prog)) throw new Error("progress: " + prog);
    await sp.screenshot({ path: path.join(OUT, "esign-4-supplier-sign.png"), fullPage: true });
    await sp.locator("button[type=submit]").last().click();
    await sp.waitForFunction(() => /חתמת על המסמך|You signed/.test(document.body.innerText), null, { timeout: 30000 });
    const s = await db.signature.findFirst({ where: { contractId, order: 1 } });
    const v = JSON.parse(s.fieldValues);
    if (s.status !== "signed" || !s.otpVerified || !s.ip || !s.docHash || !Object.values(v).includes("PO-7781") || !Object.values(v).includes("1")) throw new Error(JSON.stringify({ st: s.status, v }));
  });
  check("supplier page: no browser errors", spErrors.length === 0, spErrors.join(" | "));

  // ── 5. the company ──
  await step("company: notified, board shows 'awaiting company' with a Sign action", async () => {
    await page.goto(BASE + "/contracts?tab=board");
    const card = page.locator(`[data-card="${contractNumber}"][data-stage="company"]`);
    if (!(await card.count())) throw new Error("card not in column 'company'");
    if (!(await card.locator(`a[href="/contracts/${contractId}/sign"]`).count())) throw new Error("no sign action on the card");
    const n = await db.notification.findFirst({ where: { link: `/contracts/${contractId}` }, orderBy: { createdAt: "desc" } });
    if (!n) throw new Error("no in-app notification");
  });
  await step("company: reviews the supplier's entries before signing (progress document)", async () => {
    const r = await page.request.get(`${BASE}/api/contracts/${contractId}/pdf`);
    const { text } = await pdfText(await r.body());
    if (!text.includes("PO-7781") || !text.includes("12,345")) throw new Error("supplier / sender values missing from the progress PDF");
  });
  await step("company: fills own field, types a signature, signs → contract active", async () => {
    await page.goto(`${BASE}/contracts/${contractId}/sign`);
    await page.waitForSelector("[data-sign-field]");
    const types = await page.locator("[data-sign-field]").evaluateAll((els) => els.map((e) => e.getAttribute("data-type")).sort());
    if (types.join(",") !== "date,input,name,signature") throw new Error(types.join(","));
    await page.locator('[data-sign-field][data-type="input"]').fill("Approved Net45");
    await page.locator('[data-sign-field][data-type="signature"]').click();
    await page.locator('[role="dialog"] .seg button').nth(1).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="adopt-signature"]').disabled);
    await page.click('[data-testid="adopt-signature"]');
    await page.check("input[name=consent]");
    await shot(page, "5-company-sign");
    await Promise.all([page.waitForURL(new RegExp(`/contracts/${contractId}$`), { timeout: 40000 }), page.locator("button[type=submit]").last().click()]);
    const c = await db.contract.findUnique({ where: { id: contractId } });
    if (c.status !== "active" || !c.finalPdfPath || !c.sha256) throw new Error(JSON.stringify({ status: c.status, final: !!c.finalPdfPath }));
  });
  await step("final PDF: every party's values + audit page, hash matches the stored SHA-256", async () => {
    const r = await page.request.get(`${BASE}/api/contracts/${contractId}/pdf`);
    const buf = await r.body();
    fs.writeFileSync(path.join(OUT, `esign-final-${stamp}.pdf`), buf);
    const { pages, text } = await pdfText(buf);
    for (const want of ["12,345", "PO-7781", "Approved Net45", "Audit trail", supplier.email]) if (!text.includes(want)) throw new Error(`final PDF lacks "${want}"`);
    if (pages !== 3) throw new Error(`pages ${pages}`);
    const c = await db.contract.findUnique({ where: { id: contractId } });
    const sha = require("crypto").createHash("sha256").update(buf).digest("hex");
    if (sha !== c.sha256) throw new Error("sha256 mismatch");
  });
  await step("contract page: signed state, signers, audit trail render", async () => {
    await page.waitForSelector("canvas[data-pdf-page]");
    await page.waitForTimeout(1200);
    await shot(page, "6-contract-signed");
    const body = await page.locator("main").innerText();
    if (!/2\/2/.test(body)) throw new Error("signers 2/2 not shown");
    const ev = await db.auditEvent.findMany({ where: { entityId: contractId }, select: { action: true } });
    const acts = ev.map((e) => e.action);
    for (const a of ["contract.created", "contract.sent", "contract.otp", "contract.viewed", "contract.signed", "contract.completed"]) if (!acts.includes(a)) throw new Error("audit lacks " + a);
  });
  await step("supplier: receives the signed copy and can download it from the same link", async () => {
    const m = await lastMail(supplier.email, /נחתם/);
    if (!m) throw new Error("no completion email");
    await sp.goto(BASE + link);
    await sp.waitForSelector('a[href*="download=1"]');
    const r = await anon.request.get(BASE + link.replace("/sign/", "/api/sign/") + "/pdf");
    if (r.status() !== 200 || (await pdfText(await r.body())).pages !== 3) throw new Error("signed copy not served");
  });
  await step("board + tracking: contract ends in 'fully signed', both recipients 'signed'", async () => {
    await page.goto(BASE + "/contracts?tab=board");
    if (!(await page.locator(`[data-card="${contractNumber}"][data-stage="signed"]`).count())) throw new Error("card not in 'signed'");
    await page.goto(BASE + "/contracts?tab=tracking&d=signed&q=" + contractNumber);
    if ((await page.locator("[data-track]").count()) !== 2) throw new Error("expected 2 signed recipients");
  });
  await step("template edits do not move fields of a contract that was already sent (snapshot)", async () => {
    await db.contractTemplate.update({ where: { id: templateId }, data: { fields: "[]" } });
    const c = await db.contract.findUnique({ where: { id: contractId } });
    if (JSON.parse(c.fields).length !== 10) throw new Error("snapshot lost");
    await db.contractTemplate.update({ where: { id: templateId }, data: { fields: c.fields } });
  });

  // ── 6. reminder / resend / decline on a second contract ──
  const sup2 = await db.supplier.findFirst({ where: { status: "active", email: { not: null }, id: { not: supplier.id }, contracts: { none: {} } }, orderBy: { number: "asc" } });
  let c2 = "", n2 = "";
  await step("second contract: send via 'send contract' next to a supplier without one", async () => {
    await page.goto(`${BASE}/contracts?tab=tracking&new=${sup2.id}`);
    await page.waitForSelector('[role="dialog"] select[name=supplierId]');
    if ((await page.inputValue("select[name=supplierId]")) !== sup2.id) throw new Error("supplier not preselected");
    await page.locator('[role="dialog"] .seg button', { hasText: /מתבנית|From a template/ }).click();
    await page.selectOption("select[name=templateId]", templateId);
    await page.locator('[data-testid="prefill"] input').first().fill("ILS 900");
    await Promise.all([page.waitForURL(/\/contracts\/c[a-z0-9]+$/, { timeout: 30000 }), page.locator('[role="dialog"] button[type=submit]').click()]);
    c2 = page.url().split("/").pop();
    n2 = (await db.contract.findUnique({ where: { id: c2 } })).number;
  });
  const oldLink = linkFrom(await lastMail(sup2.email, /\/sign\//), "/sign/");
  await step("reminder: counted and shown in tracking", async () => {
    await page.locator("button", { hasText: /תזכורת|Remind/ }).first().click();
    // poll the DB: a toast from an earlier step may still be on screen
    let s;
    for (let i = 0; i < 40; i++) { s = await db.signature.findFirst({ where: { contractId: c2, order: 1 } }); if (s.reminders >= 1) break; await page.waitForTimeout(250); }
    if (s.reminders !== 1 || !s.remindedAt) throw new Error("reminders " + s.reminders);
    const m = await lastMail(sup2.email, /תזכורת/);
    if (!m) throw new Error("no reminder email");
  });
  await step("resend: old link stops working, a new one is issued", async () => {
    page.once("dialog", (d) => d.accept());
    await page.locator("button", { hasText: /גרסה חדשה|new version/ }).first().click();
    // poll the outbox: the reminder's toast from the previous step may still be on screen
    let fresh = null;
    for (let i = 0; i < 60 && (!fresh || fresh === oldLink); i++) { await page.waitForTimeout(250); fresh = linkFrom(await lastMail(sup2.email, /\/sign\//), "/sign/"); }
    if (!fresh || fresh === oldLink) throw new Error("link not rotated");
    const p2 = await anon.newPage();
    await p2.goto(BASE + oldLink);
    const t = await p2.locator("main").innerText();
    await p2.close();
    if (!/אינו תקין|not valid/.test(t)) throw new Error("old link still works");
  });
  await step("decline: supplier refuses with a reason → contract closed, sender notified, resend offered", async () => {
    const fresh = linkFrom(await lastMail(sup2.email, /\/sign\//), "/sign/");
    const p2 = await anon.newPage();
    await p2.goto(BASE + fresh);
    await p2.locator("button[type=submit]").first().click();
    await p2.waitForSelector("input[name=code]");
    await p2.fill("input[name=code]", otpFrom(await lastMail(sup2.email, /code/i)));
    await p2.locator("button[type=submit]").last().click();
    await p2.waitForSelector("[data-sign-field]");
    await p2.locator("button", { hasText: /סירוב|Decline/ }).first().click();
    await p2.fill('[role="dialog"] textarea[name=reason]', "Fee is wrong");
    await p2.locator('[role="dialog"] button[type=submit]').click();
    await p2.waitForFunction(() => /נדחה|declined/i.test(document.body.innerText));
    await p2.close();
    const c = await db.contract.findUnique({ where: { id: c2 } });
    if (c.status !== "declined") throw new Error(c.status);
    await page.goto(BASE + "/contracts?tab=board");
    const card = page.locator(`[data-card="${n2}"][data-stage="closed"]`);
    if (!(await card.count())) throw new Error("declined card not in 'closed'");
    if (!(await card.locator("button", { hasText: /גרסה חדשה|new version/ }).count())) throw new Error("no resend on declined card");
  });

  // ── 7. New contract → "Upload PDF": upload, place fields, send — without keeping a template ──
  const sup3 = await db.supplier.findFirst({ where: { status: "active", email: { not: null }, id: { notIn: [supplier.id, sup2.id] }, contracts: { none: {} } }, orderBy: { number: "asc" } });
  let oneOffId = "";
  await step("upload & send: New contract opens on 'Upload PDF'; upload goes straight to field placement", async () => {
    if (!sup3) throw new Error("no third active supplier with an email and no contract");
    await page.goto(BASE + "/contracts");
    await page.locator("button", { hasText: /חוזה חדש|New contract/ }).first().click();
    await page.waitForSelector('[data-testid="upload-contract"]');
    await page.selectOption('[role="dialog"] select[name=supplierId]', sup3.id);
    await page.setInputFiles('[data-testid="upload-contract"] input[type=file]', pdfFile);
    await page.fill('[data-testid="upload-contract"] input[name=title]', `QA one-off ${stamp}`);
    await page.uncheck('[data-testid="upload-contract"] input[name=saveTemplate]');
    await Promise.all([page.waitForURL(/\/contracts\/templates\/c[a-z0-9]+\?.*send=/, { timeout: 30000 }), page.locator('[data-testid="upload-contract"] button[type=submit]').click()]);
    oneOffId = new URL(page.url()).pathname.split("/").pop();
    await page.waitForSelector('[data-testid="placed-banner"]');
    await page.waitForFunction(() => document.querySelectorAll("[data-field]").length === 6, null, { timeout: 8000 });
    const t = await db.contractTemplate.findUnique({ where: { id: oneOffId } });
    if (t.note !== "__one_off__" || t.pageCount !== 2) throw new Error(`template note ${t.note} pages ${t.pageCount}`);
  });
  await step("upload & send: save the fields → the send dialog shows the recipient, then sends", async () => {
    await Promise.all([page.waitForURL(/\/contracts\?.*tpl=/, { timeout: 30000 }), page.locator("button[type=submit]", { hasText: /שמירה והמשך לשליחה|Save & continue/ }).click()]);
    await page.waitForSelector('[data-testid="send-summary"]');
    const summary = await page.locator('[data-testid="send-summary"]').innerText();
    if (!summary.includes(sup3.email)) throw new Error("send summary lacks the recipient: " + summary);
    if ((await page.inputValue('[role="dialog"] select[name=supplierId]')) !== sup3.id) throw new Error("supplier not carried over");
    await Promise.all([page.waitForURL(/\/contracts\/c[a-z0-9]+$/, { timeout: 30000 }), page.locator('[role="dialog"] button[type=submit]').last().click()]);
    const c = await db.contract.findUnique({ where: { id: new URL(page.url()).pathname.split("/").pop() } });
    if (c.status !== "pending_supplier" || c.templateId !== oneOffId || c.supplierId !== sup3.id) throw new Error(`${c.status} ${c.templateId} ${c.supplierId}`);
    if (JSON.parse(c.fields).length !== 6) throw new Error("fields on the contract: " + JSON.parse(c.fields).length);
  });
  await step("upload & send: the one-off PDF is not listed among the templates", async () => {
    await page.goto(BASE + "/contracts?tab=templates");
    const body = await page.locator("main").innerText();
    if (body.includes(`QA one-off ${stamp}`)) throw new Error("one-off template listed");
  });
  await step("permissions: a role without contracts access cannot read the document", async () => {
    const R = await login(browser, "rotem@sabatier.demo");
    const r = await R.page.request.get(`${BASE}/api/contracts/${contractId}/pdf`);
    await R.ctx.close();
    if (r.status() !== 403) throw new Error("status " + r.status());
  });
  await step("mobile: signing workspace fits a 390px phone without horizontal overflow", async () => {
    const fresh = linkFrom(await lastMail(sup2.email, /\/sign\//), "/sign/");
    const m = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    const mp = await m.newPage();
    await mp.goto(BASE + fresh);
    const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await mp.screenshot({ path: path.join(OUT, "esign-7-mobile.png") });
    await m.close();
    if (over > 2) throw new Error(`overflow ${over}px`);
  });
  check("internal pages: no browser errors during the flow", A.errors.length === 0, A.errors.slice(0, 4).join(" | "));

  await browser.close();
  const failed = summary("esign");
  await db.$disconnect();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
