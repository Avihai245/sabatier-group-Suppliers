// Supplier portal journey on a phone (390×844), against a running server with the demo seed:
// sign in by e-mailed code (deep link kept through sign-in) → submit a request with a PDF (fields read from it) → see it
// in supplier language → fix and resubmit a returned request → upload a receipt (prefilled from the PDF) → the
// "too many codes" answer, identical for a registered and an unregistered address. Also: the resend countdown reads
// "1:00", a new attempt clears the form's earlier error toasts, the duplicate line names the twin (with or without a
// flag ref), an approved card says "צפוי" once, the receipt amount-gap warning, the public upload link reads the
// receipt file, and the bank-change e-mail says "פנו מיד ל…".
// Arrange steps that belong to the company side (returning a request, a paid payment still owing a receipt) are done
// directly in the database, the same way the engine records them.
const path = require("path");
const fs = require("fs");
const { BASE, OUT, db, chromium, check, step, lastMail, otpFrom, summary } = require("./lib");

const EMAIL = "billing@urbanmedia.co.il";
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "he-IL" };
const shot = (p, name) => p.screenshot({ path: path.join(OUT, `portal-${name}.png`), fullPage: true }).catch(() => {});
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const mainText = (p) => p.locator("main").innerText({ timeout: 15000 }).catch((e) => { throw new Error(`${p.url()}: ${e.message.split("\n")[0]}`); });
const today = () => new Date().toISOString().slice(0, 10);
const ddmmyyyy = (iso) => iso.split("-").reverse().join("/");

/** A text PDF laid out like an HTML-rendered Israeli invoice (numbers to the left of their labels once extracted). */
async function makePdf(browser, file, { title, no, date, before, vat, total }) {
  const p = await browser.newPage();
  await p.setContent(`<html dir="rtl" lang="he"><body style="font-family:DejaVu Sans,Arial;padding:40px;font-size:16px">
    <h2>אורבן מדיה בע"מ</h2><div>ח.פ. 514123456 · רח' הברזל 3, תל אביב</div><hr>
    <h1>${title} מספר ${no}</h1><div>תאריך: ${date}</div><div>לכבוד: סבתייר גרופ בע"מ</div>
    <p>סה"כ לפני מע"מ: ${before} ₪</p><p>מע"מ 18%: ${vat} ₪</p><p><b>סה"כ לתשלום: ${total} ₪</b></p></body></html>`);
  await p.pdf({ path: file, format: "A4" });
  await p.close();
}

async function codeFor(email, since) {
  for (let i = 0; i < 20; i++) {
    const m = await lastMail(email, /קוד|code/i);
    if (m && m.createdAt >= since) return m;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

(async () => {
  const browser = await chromium.launch();
  const sup = await db.supplier.findFirst({ where: { email: EMAIL }, include: { organization: true } });
  const run = Date.now().toString().slice(-6);
  const invNo = `QA${run}`;
  const invPdf = path.join(OUT, `portal-invoice-${run}.pdf`);
  const rcpPdf = path.join(OUT, `portal-receipt-${run}.pdf`);
  // a different amount on every run, so a re-run is not (rightly) held as a possible duplicate of the previous one
  const before = 600 + (Number(run) % 397), vat = Math.round(before * 18) / 100, total = before + vat;
  const fmt = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  await makePdf(browser, invPdf, { title: "חשבונית מס", no: invNo, date: ddmmyyyy(today()), before: fmt(before), vat: fmt(vat), total: fmt(total) });

  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // ── 1 · sign in by code, deep link kept ──
  await step("deep link to /portal/payments asks to sign in and keeps the destination", async () => {
    await page.goto(BASE + "/portal/payments");
    await page.waitForURL(/\/portal\/login/);
    return /next=%2Fportal%2Fpayments/.test(page.url()) || page.url().includes("next=/portal/payments");
  });
  await step("login form validates in the UI language (no browser bubble)", async () => {
    await page.fill("input[name=email]", "not-an-email");
    await page.click("button[type=submit]");
    await page.waitForSelector("text=כתובת האימייל לא תקינה", { timeout: 10000 });
    return true;
  });
  let sentAt = new Date();
  await step("code requested: same neutral answer, code step shown with a resend countdown", async () => {
    sentAt = new Date(Date.now() - 1000);
    await page.fill("input[name=email]", EMAIL);
    await page.click("button[type=submit]");
    await page.waitForSelector("input[name=code]");
    await shot(page, "01-code");
    return (await page.locator("text=שליחת קוד חדש בעוד").count()) > 0;
  });
  await step("resend countdown reads 1:00 → 0:59 (minutes:seconds, never 0:60)", async () => {
    const t = (await page.locator("button:has-text('שליחת קוד חדש בעוד') .num").first().innerText()).trim();
    if (!/^(1:00|0:[0-5]\d)$/.test(t)) throw new Error("countdown " + t);
    return true;
  });
  const mail = await codeFor(EMAIL, sentAt);
  check("code e-mail names the organization, the purpose and the code in the subject", mail && mail.subject.includes(sup.organization.name) && /קוד כניסה לפורטל הספקים: \d{6}/.test(mail.subject), mail && mail.subject);
  check("code e-mail says what to do if it wasn't you", mail && /לא ביקשתם/.test(mail.html), "");
  await step("six digits sign in by themselves and land on the deep-linked page", async () => {
    const code = otpFrom(mail);
    await page.fill("input[name=code]", code);
    await page.waitForURL(/\/portal\/payments/, { timeout: 20000 });
    return true;
  });
  check("the code cannot be used twice", (await db.portalOtp.count({ where: { email: EMAIL, purpose: "login", refId: null, used: false } })) === 0);

  // ── 2 · submit a request with a PDF ──
  let reqNo = null, reqId = null;
  await step("new request: the PDF fills the fields and says what was read", async () => {
    await page.goto(BASE + "/portal/new");
    await page.setInputFiles("input[name=upload]", invPdf);
    await page.waitForSelector("text=זוהו", { timeout: 20000 });
    const no = await page.inputValue("input[name=invoiceNumber]");
    const read = await page.inputValue("input[name=amountBeforeVat]");
    await shot(page, "02-new-read");
    if (no !== invNo) throw new Error(`invoice number read as ${no}`);
    if (Number(read) !== before) throw new Error(`amount read as ${read}`);
    return (await page.locator("text=/זוהו: .*/").count()) > 0;
  });
  await step("project field offers only this month's budgets with room (none at ₪0)", async () => {
    const opts = await page.locator("select[name=budgetId] option").allInnerTexts();
    if (opts.some((o) => /קמפוס/.test(o))) throw new Error("a full budget is offered: " + opts.join(" | "));
    const val = (await page.locator("select[name=budgetId] option").evaluateAll((os) => os.map((o) => o.value))).find((v, i, a) => v && opts[a.indexOf(v)] && /פארמה/.test(opts[a.indexOf(v)]));
    await page.selectOption("select[name=budgetId]", val);
    return opts.length >= 1;
  });
  await step("submitted: success screen states the terms and the expected payment date", async () => {
    await page.click("button[type=submit]:has-text('הגשת הדרישה')");
    await page.waitForSelector("text=הדרישה הוגשה", { timeout: 30000 });
    await shot(page, "03-submitted");
    const body = await mainText(page);
    reqNo = (body.match(/PAY-\d{4}-\d+/) || [])[0];
    return /לפי שוטף\+\d+ · תשלום צפוי עד/.test(body) && !!reqNo;
  });
  const req = reqNo ? await db.paymentRequest.findFirst({ where: { number: reqNo } }) : null;
  reqId = req && req.id;
  check("request stored with the file read from the PDF", req && req.invoiceNumber === invNo && Math.abs(req.total - total) < 0.01, req && `${req.invoiceNumber} ${req.total}`);
  const recv = reqNo ? await lastMail(EMAIL, new RegExp(`קיבלנו את דרישה ${reqNo}`)) : null;
  check("supplier e-mail 'קיבלנו את דרישה PAY-…' links to the request in the portal", recv && recv.html.includes(`/portal/requests/${reqId}`), recv ? recv.subject : "no mail");

  // ── 3 · the request in supplier language ──
  await step("my requests: status in supplier words with the step and who has it", async () => {
    await page.goto(BASE + "/portal/requests");
    const card = page.locator("a", { hasText: reqNo }).first();
    const t = await card.innerText();
    await shot(page, "04-requests");
    if (!/בבדיקת החברה( · שלב \d+ מתוך \d+)?/.test(t)) throw new Error(t.replace(/\s+/g, " "));
    return /אצל /.test(t);
  });
  await step("a request under a duplicate check reads 'בבדיקה נוספת' and names the invoice it resembles", async () => {
    const ex = await db.paymentRequest.findFirst({ where: { supplierId: sup.id, status: "exception", invoiceNumber: "23455-B" } });
    if (!ex) return true; // nothing seeded in this state
    await page.goto(BASE + `/portal/requests/${ex.id}`);
    const t = await mainText(page);
    await shot(page, "05-extra-check");
    if (!/בבדיקה נוספת/.test(t)) throw new Error("status: " + t.slice(0, 200));
    if (!/נראית דומה לחשבונית 23455 /.test(t)) throw new Error("no twin line: " + t.slice(0, 300));
    // a flag without a ref falls back to the request the duplicate exception matched on
    const flags = ex.flags;
    await db.paymentRequest.update({ where: { id: ex.id }, data: { flags: JSON.stringify(JSON.parse(flags).map(({ ref, ...f }) => f)) } });
    try {
      await page.reload();
      const t2 = await mainText(page);
      if (!/נראית דומה לחשבונית 23455 /.test(t2)) throw new Error("no fallback twin line: " + t2.slice(0, 300));
    } finally { await db.paymentRequest.update({ where: { id: ex.id }, data: { flags } }); }
    return true;
  });
  await step("an approved request card says when it will be paid once (no second 'צפוי עד' line)", async () => {
    const r = await db.paymentRequest.findFirst({ where: { supplierId: sup.id, invoiceNumber: "23455" } });
    if (!r) return true;
    const was = { status: r.status, dueDate: r.dueDate };
    await db.paymentRequest.update({ where: { id: r.id }, data: { status: "approved", dueDate: new Date(Date.now() + 10 * 86400000) } });
    try {
      await page.goto(BASE + "/portal/requests");
      const t = await page.locator("a", { hasText: r.number }).first().innerText();
      await shot(page, "05b-approved-card");
      if (!/אושרה · צפוי להיות משולם עד \d\d\.\d\d/.test(t)) throw new Error(t.replace(/\s+/g, " "));
      return (t.match(/צפוי/g) || []).length === 1;
    } finally { await db.paymentRequest.update({ where: { id: r.id }, data: was }); }
  });

  // ── 4 · returned for a fix → fix and resubmit (arrange: the company returns it, as decide() records it) ──
  if (reqId) {
    await db.approvalStep.updateMany({ where: { requestId: reqId, decision: { in: ["pending", "approved"] } }, data: { decision: "cancelled" } });
    await db.paymentRequest.update({ where: { id: reqId }, data: { status: "changes" } });
    if (req.budgetId) await db.supplierBudget.update({ where: { id: req.budgetId }, data: { used: { decrement: req.amountBeforeVat } } });
    await db.auditEvent.create({ data: { organizationId: sup.organizationId, actorName: "QA", action: "request.changes", entityType: "PaymentRequest", entityId: reqId, entityLabel: reqNo, before: JSON.stringify({ step: "manager" }), after: JSON.stringify({ decision: "changes", comment: "נא לתקן את תאריך החשבונית" }), source: "UI" } });
  }
  await step("returned request: notice with a jump to the fix form, which includes the invoice date", async () => {
    await page.goto(BASE + `/portal/requests/${reqId}`);
    await page.waitForSelector("text=לתיקון ↓");
    await page.click("text=לתיקון ↓");
    await page.waitForSelector("#fix input[name=invoiceDate]");
    await shot(page, "06-fix");
    return true;
  });
  await step("a new submit attempt clears the form's earlier error toast (one toast, the latest reason)", async () => {
    const toasts = page.locator("div.fixed[aria-live=polite] > [role=status]", { hasText: "ההגשה החוזרת לא בוצעה" });
    const keep = await page.inputValue("#fix input[name=invoiceNumber]");
    await page.fill("#fix input[name=invoiceNumber]", "");
    await page.click("#fix button[type=submit]");
    await toasts.first().waitFor({ timeout: 15000 });
    const keepAmt = await page.inputValue("#fix input[name=amountBeforeVat]");
    await page.fill("#fix input[name=invoiceNumber]", keep);
    await page.fill("#fix input[name=amountBeforeVat]", "");
    await page.click("#fix button[type=submit]");
    await page.locator("div.fixed[aria-live=polite] > [role=status]", { hasText: "נדרש סכום" }).first().waitFor({ timeout: 15000 });
    const n = await toasts.count();
    const t = n ? await toasts.first().innerText() : "";
    await shot(page, "06b-one-toast");
    await page.fill("#fix input[name=amountBeforeVat]", keepAmt);
    if (n !== 1 || /נדרש מספר חשבונית/.test(t)) throw new Error(`${n} toasts: ${t}`);
    return true;
  });
  const newDate = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  await step("fix and resubmit: back with the company, invoice date updated", async () => {
    await page.fill("#fix input[name=invoiceDate]", newDate);
    await page.click("#fix button[type=submit]");
    await page.waitForFunction(() => !document.querySelector("#fix"), null, { timeout: 30000 });
    const r = await db.paymentRequest.findUnique({ where: { id: reqId } });
    const t = await mainText(page);
    await shot(page, "07-resubmitted");
    if (r.invoiceDate.toISOString().slice(0, 10) !== newDate) throw new Error("invoice date " + r.invoiceDate.toISOString());
    return r.status !== "changes" && /בבדיקת החברה/.test(t);
  });

  await step("a request entered by company staff and returned is not offered to the supplier for a fix", async () => {
    const own = await db.paymentRequest.findFirst({ where: { supplierId: sup.id, status: "manager" } });
    if (!own) return true;
    const was = { status: own.status, source: own.source };
    await db.paymentRequest.update({ where: { id: own.id }, data: { status: "changes", source: "internal" } });
    try {
      await page.goto(BASE + `/portal/requests/${own.id}`);
      const t = await mainText(page);
      await shot(page, "07b-internal-returned");
      if (!t.includes("הדרישה הוחזרה לגורם בחברה שהזין אותה")) throw new Error("no explanation: " + t.slice(0, 200));
      if (await page.locator("#fix").count()) throw new Error("fix form offered");
      await page.goto(BASE + "/portal");
      if ((await mainText(page)).includes(`נדרש תיקון בדרישה ${own.number}`)) throw new Error("home asks the supplier to fix it");
      return true;
    } finally { await db.paymentRequest.update({ where: { id: own.id }, data: was }); }
  });

  // ── 5 · receipt for a paid payment (arrange: the payment still owes its receipt) ──
  const pay = await db.payment.findFirst({ where: { request: { supplierId: sup.id }, status: "paid" }, include: { request: true } });
  if (pay) {
    await db.payment.update({ where: { id: pay.id }, data: { receiptStatus: "missing", receiptDocNo: null, receiptDate: null, receiptAmount: null, receiptDocId: null } });
    await makePdf(browser, rcpPdf, { title: "קבלה", no: `R-${run}`, date: ddmmyyyy(today()), before: (pay.request.amountBeforeVat).toLocaleString("en-US", { minimumFractionDigits: 2 }), vat: pay.request.vatAmount.toLocaleString("en-US", { minimumFractionDigits: 2 }), total: pay.request.total.toLocaleString("en-US", { minimumFractionDigits: 2 }) });
  }
  await step("payments: each payment shows invoice · withheld · transferred", async () => {
    await page.goto(BASE + "/portal/payments");
    const t = await mainText(page);
    return /חשבונית ₪[\d,]+/.test(t) && /הועבר ₪[\d,]+/.test(t);
  });
  await step("receipt upload: amount defaults to gross, number/date prefilled from the PDF, recorded", async () => {
    if (!pay) return true;
    await page.locator(`[data-anchor=p-${pay.id}] button:visible:has-text('העלאת קבלה')`).first().click();
    const dlg = page.locator("[role=dialog]");
    const gross = await dlg.locator("input[name=amount]").inputValue();
    if (Math.abs(Number(gross) - pay.request.total) > 1) throw new Error(`amount default ${gross}, gross ${pay.request.total}`);
    await dlg.locator("input[name=file]").setInputFiles(rcpPdf);
    await dlg.locator("text=הפרטים זוהו מהקובץ").waitFor({ timeout: 20000 });
    const no = await dlg.locator("input[name=docNo]").inputValue();
    await shot(page, "08-receipt");
    if (no !== `R-${run}`) throw new Error("doc no read as " + no);
    // amount = invoice gross → no warning; a different amount → the warning, which can still be sent
    if (await dlg.locator("[data-testid=amount-gap]").count()) throw new Error("gap warning on the gross amount");
    const read = await dlg.locator("input[name=amount]").inputValue();
    await dlg.locator("input[name=amount]").fill(String(Math.round(pay.request.total) + 250));
    await dlg.locator("[data-testid=amount-gap]").waitFor({ timeout: 5000 });
    const gapText = await dlg.locator("[data-testid=amount-gap]").innerText();
    await shot(page, "08b-receipt-gap");
    if (!/הסכום שונה מסכום החשבונית/.test(gapText)) throw new Error("gap text: " + gapText);
    await dlg.locator("input[name=amount]").fill(read);
    if (await dlg.locator("[data-testid=amount-gap]").count()) throw new Error("gap warning stays after restoring the amount");
    await dlg.locator("button[type=submit]").click();
    await dlg.waitFor({ state: "detached", timeout: 20000 });
    const p2 = await db.payment.findUnique({ where: { id: pay.id } });
    return p2.receiptStatus === "received" && p2.receiptDocNo === `R-${run}`;
  });

  // ── 5b · bank change: code → new account → every address hears "not you? contact … right away" ──
  await step("bank change: verified by code, sent for verification, e-mail says 'פנו מיד ל…'", async () => {
    if (await db.bankAccount.findFirst({ where: { supplierId: sup.id, status: "pending" } })) return true;
    await page.goto(BASE + "/portal/bank");
    const since = new Date(Date.now() - 1000);
    await page.click("button:has-text('שליחת קוד אימות')");
    await page.waitForSelector("input[name=code]");
    const m = await codeFor(EMAIL, since);
    await page.fill("input[name=code]", otpFrom(m));
    await page.click("button[type=submit]:has-text('אימות')");
    await page.waitForSelector("input[name=accountNumber]", { timeout: 15000 });
    await page.selectOption("[data-field=bankName] select", "12");
    await page.fill("input[name=branch]", "612");
    await page.fill("input[name=accountNumber]", `55${run}`);
    await page.setInputFiles("input[name=file]", rcpPdf);
    await page.click("button[type=submit]:has-text('שליחת הבקשה לאימות')");
    // the confirmation, or (after the refresh) the page's own "pending change" card
    await page.waitForFunction(() => /הבקשה נשלחה לאימות צוות הכספים|בקשת שינוי ממתינה/.test(document.body.innerText), null, { timeout: 20000 }).catch(async (e) => { await shot(page, "11-bank-failed"); throw e; });
    await shot(page, "11-bank-sent");
    const mail = await lastMail(EMAIL, /שינוי פרטי הבנק/);
    const text = mail ? mail.html.replace(/<[^>]+>/g, "") : "";
    if (!/לא אתם\? פנו מיד ל/.test(text) || /התקשרו/.test(text)) throw new Error("mail: " + text.slice(0, 400));
    if (!/Not you\? Contact .+ right away/.test(text)) throw new Error("mail (en): " + text.slice(-300));
    return true;
  });

  check("phone screens have no horizontal overflow", await noOverflow(page));
  check("no browser errors on the journey", errors.length === 0, errors[0]);
  await ctx.close();

  // ── 5c · the public receipt link (not signed in) reads the file like the portal ──
  const link = await db.documentRequest.findFirst({ where: { token: "demo-receipt-technoflow", status: "pending" }, include: { supplier: true } });
  const owed = link ? await db.payment.findFirst({ where: { request: { supplierId: link.supplierId }, status: "paid", receiptStatus: "missing" }, include: { request: true } }) : null;
  const upPdf = path.join(OUT, `portal-upload-receipt-${run}.pdf`);
  await step("upload link: number, date and amount read from the receipt file; recorded", async () => {
    if (!link || !owed) return true;
    const r = owed.request;
    const f2 = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    await makePdf(browser, upPdf, { title: "קבלה", no: `RT-${run}`, date: ddmmyyyy(today()), before: f2(r.amountBeforeVat), vat: f2(r.vatAmount), total: f2(r.total) });
    const c = await browser.newContext(PHONE);
    const p = await c.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    try {
      await p.goto(BASE + "/upload/demo-receipt-technoflow");
      await p.selectOption("select[name=paymentId]", owed.id);
      await p.setInputFiles("input[name=file]", upPdf);
      await p.waitForSelector("text=הפרטים זוהו מהקובץ", { timeout: 20000 });
      const no = await p.inputValue("input[name=docNo]");
      const amt = Number(await p.inputValue("input[name=amount]"));
      await shot(p, "10-upload-link-read");
      if (no !== `RT-${run}`) throw new Error("doc no read as " + no);
      if (Math.abs(amt - r.total) > 0.01) throw new Error(`amount read as ${amt}, invoice ${r.total}`);
      if (await p.locator("[data-testid=amount-gap]").count()) throw new Error("gap warning on the gross amount");
      if (!(await noOverflow(p))) throw new Error("horizontal overflow");
      await p.click("button[type=submit]");
      await p.waitForSelector("text=המסמך התקבל", { timeout: 20000 });
      const p2 = await db.payment.findUnique({ where: { id: owed.id } });
      if (errs.length) throw new Error(errs[0]);
      return p2.receiptStatus === "received" && p2.receiptDocNo === `RT-${run}`;
    } finally { await c.close(); }
  });

  // ── 6 · too many codes: the same answer for a registered and an unregistered address ──
  const askUntilThrottled = async (email) => {
    const c = await browser.newContext(PHONE);
    const p = await c.newPage();
    let msg = null, n = 0;
    for (n = 1; n <= 7 && !msg; n++) {
      await p.goto(BASE + "/portal/login");
      await p.fill("input[name=email]", email);
      await p.click("button[type=submit]");
      await p.waitForSelector("input[name=code]");
      const w = p.locator(".notice-warn");
      if (await w.count()) msg = (await w.first().innerText()).trim();
    }
    if (msg) await shot(p, `09-throttled-${email.startsWith("nobody") ? "unregistered" : "registered"}`);
    await c.close();
    return { msg, n: n - 1 };
  };
  const other = await db.supplier.findFirst({ where: { portalEnabled: true, status: "active", NOT: { id: sup.id }, email: { not: null } }, orderBy: { createdAt: "desc" } });
  const reg = await askUntilThrottled(other.email);
  const unreg = await askUntilThrottled(`nobody-${run}@example.com`);
  check("too many code requests: the friendly message appears (registered address)", reg.msg && /כבר שלחנו כמה קודים לכתובת זו/.test(reg.msg) && reg.n <= 6, JSON.stringify(reg));
  check("…and the very same message for an unregistered address (no enumeration)", unreg.msg && reg.msg && unreg.msg.replace(/\d+/g, "#") === reg.msg.replace(/\d+/g, "#") && unreg.n === 6, JSON.stringify(unreg));
  check("the registered address never got more than 5 live codes", (await db.portalOtp.count({ where: { email: other.email.toLowerCase(), purpose: "login", refId: null, used: false, createdAt: { gt: new Date(Date.now() - 15 * 60000) } } })) <= 5);

  await browser.close();
  for (const f of [invPdf, rcpPdf, upPdf]) fs.rmSync(f, { force: true });
  process.exit(summary("Portal journey") ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
