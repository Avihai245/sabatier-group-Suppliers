/* Demo organization seeded from the hi-fi design data. Dates are relative to "now" so expiry, SLA and
   overdue logic is live. Run: npm run db:seed  (wipes the database first). */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { simpleDoc } from "../src/lib/pdf";
import { ROLE_DEFAULTS, ROLE_LABELS, ROLES } from "../src/lib/perms";

const db = new PrismaClient();
const UP = path.resolve(process.env.UPLOAD_DIR || "./storage");
const now = new Date();
const day = 86400000;
const daysAgo = (n: number) => new Date(now.getTime() - n * day);
const daysFromNow = (n: number) => new Date(now.getTime() + n * day);
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthOffset = (n: number) => ym(new Date(now.getFullYear(), now.getMonth() + n, 1));
const CUR = monthOffset(0), PREV = monthOffset(-1), PREV2 = monthOffset(-2), PREV3 = monthOffset(-3);
const Y = now.getFullYear();
const tok = () => crypto.randomBytes(18).toString("base64url");
let docN = 0, bnkN = 0, payN = 1180, conN = 20, excN = 0, trnN = 0;

async function storeFile(folder: string, name: string, buf: Buffer) {
  const rel = path.join(folder, "seed", `${crypto.randomUUID()}-${name}`);
  await fs.mkdir(path.join(UP, path.dirname(rel)), { recursive: true });
  await fs.writeFile(path.join(UP, rel), buf);
  return { rel, sha: crypto.createHash("sha256").update(buf).digest("hex"), size: buf.length };
}

async function main() {
  // wipe (order matters for FKs)
  for (const m of ["jobLease", "numberCounter", "webhookDelivery", "webhook", "apiKey", "integrationLog", "idempotencyKey", "savedView", "savedScenario", "savedReport", "portalOtp", "portalSession", "mediaMonthClose", "mediaBudgetLog", "mediaBudget", "adRule", "campaign", "adConnection", "supplierBudget", "cardcomTransaction", "clientReminder", "clientStatusLog", "clientField", "client", "partner", "recurringCommitment", "automationRule", "emailOutbox", "notificationPref", "notification", "auditEvent", "message", "exception", "payment", "paymentBatch", "approvalStep", "paymentRequest", "signature", "contract", "contractTemplate", "invitation", "formTemplate", "documentRequest", "document", "bankAccount", "supplierContact", "supplier", "roleConfig", "session", "user", "organization"] as const) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (db as any)[m].deleteMany();
  }
  await fs.rm(path.join(UP), { recursive: true, force: true });

  const org = await db.organization.create({
    data: {
      code: "ORG-0001", name: "סבתייר גרופ", nameEn: "Sabatier Group", legalId: "515000001", vatRate: 18, usdRate: 3.67,
      lockedMonth: PREV3, brandColor: "#7fabd6", defaultTerms: 30, budgetControl: true, setupDone: true,
      welcomeText: "שמחים לעבוד איתכם. מילוי הפרטים לוקח כ־6 דקות, ואפשר לצאת ולחזור.",
      welcomeTextEn: "We're glad to work with you. Filling in the details takes about 6 minutes, and you can leave and come back.",
      sourceAccounts: JSON.stringify([
        { id: "SA1", label: "לאומי (10) · 800 · ••••2210 — תפעולי", bank: "10", branch: "800", account: "11442210", currency: "ILS" },
        { id: "SA2", label: "פועלים (12) · 541 · ••••7788 — חו״ל", bank: "12", branch: "541", account: "33017788", currency: "USD" },
      ]),
      mediaAccess: "[]",
    },
  });
  const O = org.id;

  for (const r of ROLES) {
    const d = ROLE_DEFAULTS[r];
    await db.roleConfig.create({ data: { organizationId: O, role: r, labelHe: ROLE_LABELS[r][0], labelEn: ROLE_LABELS[r][1], screens: JSON.stringify(d.screens), sensitive: JSON.stringify(d.sensitive), actions: JSON.stringify(d.actions), approvalLimit: d.approvalLimit } });
  }

  const pw = await bcrypt.hash("Payrail2026!", 10);
  const mk = (code: string, name: string, email: string, role: string, extra: Record<string, unknown> = {}) =>
    db.user.create({ data: { organizationId: O, code, name, email, role, passwordHash: pw, ...extra } });
  const admin = await mk("USR-0001", "אביחי מנהל", "admin@sabatier.demo", "admin");
  const dana = await mk("USR-0002", "דנה לוי", "dana@sabatier.demo", "finmgr", { approvalLimit: 250000 });
  const uri = await mk("USR-0003", "אורי כהן", "uri@sabatier.demo", "dept", { departments: JSON.stringify(["infrastructure", "operations", "hr"]), approvalLimit: 80000 });
  const noam = await mk("USR-0004", "נועם בר", "noam@sabatier.demo", "dept", { departments: JSON.stringify(["marketing", "product", "legal"]), approvalLimit: 60000, delegateId: null });
  const michal = await mk("USR-0005", "מיכל ברנע", "michal@sabatier.demo", "clientmgr");
  const tomer = await mk("USR-0006", "תומר סלע", "tomer@sabatier.demo", "clientmgr", { permOverrides: JSON.stringify({ approve: false }) });
  const alon = await mk("USR-0007", "אלון פרידמן", "alon@sabatier.demo", "vendor");
  const rotem = await mk("USR-0008", "רותם גל", "rotem@sabatier.demo", "finteam");
  const ronit = await mk("USR-0009", "רונית שגיא", "ronit@sabatier.demo", "cfo", { approvalLimit: 1000000 });
  const ceo = await mk("USR-0010", "יואב סבתייר", "yoav@sabatier.demo", "ceo");
  const legal = await mk("USR-0011", "עו״ד הדר נוי", "hadar@sabatier.demo", "legal");
  await db.user.create({ data: { organizationId: O, code: "USR-0012", name: "שירן אבוטבול", email: "shiran@sabatier.demo", role: "viewer", status: "invited", inviteToken: tok() } });
  await db.user.update({ where: { id: uri.id }, data: { delegateId: noam.id } });
  await db.user.update({ where: { id: noam.id }, data: { delegateId: uri.id } });
  await db.organization.update({ where: { id: O }, data: { mediaAccess: JSON.stringify([dana.id, michal.id, admin.id]) } });

  for (const u of [admin, dana, uri, noam, rotem, alon, ronit]) {
    for (const [event, email, app, slack] of [["approval", 1, 1, 0], ["exception", 1, 1, 1], ["bank", 1, 1, 1], ["paid", 0, 1, 0], ["doc", 1, 1, 0], ["client", 1, 1, 1], ["contract", 1, 1, 0], ["budget", 1, 1, 0]] as const)
      await db.notificationPref.create({ data: { userId: u.id, event, email: !!email, app: !!app, slack: !!slack } });
  }

  // ───────── Templates ─────────
  const steps = (entity: string) => JSON.stringify([
    { key: "business", title: "פרטי העסק", titleEn: "Business details", fields: [
      { key: "legalName", label: "שם העסק הרשום", labelEn: "Registered business name", type: "text", required: true },
      { key: "legalId", label: entity === "foreign" ? "מספר רישום / EIN" : "ח.פ / ע.מ", labelEn: entity === "foreign" ? "Registration no. / EIN" : "Company / dealer ID", type: entity === "foreign" ? "text" : "israeli_id", required: true },
      { key: "entityType", label: "סוג עסק", labelEn: "Business type", type: "select", required: true, options: ["company", "licensed", "exempt", "foreign"] },
      { key: "address", label: "כתובת העסק", labelEn: "Business address", type: "text", required: true },
      // no withholding-rate / file-number questions: the withholding certificate is asked for in the documents step
      ...(entity === "foreign" ? [{ key: "taxCountry", label: "מדינת תושבות מס", labelEn: "Tax residence country", type: "text", required: true }] : []),
    ] },
    { key: "contact", title: "איש קשר", titleEn: "Contact", fields: [
      { key: "contactName", label: "שם מלא", labelEn: "Full name", type: "text", required: true },
      { key: "email", label: "אימייל", labelEn: "Email", type: "email", required: true },
      { key: "phone", label: "טלפון", labelEn: "Phone", type: "phone", required: true },
    ] },
    { key: "bank", title: "פרטי בנק", titleEn: "Bank details", fields: entity === "foreign" ? [
      { key: "bankName", label: "שם הבנק", labelEn: "Bank name", type: "text", required: true },
      { key: "iban", label: "IBAN / מספר חשבון", labelEn: "IBAN / account no.", type: "text", required: true },
      { key: "swift", label: "SWIFT", labelEn: "SWIFT", type: "text", required: true },
      { key: "holderName", label: "שם בעל החשבון", labelEn: "Account holder", type: "text", required: true },
    ] : [
      // rendered as the full Israeli bank picker (src/lib/banks.ts) with "another bank"; stored as "בנק לאומי (10)"
      { key: "bankName", label: "בנק", labelEn: "Bank", type: "text", required: true },
      { key: "branch", label: "סניף", labelEn: "Branch", type: "number", required: true },
      { key: "accountNumber", label: "מספר חשבון", labelEn: "Account number", type: "number", required: true },
      { key: "holderName", label: "שם בעל החשבון", labelEn: "Account holder", type: "text", required: true },
    ] },
    { key: "documents", title: "מסמכים", titleEn: "Documents", fields: [] },
    { key: "agreement", title: "הסכם", titleEn: "Agreement", fields: [] },
    { key: "review", title: "סקירה ושליחה", titleEn: "Review & submit", fields: [] },
  ]);
  const frmCompany = await db.formTemplate.create({ data: { organizationId: O, code: "FRM-001", name: "חברה בע״מ", nameEn: "Company Ltd", entityType: "company", note: "ספק ישראלי · ח.פ", steps: steps("company"), requiredDocs: JSON.stringify(["books", "incorporation", "bank_ownership"]) } });
  await db.formTemplate.create({ data: { organizationId: O, code: "FRM-002", name: "עוסק מורשה / פטור", nameEn: "Licensed / exempt dealer", entityType: "licensed", note: "עצמאי · ע.מ", steps: steps("licensed"), requiredDocs: JSON.stringify(["books", "bank_ownership"]) } });
  await db.formTemplate.create({ data: { organizationId: O, code: "FRM-003", name: "ספק חו״ל", nameEn: "Foreign supplier", entityType: "foreign", note: "W-8 / W-9 · SWIFT", steps: steps("foreign"), requiredDocs: JSON.stringify(["w8", "bank_ownership"]) } });

  const sigFields = JSON.stringify([
    { id: "f1", type: "name", signer: "supplier", page: 0, x: 330, y: 150, w: 190, h: 22, required: true, label: "שם מלא" },
    { id: "f2", type: "signature", signer: "supplier", page: 0, x: 330, y: 95, w: 190, h: 48, required: true, label: "חתימת ספק" },
    { id: "f3", type: "date", signer: "supplier", page: 0, x: 330, y: 70, w: 120, h: 20, required: true, label: "תאריך" },
    { id: "f4", type: "signature", signer: "company", page: 0, x: 70, y: 95, w: 190, h: 48, required: true, label: "חתימת החברה" },
    { id: "f5", type: "date", signer: "company", page: 0, x: 70, y: 70, w: 120, h: 20, required: true, label: "תאריך" },
  ]);
  const signers2 = JSON.stringify([{ role: "supplier", label: "ספק", order: 1 }, { role: "company", label: "מנהל ספקים", order: 2 }]);
  const body = (title: string) => `${title}\n\nהסכם זה נערך בין {{org}} ("החברה") לבין {{supplier}} ("הספק"), ח.פ / ע.מ {{legalId}}.\n\n1. השירותים, ההיקף והתמורה לכל פרויקט נקבעים בשיוך שנפתח לספק במערכת.\n2. תנאי תשלום: שוטף + {{terms}} מיום אישור הדרישה.\n3. הספק מתחייב להמציא חשבונית מס / קבלה לכל תשלום ולשמור על תוקף אישורי המס והביטוח.\n4. סודיות: הספק ישמור בסודיות כל מידע שיגיע אליו במסגרת ההתקשרות.\n5. קניין רוחני: תוצרי העבודה יהיו בבעלות החברה עם התשלום.\n6. תוקף ההסכם: מ־{{from}} ועד {{to}}. כל צד רשאי לסיים בהודעה של 30 יום.\n7. שינוי פרטי בנק ייעשה רק דרך פורטל הספקים ויאומת באופן עצמאי.`;
  const tplFramework = await db.contractTemplate.create({ data: { organizationId: O, code: "CTT-001", name: "הסכם מסגרת לשירותים", nameEn: "Services framework agreement", note: "ברירת מחדל לספקים מקומיים", body: body("הסכם מסגרת לשירותים"), fields: sigFields, signers: signers2, validityMonths: 12 } });
  const tplForeign = await db.contractTemplate.create({ data: { organizationId: O, code: "CTT-002", name: "הסכם שירותים חו״ל", nameEn: "Foreign services agreement", note: "דו־לשוני · דולר", body: body("Services Agreement · הסכם שירותים"), fields: sigFields, signers: signers2, validityMonths: 12 } });
  const tplPro = await db.contractTemplate.create({ data: { organizationId: O, code: "CTT-003", name: "הסכם שירותים מקצועיים", nameEn: "Professional services agreement", note: "משפטי וייעוץ · 3 חותמים", body: body("הסכם שירותים מקצועיים"), fields: JSON.stringify([...JSON.parse(sigFields), { id: "f6", type: "signature", signer: "third", page: 0, x: 200, y: 30, w: 190, h: 30, required: true, label: "יועץ משפטי" }]), signers: JSON.stringify([...JSON.parse(signers2), { role: "third", label: "יועץ משפטי", order: 3 }]), validityMonths: 12 } });

  // ───────── Automation rules (spec §8) ─────────
  const rules: [string, string, unknown[], unknown[], number][] = [
    ["סכום מעל ₪50,000 → CFO", "Amount over ₪50,000 → CFO", [{ field: "total_amount", op: "gt", value: 50000 }, { field: "supplier.category", op: "not_in", value: ["payroll"] }], [{ type: "add_approver", role: "cfo", position: "after_finance" }, { type: "notify", channel: "email" }], 10],
    ["סכום מעל ₪100,000 → מנכ״ל", "Amount over ₪100,000 → CEO", [{ field: "total_amount", op: "gt", value: 100000 }], [{ type: "add_approver", role: "ceo", position: "end" }], 20],
    ["קטגוריה משפטית → יועץ משפטי", "Legal category → legal counsel", [{ field: "supplier.category", op: "eq", value: "legal" }], [{ type: "add_approver", role: "legal", position: "before_finance" }], 30],
    ["מסלול מהיר: עד ₪2,500 וספק ותיק", "Fast lane: up to ₪2,500, supplier > 1 year", [{ field: "total_amount", op: "lte", value: 2500 }, { field: "supplier.age_days", op: "gt", value: 365 }], [{ type: "skip_step", step: "manager" }], 5],
  ];
  let rn = 0;
  for (const [name, nameEn, conditions, actions, priority] of rules)
    await db.automationRule.create({ data: { organizationId: O, code: `RUL-${String(++rn).padStart(3, "0")}`, name, nameEn, conditions: JSON.stringify(conditions), actions: JSON.stringify(actions), priority } });

  // ───────── Suppliers ─────────
  type S = { name: string; legal: string; type: string; cat: string; dept: string; owner: string; status: string; cur?: string; terms?: number; wh?: number; whUntil?: Date | null; email: string; phone: string; addr: string; contact: string; since: Date | null; note?: string; bank?: [string, string, string, string, string] | null; budgetMode?: string; foreign?: { iban: string; swift: string } };
  const SUP: Record<string, S> = {
    "SUP-000124": { name: "אורבן מדיה בע״מ", legal: "514882307", type: "company", cat: "marketing", dept: "marketing", owner: dana.id, status: "active", wh: 5, whUntil: daysFromNow(120), email: "billing@urbanmedia.co.il", phone: "03-5512200", addr: "הרכבת 32, תל אביב", contact: "שרון אלון", since: new Date(Y - 2, 2, 1), bank: ["לאומי", "10", "802", "45120098", "אורבן מדיה בע״מ"], budgetMode: "on" },
    "SUP-000118": { name: "טכנופלו מערכות בע״מ", legal: "513220988", type: "company", cat: "infrastructure", dept: "infrastructure", owner: uri.id, status: "active", wh: 2, whUntil: daysFromNow(200), email: "ap@technoflow.co.il", phone: "09-7441100", addr: "המדע 8, רחובות", contact: "גיל רוזן", since: new Date(Y - 3, 0, 1), bank: ["הפועלים", "12", "633", "51277745", "טכנופלו מערכות בע״מ"], budgetMode: "on" },
    "SUP-000131": { name: "Northwind Analytics Ltd", legal: "UK 11892043", type: "foreign", cat: "technology", dept: "product", owner: dana.id, status: "active", cur: "USD", terms: 45, wh: 15, email: "finance@northwind.io", phone: "+44 20 7946 0011", addr: "18 King St, London", contact: "Emma Hart", since: new Date(Y - 1, 5, 1), foreign: { iban: "GB29NWBK60161331926819", swift: "NWBKGB2L" }, budgetMode: "off" },
    "SUP-000142": { name: "יעל ברקוביץ׳ — ייעוץ", legal: "038812442", type: "licensed", cat: "consulting", dept: "hr", owner: uri.id, status: "active", wh: 0, whUntil: daysFromNow(60), email: "yael@byc.co.il", phone: "052-6611203", addr: "הנשיא 14, חיפה", contact: "יעל ברקוביץ׳", since: new Date(Y - 2, 9, 1), bank: ["דיסקונט", "11", "071", "22011447", "יעל ברקוביץ׳"], budgetMode: "off" },
    "SUP-000109": { name: "משרד עו״ד שגב ושותפים", legal: "512004417", type: "company", cat: "legal", dept: "legal", owner: dana.id, status: "active", wh: 5, whUntil: daysFromNow(300), email: "accounts@segev-law.co.il", phone: "03-6091122", addr: "דרך מנחם בגין 132, תל אביב", contact: "עו״ד רן שגב", since: new Date(Y - 4, 1, 1), bank: ["מזרחי טפחות", "20", "461", "70011409", "שגב ושותפים"], budgetMode: "off" },
    "SUP-000155": { name: "פרינט האוס דפוס", legal: "515990018", type: "company", cat: "operations", dept: "marketing", owner: dana.id, status: "hold", wh: 5, whUntil: daysFromNow(90), email: "office@printhouse.co.il", phone: "03-6880021", addr: "הסדנאות 4, הרצליה", contact: "משה פרנקל", since: new Date(Y - 1, 3, 1), note: "אישור ניהול ספרים פג · שינוי בנק ממתין", bank: ["הפועלים", "12", "633", "51297745", "פרינט האוס דפוס"], budgetMode: "on" },
    "SUP-000161": { name: "גרין קייטרינג", legal: "514003383", type: "company", cat: "food", dept: "operations", owner: uri.id, status: "active", wh: 0, whUntil: daysFromNow(25), email: "info@greencatering.co.il", phone: "03-9223300", addr: "הברזל 22, תל אביב", contact: "רונה גרין", since: new Date(Y - 2, 10, 1), bank: ["לאומי", "10", "905", "60113388", "גרין קייטרינג בע״מ"], budgetMode: "on" },
    "SUP-000098": { name: "נכסי רמת החייל", legal: "510882202", type: "company", cat: "realestate", dept: "operations", owner: uri.id, status: "active", terms: 0, wh: 0, whUntil: daysFromNow(400), email: "billing@rch-assets.co.il", phone: "03-7650000", addr: "הברזל 1, תל אביב", contact: "אבי שמש", since: new Date(Y - 4, 0, 1), bank: ["הבינלאומי", "31", "046", "10882200", "נכסי רמת החייל בע״מ"], budgetMode: "off" },
    "SUP-000166": { name: "Studio Lumen", legal: "201884772", type: "licensed", cat: "advertising", dept: "marketing", owner: dana.id, status: "review", email: "hello@studiolumen.com", phone: "054-7712004", addr: "פלורנטין 12, תל אביב", contact: "נוי לומן", since: null, budgetMode: "system" },
    "SUP-000170": { name: "אלפא לוגיסטיקה", legal: "", type: "company", cat: "operations", dept: "operations", owner: uri.id, status: "missing", email: "ops@alpha-log.co.il", phone: "", addr: "", contact: "", since: null, note: "חסר אישור ניהול ספרים ופרטי בנק" },
    "SUP-000172": { name: "CloudCore Hosting Inc", legal: "EIN 88-2104119", type: "foreign", cat: "software", dept: "infrastructure", owner: uri.id, status: "signature", cur: "USD", terms: 45, email: "ar@cloudcore.com", phone: "+1 415 555 0144", addr: "500 Howard St, San Francisco", contact: "Mark Chen", since: daysAgo(150), foreign: { iban: "US-021000021-88210411", swift: "CHASUS33" }, budgetMode: "off" },
    "SUP-000191": { name: "אורות דיזיין", legal: "516112000", type: "company", cat: "advertising", dept: "marketing", owner: dana.id, status: "active", wh: 5, whUntil: daysFromNow(180), email: "hello@orot-design.co.il", phone: "03-7712400", addr: "אבן גבירול 70, תל אביב", contact: "ליאת אור", since: daysAgo(340), bank: ["לאומי", "10", "830", "88112004", "אורות דיזיין בע״מ"], budgetMode: "system" },
    "SUP-000177": { name: "מיקרו־קופי סטודיו", legal: "", type: "company", cat: "marketing", dept: "marketing", owner: dana.id, status: "invited", email: "studio@microcopy.co.il", phone: "", addr: "", contact: "", since: null },
  };
  const S: Record<string, string> = {};
  for (const [number, s] of Object.entries(SUP)) {
    const row = await db.supplier.create({
      data: {
        organizationId: O, number, name: s.name, legalId: s.legal || null, entityType: s.type, category: s.cat, department: s.dept, ownerId: s.owner,
        status: s.status, statusNote: s.note ?? null, currency: s.cur ?? "ILS", paymentTerms: s.terms ?? 30, withholdingRate: s.wh ?? 0, withholdingUntil: s.whUntil ?? null,
        email: s.email, phone: s.phone || null, address: s.addr || null, contactName: s.contact || null, since: s.since, budgetMode: s.budgetMode ?? "system",
        portalEnabled: ["active", "hold", "signature"].includes(s.status),
      },
    });
    S[number] = row.id;
    if (s.contact) await db.supplierContact.create({ data: { supplierId: row.id, name: s.contact, email: s.email, phone: s.phone, isPrimary: true, role: "billing" } });
    if (s.bank) {
      await db.bankAccount.create({ data: { supplierId: row.id, code: `BNK-${String(++bnkN).padStart(4, "0")}`, bankName: s.bank[0], bankCode: s.bank[1], branch: s.bank[2], accountNumber: s.bank[3], holderName: s.bank[4], status: "active", enteredBy: "supplier", enteredByName: s.contact, verifiedById: dana.id, verifiedByName: dana.name, verifiedAt: daysAgo(200), verifyMethod: JSON.stringify({ docOk: true, phoneOk: true, note: "אומת טלפונית מול איש הקשר" }) } });
    }
    if (s.foreign) {
      await db.bankAccount.create({ data: { supplierId: row.id, code: `BNK-${String(++bnkN).padStart(4, "0")}`, bankName: "International", accountNumber: s.foreign.iban, iban: s.foreign.iban, swift: s.foreign.swift, holderName: s.name, currency: "USD", status: s.status === "active" ? "active" : "pending", enteredBy: "supplier", enteredByName: s.contact, ...(s.status === "active" ? { verifiedById: dana.id, verifiedByName: dana.name, verifiedAt: daysAgo(160) } : {}) } });
    }
    // documents with real (placeholder) PDF files
    const docs: [string, string, Date | null, boolean][] = [];
    if (["active", "hold", "signature"].includes(s.status)) {
      if (s.type === "foreign") docs.push(["w8", "W-8BEN-E", daysFromNow(700), true]);
      else {
        docs.push(["books", "אישור ניהול ספרים", number === "SUP-000155" ? daysAgo(40) : number === "SUP-000161" ? daysFromNow(12) : daysFromNow(150 + (bnkN * 17) % 120), true]);
        docs.push(["withholding", "אישור ניכוי מס במקור", s.whUntil ?? daysFromNow(90), true]);
        docs.push(["bank_ownership", "אישור בעלות חשבון בנק", null, false]);
        if (s.type === "company") docs.push(["incorporation", "תעודת התאגדות", null, false]);
        if (["SUP-000098", "SUP-000118"].includes(number)) docs.push(["insurance", "אישור ביטוח", number === "SUP-000118" ? daysFromNow(21) : daysFromNow(240), true]);
      }
    }
    if (number === "SUP-000166") { docs.push(["books", "אישור ניהול ספרים", daysFromNow(260), true], ["withholding", "אישור ניכוי מס במקור", daysFromNow(260), true], ["bank_ownership", "אישור בעלות חשבון בנק", null, false]); }
    for (const [type, name, until, req] of docs) {
      const pdf = await simpleDoc({ title: `${name} · ${s.name}`, lines: [`Supplier / ספק: ${s.name}`, `ID: ${s.legal || "—"}`, `Valid until / בתוקף עד: ${until ? until.toISOString().slice(0, 10) : "—"}`, "Demo certificate generated by the seed script."] });
      const f = await storeFile("docs", `${type}.pdf`, pdf);
      const status = until && until < now ? "expired" : until && until.getTime() - now.getTime() < 30 * day ? "expiring" : "valid";
      await db.document.create({ data: { organizationId: O, code: `DOC-${String(++docN).padStart(5, "0")}`, supplierId: row.id, type, name, filePath: f.rel, mime: "application/pdf", size: f.size, sha256: f.sha, validUntil: until, required: req, status, uploadedBy: s.contact || "seed" } });
    }
  }
  // pending bank change for Print House (dual control demo)
  const ph = S["SUP-000155"];
  const bankDoc = await storeFile("docs", "bank-owner.pdf", await simpleDoc({ title: "Bank ownership · פרינט האוס דפוס", lines: ["Mizrahi Tefahot (20) · branch 477 · ••••2210"] }));
  const phDoc = await db.document.create({ data: { organizationId: O, code: `DOC-${String(++docN).padStart(5, "0")}`, supplierId: ph, type: "bank_ownership", name: "אישור בעלות חשבון — מזרחי", filePath: bankDoc.rel, mime: "application/pdf", size: bankDoc.size, sha256: bankDoc.sha, status: "pending", uploadedBy: "משה פרנקל" } });
  const newBank = await db.bankAccount.create({ data: { supplierId: ph, code: `BNK-${String(++bnkN).padStart(4, "0")}`, bankName: "מזרחי טפחות", bankCode: "20", branch: "477", accountNumber: "40912210", holderName: "פרינט האוס דפוס בע״מ", status: "pending", enteredBy: "supplier", enteredByName: "משה פרנקל", documentId: phDoc.id, createdAt: daysAgo(1) } });

  // Studio Lumen submitted onboarding answers (review), Micro-copy invited
  await db.invitation.create({ data: { organizationId: O, code: "INV-0001", token: tok(), supplierId: S["SUP-000166"], email: "hello@studiolumen.com", name: "Studio Lumen", formTemplateId: frmCompany.id, formSnapshot: frmCompany.steps, contractTemplateId: tplFramework.id, category: "advertising", department: "marketing", ownerId: dana.id, requiredDocs: frmCompany.requiredDocs, expiresAt: daysFromNow(10), status: "submitted", submittedAt: daysAgo(1), sentById: alon.id, step: 6, signedAt: daysAgo(1), answers: JSON.stringify({ legalName: "Studio Lumen", legalId: "201884772", entityType: "licensed", address: "פלורנטין 12, תל אביב", contactName: "נוי לומן", email: "hello@studiolumen.com", phone: "054-7712004", taxFileNo: "", withholdingRate: "5", bankName: "דיסקונט (11)", branch: "045", accountNumber: "11884773", holderName: "נוי לומן" }) } });
  await db.invitation.create({ data: { organizationId: O, code: "INV-0002", token: "demo-invite-microcopy", supplierId: S["SUP-000177"], email: "studio@microcopy.co.il", name: "מיקרו־קופי סטודיו", formTemplateId: frmCompany.id, formSnapshot: frmCompany.steps, contractTemplateId: tplFramework.id, category: "marketing", department: "marketing", ownerId: dana.id, requiredDocs: frmCompany.requiredDocs, expiresAt: daysFromNow(12), status: "sent", sentById: alon.id, createdAt: daysAgo(2) } });
  await db.invitation.create({ data: { organizationId: O, code: "INV-0003", token: tok(), supplierId: S["SUP-000170"], email: "ops@alpha-log.co.il", name: "אלפא לוגיסטיקה", formTemplateId: frmCompany.id, formSnapshot: frmCompany.steps, requiredDocs: frmCompany.requiredDocs, expiresAt: daysFromNow(5), status: "opened", sentById: alon.id, step: 2, answers: JSON.stringify({ legalName: "אלפא לוגיסטיקה בע״מ", contactName: "", email: "ops@alpha-log.co.il" }) } });

  // ───────── Contracts ─────────
  const contracts: [string, string, string, string, number, Date, Date, string][] = [
    ["SUP-000166", "הסכם ספק — צילומי מוצר", tplFramework.id, "pending_supplier", 0, daysAgo(1), daysFromNow(470), "לפי הזמנה"],
    ["SUP-000172", "הסכם ספק — אחסון ותעבורה", tplForeign.id, "pending_company", 1, daysAgo(4), daysFromNow(380), "$4,200 לחודש"],
    ["SUP-000124", "הסכם מסגרת שיווק", tplFramework.id, "active", 2, daysAgo(280), daysFromNow(85), "₪28,000 לחודש"],
    ["SUP-000118", "הסכם תחזוקה רבעוני", tplFramework.id, "active", 2, daysAgo(340), daysFromNow(20), "₪61,200 לרבעון"],
    ["SUP-000109", "הסכם ליווי משפטי", tplPro.id, "renew", 3, daysAgo(340), daysFromNow(25), "₪42,000 לרבעון"],
    ["SUP-000161", "הסכם מסגרת אספקה", tplFramework.id, "expired", 2, daysAgo(400), daysAgo(35), "₪9,000 לחודש"],
  ];
  for (const [sn, title, tpl, status, signed, from, to, value] of contracts) {
    const c = await db.contract.create({ data: { organizationId: O, number: `CON-${Y}-${String(++conN).padStart(3, "0")}`, supplierId: S[sn], templateId: tpl, title, status, validFrom: from, validTo: to, value, sentAt: status.startsWith("pending") ? daysAgo(status === "pending_company" ? 4 : 1) : from, createdById: alon.id } });
    const sup = SUP[sn];
    const signers = [
      { role: "supplier", name: sup.contact || sup.name, email: sup.email },
      { role: "company", name: alon.name, email: alon.email, userId: alon.id },
      ...(tpl === tplPro.id ? [{ role: "third", name: legal.name, email: legal.email, userId: legal.id }] : []),
    ];
    for (let i = 0; i < signers.length; i++) {
      const sg = signers[i];
      const done = i < signed;
      await db.signature.create({ data: { contractId: c.id, signerRole: sg.role, order: i + 1, name: sg.name, email: sg.email, userId: (sg as { userId?: string }).userId, token: tok(), status: done ? "signed" : "pending", ...(done || i === signed ? { sentAt: status.startsWith("pending") ? daysAgo(status === "pending_company" && i > 0 ? 3 : status === "pending_company" ? 4 : 1) : new Date(from.getTime() + i * day), emailStatus: "sent" } : {}), ...(done ? { viewedAt: new Date(from.getTime() + i * day) } : {}), signedAt: done ? new Date(from.getTime() + i * day) : null, ip: done ? "84.229.11." + (10 + i) : null, typedName: done ? sg.name : null, otpVerified: done, docHash: done ? crypto.createHash("sha256").update(c.number).digest("hex") : null } });
    }
  }

  // ───────── Clients & partners ─────────
  const pt1 = await db.partner.create({ data: { organizationId: O, code: "PT-01", name: "סטודיו ארגמן", kind: "סוכנות קריאייטיב", contact: "עידו ארגמן" } });
  const pt2 = await db.partner.create({ data: { organizationId: O, code: "PT-02", name: "Blue Peak Media", kind: "סוכנות מדיה · בריטניה", contact: "Sarah Cole" } });
  const pt3 = await db.partner.create({ data: { organizationId: O, code: "PT-03", name: "גל קונסלטינג", kind: "ייעוץ עסקי", contact: "גל שמיר" } });
  const fields: [string, string, string, string, string][] = [
    ["legal", "ח.פ / עוסק", "Company ID", "text", "identity"], ["contact", "איש קשר", "Contact", "text", "identity"], ["phone", "טלפון", "Phone", "phone", "identity"], ["email", "אימייל", "Email", "email", "identity"],
    ["setup", "עלות הקמה", "Setup fee", "currency", "commercial"], ["dealPct", "אחוז מעסקה", "Deal share", "percent", "commercial"], ["terms", "תנאי תשלום", "Payment terms", "text", "commercial"],
  ];
  for (let i = 0; i < fields.length; i++) { const [key, label, labelEn, type, group] = fields[i]; await db.clientField.create({ data: { organizationId: O, key, label, labelEn, type, group, order: i } }); }
  type C = { n: string; name: string; status: string; owner: string; since: Date; cc: string; partner?: string; dir?: string; feeType?: string; fee?: number; retainer: number; media: number; cur?: string; vals: Record<string, string> };
  const CL: C[] = [
    { n: "CL-1042", name: "אורן תעשיות בע״מ", status: "active", owner: michal.id, since: new Date(Y - 1, 2, 1), cc: "CC-88412", partner: pt3.id, dir: "in", feeType: "pct", fee: 8, retainer: 18000, media: 120000, vals: { legal: "513882001", contact: "יעל אורן", phone: "03-6120044", email: "yael@oren-ind.co.il", setup: "9500", dealPct: "12", terms: "שוטף+30" } },
    { n: "CL-1038", name: "פארמה־טק ישראל", status: "active", owner: michal.id, since: new Date(Y - 2, 0, 1), cc: "CC-88390", partner: pt1.id, dir: "joint", feeType: "pct", fee: 30, retainer: 24000, media: 210000, vals: { legal: "512774415", contact: "רון אלדד", phone: "09-7788220", email: "ron@pharmatech.co.il", setup: "14000", dealPct: "10", terms: "שוטף+45" } },
    { n: "CL-1031", name: "מגן ביטוח דיגיטל", status: "active", owner: tomer.id, since: new Date(Y - 1, 5, 1), cc: "CC-88361", partner: pt3.id, dir: "in", feeType: "pct", fee: 8, retainer: 12000, media: 45000, vals: { legal: "514002286", contact: "שני מגן", phone: "03-9004411", email: "shani@magen.co.il", setup: "6000", dealPct: "10", terms: "שוטף+30" } },
    { n: "CL-1027", name: "טעם הבית מרקטס", status: "hold", owner: tomer.id, since: new Date(Y - 1, 10, 1), cc: "CC-88327", partner: pt1.id, dir: "in", feeType: "fixed", fee: 2500, retainer: 8500, media: 60000, vals: { legal: "515118800", contact: "אבי טעם", phone: "08-8551200", email: "avi@taam.co.il", setup: "4500", dealPct: "8", terms: "שוטף+30" } },
    { n: "CL-1019", name: "Vertex Mobility", status: "active", owner: michal.id, since: new Date(Y, 1, 1), cc: "CC-88290", partner: pt2.id, dir: "in", retainer: 6000, media: 0, cur: "USD", vals: { legal: "UK 4410229", contact: "Dana Reed", phone: "+44 20 3000 1122", email: "ap@vertexmobility.com", setup: "3000", terms: "שוטף+45" } },
    { n: "CL-1012", name: "קמפוס לרנינג", status: "inactive", owner: tomer.id, since: new Date(Y - 1, 7, 1), cc: "CC-88201", partner: pt2.id, dir: "out", feeType: "pct", fee: 10, retainer: 6000, media: 20000, vals: { legal: "513667717", contact: "נעמה קמפוס", phone: "04-8112200", email: "naama@campus.co.il", setup: "3000", dealPct: "7", terms: "שוטף+60" } },
  ];
  const CLI: Record<string, string> = {};
  for (const c of CL) {
    const row = await db.client.create({ data: { organizationId: O, number: c.n, name: c.name, status: c.status, ownerId: c.owner, since: c.since, cardcomId: c.cc, partnerId: c.partner ?? null, partnerDir: c.dir ?? null, feeType: c.feeType ?? null, fee: c.fee ?? null, retainer: c.retainer, mediaBudget: c.media, currency: c.cur ?? "ILS", values: JSON.stringify(c.vals) } });
    CLI[c.n] = row.id;
    await db.clientStatusLog.create({ data: { clientId: row.id, status: "active", byName: "תומר סלע", createdAt: c.since } });
    if (c.status !== "active") await db.clientStatusLog.create({ data: { clientId: row.id, status: c.status, byName: "תומר סלע", createdAt: daysAgo(c.status === "hold" ? 3 : 12) } });
    // Cardcom transactions for the last 3 months
    for (let m = 0; m < 3; m++) {
      const d = new Date(now.getFullYear(), now.getMonth() - m, Math.min(15, now.getDate()));
      const failed = c.n === "CL-1027" && m === 0;
      const amount = Math.round((c.retainer * (c.cur === "USD" ? 3.67 : 1)) * 1.17);
      await db.cardcomTransaction.create({ data: { organizationId: O, clientId: row.id, date: d, amount, method: ["standing_order", "credit", "transfer", "bit"][(m + c.n.length) % 4], status: failed ? "failed" : "ok", ref: `CC-${4470000 + Math.floor(Math.random() * 99999)}`, doc: failed ? null : `חשבונית מס ${4400 + m * 7 + c.n.length}`, note: failed ? "כרטיס נדחה · יתרה לא מספקת" : "ריטיינר חודשי" } });
    }
  }
  const msgs: [string, string, string, string][] = [
    ["CL-1042", "מיכל ברנע", michal.id, "הלקוח אישר הגדלת תקציב מדיה ל־₪140,000 מהחודש הבא. אפשר לעדכן את ההוראת קבע?"],
    ["CL-1042", "דנה לוי", dana.id, "מעדכנת בקארדקום. החיוב הבא יהיה ₪23,460 כולל אחוז מעסקה."],
    ["CL-1027", "דנה לוי", dana.id, "ההוראת קבע נדחתה — כרטיס ללא יתרה. צריך לתפוס אותם לפני סוף החודש."],
    ["CL-1027", "תומר סלע", tomer.id, "דיברתי עם אבי, הם מעבירים כרטיס חדש מחר. סימנתי תזכורת."],
    ["CL-1012", "דנה לוי", dana.id, "שימו לב: עלות הספקים על הלקוח הזה גבוהה מההכנסה. צריך להחליט אם מעלים מחיר או מצמצמים ספקים."],
  ];
  for (const [cl, who, uid, text] of msgs) await db.message.create({ data: { organizationId: O, entityType: "client", entityId: CLI[cl], channel: "internal", authorName: who, authorUserId: uid, text, createdAt: daysAgo(1) } });
  const rem: [string, number, string, number | null, string, string][] = [
    ["CL-1042", 30, "חיוב הוראת קבע מוגדל", 23460, "דנה לוי", "future_charge"], ["CL-1042", 80, "שיחת חידוש שנתי", null, "מיכל ברנע", "renewal"],
    ["CL-1027", 5, "גביית חיוב שנדחה", 13300, "דנה לוי", "collection"], ["CL-1038", 29, "חיוב ריטיינר חודשי", 45000, "מערכת", "future_charge"], ["CL-1012", 12, "החלטה על תמחור מחדש", null, "תומר סלע", "pricing"],
  ];
  for (const [cl, d, label, amount, owner, kind] of rem) await db.clientReminder.create({ data: { organizationId: O, clientId: CLI[cl], when: daysFromNow(d), label, amount, ownerName: owner, kind } });

  // supplier project budgets (allocation control)
  const SB: [string, string | null, string, string, number, number, string][] = [
    ["SUP-000124", "CL-1038", "ניהול מדיה · פארמה־טק", CUR, 18600, 0, "open"], ["SUP-000124", "CL-1031", "קמפיין ליבה · מגן דיגיטל", CUR, 5200, 0, "open"],
    ["SUP-000124", "CL-1012", "ניהול מדיה · קמפוס לרנינג", CUR, 5400, 5400, "open"], ["SUP-000124", "CL-1038", "ניהול מדיה · פארמה־טק", PREV, 28400, 24068, "open"],
    ["SUP-000118", "CL-1042", "דפי נחיתה · אורן תעשיות", CUR, 6400, 0, "open"], ["SUP-000118", "CL-1019", "אינטגרציות · Vertex", CUR, 9600, 0, "open"],
    ["SUP-000118", "CL-1042", "תחזוקת מערכות", PREV, 61200, 51865, "open"], ["SUP-000161", "CL-1027", "הפקות טעימות · טעם הבית", PREV, 9350, 7924, "open"],
    ["SUP-000155", "CL-1027", "שילוט ודפוס · טעם הבית", PREV, 16000, 4200, "open"], ["SUP-000155", "CL-1012", "חומרי הדפסה · קמפוס לרנינג", CUR, 3900, 0, "open"],
  ];
  const BUD: Record<string, string> = {};
  for (const [sn, cl, project, month, budget, used, status] of SB) {
    const b = await db.supplierBudget.create({ data: { organizationId: O, supplierId: S[sn], clientId: cl ? CLI[cl] : null, project, month, budget, used, status } });
    BUD[`${sn}|${month}|${project}`] = b.id;
  }

  // ───────── Payment requests ─────────
  type R = { sn: string; inv: string; before: number; cur?: string; month: string; status: string; wait: number; desc: string; flags?: { code: string; severity: string; he: string; en: string; ref?: string }[]; twinOf?: string; budget?: string; steps: [string, string | null, string][]; paidDaysAgo?: number; due?: number };
  const vat = (n: number, cur = "ILS", type = "company") => (cur === "ILS" && type !== "foreign" ? Math.round(n * 0.18) : 0);
  const REQ: R[] = [
    { sn: "SUP-000124", inv: "23455", before: 24068, month: PREV, status: "manager", wait: 2, desc: "ניהול קמפיין דיגיטלי", budget: `SUP-000124|${PREV}|ניהול מדיה · פארמה־טק`, flags: [{ code: "above_avg", severity: "warn", he: "23% מעל הממוצע של 6 חודשים", en: "23% above the 6-month average" }], steps: [["manager", noam.id, "pending"], ["finance", dana.id, "pending"]], due: 18 },
    { sn: "SUP-000118", inv: "TF-9921", before: 51865, month: PREV, status: "manager", wait: 3, desc: "תחזוקת מערכות רבעונית", budget: `SUP-000118|${PREV}|תחזוקת מערכות`, steps: [["manager", uri.id, "pending"], ["finance", dana.id, "pending"], ["cfo", ronit.id, "pending"]], due: 18 },
    { sn: "SUP-000131", inv: "NW-4402", before: 8600, cur: "USD", month: PREV, status: "finance", wait: 1, desc: "מנוי פלטפורמת נתונים", flags: [{ code: "withholding", severity: "warn", he: "ניכוי במקור 15%", en: "15% withholding" }], steps: [["manager", noam.id, "approved"], ["finance", dana.id, "pending"]], due: 33 },
    { sn: "SUP-000109", inv: "8811", before: 35593, month: PREV, status: "finance", wait: 4, desc: "ליווי הסכם ספקים", flags: [{ code: "overdue", severity: "warn", he: "באיחור", en: "Overdue" }], steps: [["manager", noam.id, "approved"], ["legal", legal.id, "approved"], ["finance", dana.id, "pending"]], due: -3 },
    { sn: "SUP-000161", inv: "1204", before: 7924, month: PREV, status: "approved", wait: 0, desc: "כיבוד משרדי", budget: `SUP-000161|${PREV}|הפקות טעימות · טעם הבית`, steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"]], due: 4 },
    { sn: "SUP-000142", inv: "331", before: 15254, month: PREV, status: "approved", wait: 0, desc: "ייעוץ ארגוני", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"]], due: 4 },
    { sn: "SUP-000155", inv: "77120", before: 10551, month: PREV, status: "changes", wait: 5, desc: "הדפסת חומרי תערוכה", budget: `SUP-000155|${PREV}|שילוט ודפוס · טעם הבית`, flags: [{ code: "doc_expired", severity: "warn", he: "אישור ניהול ספרים פג", en: "Bookkeeping certificate expired" }], steps: [["manager", noam.id, "cancelled"], ["finance", dana.id, "cancelled"]] },
    { sn: "SUP-000124", inv: "23455-B", before: 24068, month: PREV, status: "exception", wait: 1, desc: "ניהול קמפיין דיגיטלי (הגשה חוזרת)", twinOf: "23455", flags: [{ code: "twin", severity: "warn", he: "סכום וחודש זהים לדרישה אחרת", en: "Same amount and month as another request" }], steps: [["manager", noam.id, "pending"], ["finance", dana.id, "pending"]] },
    { sn: "SUP-000098", inv: "R-0926", before: 81356, month: CUR, status: "scheduled", wait: 0, desc: "שכירות משרדים", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"], ["cfo", ronit.id, "approved"]], due: 19 },
    { sn: "SUP-000172", inv: "CC-88213", before: 4200, cur: "USD", month: PREV2, status: "paid", wait: 0, desc: "אחסון ותעבורה", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 6 },
    { sn: "SUP-000118", inv: "TF-9874", before: 21017, month: PREV2, status: "paid", wait: 0, desc: "תחזוקת מערכות", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 6 },
    { sn: "SUP-000098", inv: "R-0826", before: 81356, month: PREV, status: "paid", wait: 0, desc: "שכירות משרדים", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"], ["cfo", ronit.id, "approved"]], paidDaysAgo: 11 },
    { sn: "SUP-000124", inv: "23401", before: 19576, month: PREV3, status: "paid", wait: 0, desc: "ניהול קמפיין דיגיטלי", steps: [["manager", noam.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 37 },
    { sn: "SUP-000142", inv: "318", before: 15254, month: PREV3, status: "paid", wait: 0, desc: "ייעוץ ארגוני", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 37 },
    { sn: "SUP-000109", inv: "8802", before: 35593, month: PREV3, status: "paid", wait: 0, desc: "ליווי משפטי", steps: [["manager", noam.id, "approved"], ["legal", legal.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 41 },
    { sn: "SUP-000191", inv: "OD-118", before: 10400, month: PREV2, status: "rejected", wait: 0, desc: "עיצוב חומרי קמפיין", flags: [{ code: "amount_gap", severity: "warn", he: "פער סכום מול הצעת המחיר", en: "Amount differs from the quote" }], steps: [["manager", noam.id, "rejected"], ["finance", dana.id, "cancelled"]] },
    { sn: "SUP-000161", inv: "1188", before: 7924, month: PREV2, status: "paid", wait: 0, desc: "כיבוד משרדי", steps: [["manager", uri.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 30 },
    { sn: "SUP-000131", inv: "NW-4381", before: 8600, cur: "USD", month: PREV2, status: "paid", wait: 0, desc: "מנוי פלטפורמת נתונים", steps: [["manager", noam.id, "approved"], ["finance", dana.id, "approved"]], paidDaysAgo: 28 },
  ];
  const batch = await db.paymentBatch.create({ data: { organizationId: O, number: `BAT-${Y}-017`, name: "תשלומי ספקים · סבב קודם", executeDate: daysAgo(6), sourceAccount: "SA1", status: "paid", exportedAt: daysAgo(7), paidAt: daysAgo(6), createdById: rotem.id } });
  const REQS: Record<string, string> = {};
  const REQNO: Record<string, string> = {};
  for (const r of REQ) {
    const s = SUP[r.sn];
    const cur = r.cur ?? "ILS";
    const v = vat(r.before, cur, s.type);
    const total = r.before + v;
    const wh = Math.round(r.before * (s.wh ?? 0)) / 100;
    const created = daysAgo(r.wait + (r.paidDaysAgo ?? 0) + 3);
    const number = `PAY-${Y}-${String(++payN).padStart(6, "0")}`;
    const invPdf = await simpleDoc({ title: `חשבונית מס ${r.inv} · ${s.name}`, lines: [`Invoice number: ${r.inv}`, `Date: ${created.toISOString().slice(0, 10)}`, `${r.desc}`, `Amount before VAT: ${r.before.toFixed(2)}`, `VAT 18%: ${v.toFixed(2)}`, `Total: ${total.toFixed(2)} ${cur}`] });
    const f = await storeFile("invoices", `invoice-${r.inv}.pdf`, invPdf);
    const req = await db.paymentRequest.create({
      data: {
        organizationId: O, number, supplierId: S[r.sn], invoiceNumber: r.inv, invoiceDate: created, billingMonth: r.month, amountBeforeVat: r.before, vatAmount: v, total, currency: cur,
        withholding: wh, netAmount: total - wh, description: r.desc, department: s.dept, budgetId: r.budget ? BUD[r.budget] : null, status: r.status,
        submittedAt: created, approvedAt: ["approved", "scheduled", "paid"].includes(r.status) ? daysAgo((r.paidDaysAgo ?? 0) + 1) : null,
        paidAt: r.paidDaysAgo !== undefined ? daysAgo(r.paidDaysAgo) : null, paidAmount: r.status === "paid" ? total - wh : 0,
        dueDate: r.due !== undefined ? daysFromNow(r.due) : r.paidDaysAgo !== undefined ? daysAgo(r.paidDaysAgo) : null,
        // a twin flag names the request it resembles (ref + number), as the engine records it
        flags: JSON.stringify((r.flags ?? []).map((f) => (f.code === "twin" && r.twinOf && REQS[r.twinOf] ? { ...f, he: `סכום וחודש זהים לדרישה ${REQNO[r.twinOf]}`, en: `Same amount and month as ${REQNO[r.twinOf]}`, ref: REQS[r.twinOf] } : f))), fileHash: f.sha, source: "portal", rateAtApproval: cur === "USD" ? 3.67 : null, rateAtPayment: cur === "USD" && r.status === "paid" ? 3.64 : null, createdAt: created,
        batchId: r.status === "paid" && r.paidDaysAgo === 6 ? batch.id : null,
      },
    });
    REQS[r.inv] = req.id;
    REQNO[r.inv] = number;
    await db.document.create({ data: { organizationId: O, code: `DOC-${String(++docN).padStart(5, "0")}`, supplierId: S[r.sn], paymentRequestId: req.id, type: "invoice", name: `invoice-${r.inv}.pdf`, filePath: f.rel, mime: "application/pdf", size: f.size, sha256: f.sha, uploadedBy: s.contact } });
    const kindRole: Record<string, string> = { manager: "dept", finance: "finmgr", cfo: "cfo", legal: "legal", ceo: "ceo" };
    const users: Record<string, { name: string }> = { [noam.id]: noam, [uri.id]: uri, [dana.id]: dana, [ronit.id]: ronit, [legal.id]: legal };
    for (let i = 0; i < r.steps.length; i++) {
      const [kind, uid, decision] = r.steps[i];
      const decided = ["approved", "rejected"].includes(decision);
      const firstPending = r.steps.findIndex((x) => x[2] === "pending") === i;
      await db.approvalStep.create({
        data: {
          requestId: req.id, order: i, kind, approverRole: kindRole[kind], approverId: uid, approverName: uid ? users[uid].name : null, decision,
          decidedAt: decided ? daysAgo(Math.max(0, r.wait - 1 + (r.paidDaysAgo ?? 0) + (r.steps.length - i))) : null,
          decidedById: decided ? uid : null, decidedByName: decided && uid ? users[uid].name : null,
          comment: decision === "rejected" ? "הסכום אינו תואם להצעת המחיר שאושרה" : null, reason: kind === "cfo" ? "סכום מעל ₪50,000 → CFO" : kind === "legal" ? "קטגוריה משפטית → יועץ משפטי" : "base",
          slaDueAt: firstPending ? new Date(created.getTime() + 2 * day + i * day) : null, emailToken: tok(),
        },
      });
    }
    if (r.status === "paid") {
      const receiptOk = !["TF-9874", "318"].includes(r.inv);
      await db.payment.create({ data: { organizationId: O, number: `TRN-${String(++trnN).padStart(5, "0")}`, requestId: req.id, batchId: req.batchId, status: "paid", paidAt: daysAgo(r.paidDaysAgo!), amount: total - wh, currency: cur, rate: cur === "USD" ? 3.64 : null, reference: String(884100 + trnN * 7), sourceAccount: cur === "USD" ? "SA2" : "SA1", markedById: rotem.id, markedByName: rotem.name, erpSynced: true, receiptStatus: receiptOk ? "received" : "missing", receiptDocNo: receiptOk ? `RC-${88200 + trnN}` : null, receiptDate: receiptOk ? daysAgo(r.paidDaysAgo! - 1) : null, receiptReminders: receiptOk ? 0 : r.inv === "318" ? 3 : 2, receiptNextAt: receiptOk ? null : daysFromNow(r.inv === "318" ? 0 : 4) } });
    }
  }
  await db.message.createMany({ data: [
    { organizationId: O, entityType: "request", entityId: REQS["23455"], channel: "supplier", authorName: "שרון אלון", fromSupplier: true, text: "החשבונית כוללת גם את הקמפיין הנוסף שאושר בעל פה באמצע החודש.", createdAt: daysAgo(2) },
    { organizationId: O, entityType: "request", entityId: REQS["23455"], channel: "internal", authorName: "דנה לוי", authorUserId: dana.id, text: "נועם, אפשר לאשר שהקמפיין הנוסף אושר? זה מסביר את החריגה מהממוצע.", createdAt: daysAgo(1) },
    { organizationId: O, entityType: "request", entityId: REQS["77120"], channel: "supplier", authorName: "דנה לוי", authorUserId: dana.id, text: "נדרש אישור ניהול ספרים בתוקף לפני שנוכל להמשיך. נא להעלות בפורטל.", createdAt: daysAgo(5) },
  ] });

  // ───────── Exceptions ─────────
  const EX: [string, string, string, string, string | null, string | null, number | null, string | null][] = [
    ["duplicate_invoice", "high", "חשד לחשבונית כפולה · אורבן מדיה", "דרישה בסכום ובחודש זהים לדרישה קודמת של אותו ספק.", "SUP-000124", "23455-B", 28400, null],
    ["bank_change", "high", "שינוי חשבון בנק ממתין לאימות · פרינט האוס", "הספק הזין חשבון חדש במזרחי טפחות. ₪12,450 בדרישה פתוחה חסומים עד לאימות.", "SUP-000155", null, 12450, newBank.id],
    ["missing_doc", "medium", "אישור ניהול ספרים פג · פרינט האוס", "תשלומים לספק חסומים עד להעלאת אישור בתוקף.", "SUP-000155", "77120", 12450, null],
    ["overdue", "medium", "תשלום באיחור · שגב ושותפים", "מועד התשלום עבר לפני 3 ימים והדרישה עדיין באישור כספים.", "SUP-000109", "8811", 42000, null],
    ["charge_failed", "medium", "חיוב קארדקום נדחה · טעם הבית", "הוראת קבע נדחתה — כרטיס ללא יתרה.", null, null, 13300, "CL-1027"],
  ];
  for (const [type, sev, title, detail, sn, inv, amount, extra] of EX) {
    await db.exception.create({ data: { organizationId: O, number: `EXC-${String(++excN).padStart(4, "0")}`, type, severity: sev, title, detail, supplierId: sn ? S[sn] : null, requestId: inv ? REQS[inv] : null, bankAccountId: type === "bank_change" ? extra : null, clientId: type === "charge_failed" && extra ? CLI[extra] : null, amount, ownerId: dana.id, createdAt: daysAgo(type === "overdue" ? 3 : 1) } });
  }
  await db.exception.create({ data: { organizationId: O, number: `EXC-${String(++excN).padStart(4, "0")}`, type: "amount_gap", severity: "low", title: "פער סכום · אורות דיזיין", detail: "הדרישה נדחתה — פער מול הצעת המחיר.", supplierId: S["SUP-000191"], requestId: REQS["OD-118"], amount: 12272, ownerId: dana.id, status: "closed", decision: "cancel_request", decisionNote: "הדרישה נדחתה והספק יגיש מחדש לפי ההצעה", closedAt: daysAgo(20), closedById: dana.id, createdAt: daysAgo(22) } });

  // document requests (receipts after payment)
  await db.documentRequest.create({ data: { organizationId: O, supplierId: S["SUP-000142"], type: "tax_invoice_receipt", period: PREV3, token: tok(), reminders: 3, lastReminderAt: daysAgo(2), createdById: dana.id, createdAt: daysAgo(30) } });
  await db.documentRequest.create({ data: { organizationId: O, supplierId: S["SUP-000118"], type: "tax_invoice_receipt", period: PREV2, token: "demo-receipt-technoflow", reminders: 2, lastReminderAt: daysAgo(5), createdById: dana.id, createdAt: daysAgo(6) } });

  await db.recurringCommitment.create({ data: { organizationId: O, supplierId: S["SUP-000098"], name: "שכירות משרדים", amount: 96000, dayOfMonth: 1, startMonth: PREV3 } });
  await db.recurringCommitment.create({ data: { organizationId: O, supplierId: S["SUP-000124"], name: "ריטיינר ניהול מדיה", amount: 28000, dayOfMonth: 5, startMonth: PREV3 } });

  // ───────── Media: connections, campaigns, budgets ─────────
  await db.adConnection.create({ data: { organizationId: O, platform: "meta", connected: true, name: "Sabatier · Business Manager", extId: "BM 1022845519", accounts: 4, syncedAt: daysAgo(0) } });
  await db.adConnection.create({ data: { organizationId: O, platform: "google", connected: true, name: "Sabatier · MCC", extId: "412-883-1020", accounts: 2, syncedAt: daysAgo(0) } });
  const camps: [string, string, string, number, string | null, boolean][] = [
    ["meta", "Oren Industries · Performance", "OREN_Leads", 58200, "CL-1042", true], ["meta", "Oren Industries · Performance", "OREN_Retargeting_AO", 38200, "CL-1042", true],
    ["google", "Clients · Search", "OREN_Search_Brand", 14600, "CL-1042", true], ["meta", "PharmaTech IL · Main", "PHARMA_Launch_HCP", 121300, "CL-1038", true],
    ["meta", "PharmaTech IL · Main", "PHARMA_Brand_Awareness", 67000, "CL-1038", true], ["google", "Clients · Search", "PHARMA_Search_Generic", 9800, "CL-1038", true],
    ["meta", "Magen Digital · Leads", "MAGEN_Leads_Car", 18900, "CL-1031", true], ["google", "Clients · Search", "MAGEN_Search_Insurance", 21400, "CL-1031", true],
    ["google", "Clients · PMax", "TAAM_PMax_Stores", 12300, "CL-1027", false], ["meta", "Sabatier · Sandbox", "Summer_Promo_Test", 3450, null, true], ["google", "Clients · Search", "Brand_Search_New", 2180, null, true],
  ];
  for (const [platform, account, name, spend, cl, live] of camps) await db.campaign.create({ data: { organizationId: O, platform, account, name, month: CUR, spend, clientId: cl ? CLI[cl] : null, how: cl ? "rule" : null, live } });
  for (const [prefix, cl] of [["OREN_", "CL-1042"], ["PHARMA_", "CL-1038"], ["MAGEN_", "CL-1031"], ["TAAM_", "CL-1027"], ["CAMPUS_", "CL-1012"]]) await db.adRule.create({ data: { organizationId: O, prefix, clientId: CLI[cl] } });
  const MB: [string, number, number, number, number, string][] = [["CL-1042", 120000, 112400, 120000, 118900, "auto"], ["CL-1038", 210000, 198600, 190000, 187300, "auto"], ["CL-1031", 45000, 46900, 45000, 44100, "auto"], ["CL-1027", 60000, 38200, 60000, 51800, "manual"], ["CL-1012", 20000, 0, 20000, 20400, "pending"]];
  for (const [cl, a1, s1, a0, s0, src] of MB) {
    await db.mediaBudget.create({ data: { organizationId: O, clientId: CLI[cl], month: CUR, approved: a1, spent: s1, spentSource: src, feePct: 12 } });
    await db.mediaBudget.create({ data: { organizationId: O, clientId: CLI[cl], month: PREV, approved: a0, spent: s0, spentSource: "auto", feePct: 12 } });
  }
  await db.mediaBudgetLog.create({ data: { organizationId: O, clientId: CLI["CL-1038"], month: CUR, from: 190000, to: 210000, byName: "מיכל ברנע", note: "הלקוח הגדיל תקציב לקמפיין השקה", scope: "onward", createdAt: daysAgo(3) } });
  await db.mediaMonthClose.create({ data: { organizationId: O, month: PREV, byName: "אורי כהן · קמפיינר", createdAt: daysAgo(10) } });

  // integrations
  const apiKey = "pr_live_" + crypto.randomBytes(20).toString("hex");
  await db.apiKey.create({ data: { organizationId: O, name: "HubSpot CRM", prefix: apiKey.slice(0, 12), keyHash: crypto.createHash("sha256").update(apiKey).digest("hex") } });
  await db.integrationLog.createMany({ data: [
    { organizationId: O, source: "Cardcom", body: "charge.succeeded · CL-1042 · ₪21,060", result: "נקלט", tone: "ok", createdAt: daysAgo(0) },
    { organizationId: O, source: "CRM · HubSpot", body: "client.created · אורן תעשיות בע״מ", result: "עודכן CL-1042", tone: "ok", createdAt: daysAgo(0) },
    { organizationId: O, source: "Cardcom", body: "charge.failed · CL-1027 · ₪13,300", result: "נקלט · נפתחה חריגה", tone: "warn", createdAt: daysAgo(1) },
    { organizationId: O, source: "CRM · HubSpot", body: "client.created · ללא ח.פ", result: "נדחה · שדה חובה חסר", tone: "bad", createdAt: daysAgo(1) },
  ] });

  // notifications for Dana
  const N: [string, string, string, string, boolean][] = [
    ["approval", "דרישת תשלום ממתינה לאישורך", "Northwind Analytics · $8,600 · ממתין יום", "/approvals", false],
    ["exception", "זוהתה חשבונית כפולה", "אורבן מדיה · ₪28,400", "/exceptions", false],
    ["bank", "שינוי חשבון בנק ממתין לאימות", "פרינט האוס דפוס · הוזן אתמול", "/exceptions", false],
    ["paid", "תשלום בוצע", "CloudCore Hosting · $4,200", "/finance", true],
    ["doc", "מסמך פג תוקף", "פרינט האוס דפוס · אישור ניהול ספרים", "/documents", true],
    ["client", "חיוב קארדקום נדחה", "טעם הבית מרקטס · ₪13,300", "/clients", false],
    ["contract", "חוזה ממתין לחתימת החברה", "CloudCore Hosting", "/contracts", true],
  ];
  for (const u of [dana, admin]) for (const [kind, title, body, link, read] of N) await db.notification.create({ data: { userId: u.id, kind, title, body, link, read, createdAt: daysAgo(read ? 2 : 0) } });

  await db.auditEvent.create({ data: { organizationId: O, actorName: "system", action: "seed", entityType: "Organization", entityId: O, source: "system" } });
  console.log("\n✔ Seed complete. Users (password: Payrail2026!):");
  console.log("  admin@sabatier.demo (Admin) · dana@sabatier.demo (Finance Mgr) · uri@ / noam@ (Dept Mgr) · rotem@ (Finance team) · alon@ (Vendor Mgr) · michal@ (Client Mgr) · ronit@ (CFO)");
  console.log("  Supplier portal: billing@urbanmedia.co.il (code shown in Settings → Email outbox)");
  console.log("  Demo onboarding link: /onboard/demo-invite-microcopy · Receipt upload: /upload/demo-receipt-technoflow");
  console.log("  API key (HubSpot):", apiKey, "\n");
}

main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
