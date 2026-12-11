
const NIS = n => "₪" + n.toLocaleString("en-US");
const USD = n => "$" + n.toLocaleString("en-US");
const PILL_BASE = "display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:11.5px;line-height:1.5;white-space:nowrap;";
const TONE = {
  ok: ["var(--ok-bg)", "var(--ok-ink)", "var(--ok)"],
  warn: ["var(--warn-bg)", "var(--warn-ink)", "var(--warn)"],
  bad: ["var(--bad-bg)", "var(--bad-ink)", "var(--bad)"],
  info: ["var(--brand-50)", "var(--brand-800)", "var(--brand)"],
  neutral: ["var(--fill)", "var(--ink-2)", "var(--ink-3)"]
};

const DARK = {
  "--canvas": "#0f1318", "--surface": "#161b22", "--fill": "#1c232b", "--fill-2": "#262f3a",
  "--line": "rgba(255,255,255,.08)", "--line-2": "rgba(255,255,255,.17)",
  "--ink": "#e9edf2", "--ink-2": "#a8b2be", "--ink-3": "#78838f",
  "--brand": "#7aa6d0", "--brand-50": "#16222e", "--brand-100": "#1b2a39", "--brand-200": "#24384b",
  "--brand-700": "#9cc0e4", "--brand-800": "#cfe2f5",
  "--brand-solid": "#3f6f9e", "--brand-solid-hover": "#4d82b5", "--on-brand": "#ffffff", "--on-bad": "#ffffff",
  "--paper": "#1b212a",
  "--ok": "#4fb489", "--ok-bg": "#13291f", "--ok-ink": "#86d6ad",
  "--warn": "#d9a441", "--warn-bg": "#2b2213", "--warn-ink": "#e8c278",
  "--bad": "#db7561", "--bad-bg": "#2d1a16", "--bad-ink": "#f0a596",
  "--sh-1": "0 1px 2px rgba(0,0,0,.45)", "--sh-2": "0 6px 18px rgba(0,0,0,.45)", "--sh-3": "0 18px 44px rgba(0,0,0,.6)"
};

class Component extends DCLogic {
  state = {
    screen: "dashboard", query: "", range: "month", toast: null, loading: false, userMenu: false,
    theme: "light", chatOpen: false, chatInput: "",
    invStep: 1, invError: false, conId: null, conTab: "list", tplId: null,
    recView: "all", recDone: false, recError: "",
    docModal: null,
    recRules: { d3: true, d7: true, d14: true, block: true },
    docRules: { lead: 30, workOnly: true, notifyOwner: true },
    docNotices: ["SUP-000161"],
    clientStatusLog: {
      "CL-1027": [{ status: "hold", label: "בהשהיה", at: "12.09.2026, 09:14", by: "תומר סלע" }, { status: "active", label: "פעיל", at: "15.11.2025, 10:02", by: "תומר סלע" }],
      "CL-1012": [{ status: "inactive", label: "לא פעיל", at: "02.09.2026, 16:40", by: "תומר סלע" }, { status: "active", label: "פעיל", at: "10.08.2025, 08:30", by: "תומר סלע" }]
    },
    budgetCtl: { system: true, per: { "SUP-000124": "on", "SUP-000118": "on", "SUP-000131": "off" } },
    consumed: [],
    docView: "all", anaMode: "cat", repType: "תשלומים לספקים", repRange: "ספטמבר 2026", notifFilter: "all",
    notifs: [
      { id: "n1", kind: "approval", title: "דרישת תשלום ממתינה לאישורך", body: "טכנופלו מערכות · ₪61,200 · ממתין 3 ימים", when: "היום 08:30", read: false, screen: "approvals" },
      { id: "n2", kind: "exception", title: "זוהתה חשבונית כפולה", body: "אורבן מדיה · חשבונית 23455 · ₪28,400", when: "היום 08:55", read: false, screen: "exceptions" },
      { id: "n3", kind: "bank", title: "שינוי חשבון בנק ממתין לאימות", body: "פרינט האוס דפוס · הוזן אתמול 17:20", when: "אתמול 17:20", read: false, screen: "exceptions" },
      { id: "n4", kind: "paid", title: "תשלום בוצע", body: "CloudCore Hosting · $4,200 · אסמכתא 884123", when: "היום 09:42", read: true, screen: "finance" },
      { id: "n5", kind: "doc", title: "מסמך פג תוקף", body: "פרינט האוס דפוס · אישור ניהול ספרים", when: "אתמול 06:00", read: true, screen: "documents" },
      { id: "n6", kind: "client", title: "חיוב קארדקום נדחה", body: "טעם הבית מרקטס · ₪13,300 · כרטיס ללא יתרה", when: "אתמול 14:20", read: false, screen: "clients" },
      { id: "n7", kind: "contract", title: "חוזה ממתין לחתימת החברה", body: "CloudCore Hosting · CON-2026-041", when: "לפני 4 ימים", read: true, screen: "contracts" },
      { id: "n8", kind: "budget", title: "חריגה מתקציב מדיה", body: "מגן ביטוח דיגיטל · 104% מהתקציב המאושר", when: "לפני 2 ימים", read: true, screen: "budget" }
    ],
    notifPrefs: [
      { ev: "דרישה ממתינה לאישורי", mail: true, app: true, slack: false },
      { ev: "חריגה או חשד לכפילות", mail: true, app: true, slack: true },
      { ev: "שינוי פרטי בנק", mail: true, app: true, slack: true },
      { ev: "תשלום בוצע", mail: false, app: true, slack: false },
      { ev: "מסמך לקראת פקיעה", mail: true, app: true, slack: false },
      { ev: "חריגת רווחיות לקוח", mail: true, app: true, slack: true }
    ],
    allocModal: null,
    newAlloc: { cl: "", project: "", month: "ספטמבר", year: "2026", amount: "" },
    addModal: false, manual: { name: "", regNo: "", type: "חברה בע\"מ", email: "", phone: "", cat: "שיווק", owner: "דנה לוי", access: true }, manualErr: "",
    invSent: null,
    onb: { sup: "", step: 0, done: false, err: "", signed: false, docs: {}, v: {} },
    supBudgets: [
      { sup: "SUP-000124", cl: "CL-1038", project: "ניהול מדיה · פארמה־טק", month: "ספטמבר 2026", budget: 18600, used: 0, status: "open" },
      { sup: "SUP-000124", cl: "CL-1031", project: "קמפיין ליבה · מגן דיגיטל", month: "ספטמבר 2026", budget: 5200, used: 0, status: "open" },
      { sup: "SUP-000124", cl: "CL-1012", project: "ניהול מדיה · קמפוס לרנינג", month: "ספטמבר 2026", budget: 5400, used: 5400, status: "open" },
      { sup: "SUP-000124", cl: "CL-1038", project: "ניהול מדיה · פארמה־טק", month: "אוגוסט 2026", budget: 28400, used: 28400, status: "closed" },
      { sup: "SUP-000118", cl: "CL-1042", project: "דפי נחיתה · אורן תעשיות", month: "ספטמבר 2026", budget: 6400, used: 0, status: "open" },
      { sup: "SUP-000118", cl: "CL-1019", project: "אינטגרציות · Vertex", month: "ספטמבר 2026", budget: 9600, used: 0, status: "open" },
      { sup: "SUP-000118", cl: "CL-1042", project: "דפי נחיתה · אורן תעשיות", month: "אוגוסט 2026", budget: 61200, used: 61200, status: "closed" },
      { sup: "SUP-000166", cl: "CL-1042", project: "צילומי מוצר · אורן תעשיות", month: "ספטמבר 2026", budget: 4800, used: 0, status: "open" },
      { sup: "SUP-000131", cl: "CL-1038", project: "פלטפורמת נתונים · פארמה־טק", month: "ספטמבר 2026", budget: 8808, used: 8808, status: "open" },
      { sup: "SUP-000161", cl: "CL-1027", project: "הפקות טעימות · טעם הבית", month: "ספטמבר 2026", budget: 9350, used: 9350, status: "open" },
      { sup: "SUP-000155", cl: "CL-1027", project: "שילוט ודפוס · טעם הבית", month: "ספטמבר 2026", budget: 1800, used: 0, status: "open" },
      { sup: "SUP-000155", cl: "CL-1012", project: "חומרי הדפסה · קמפוס לרנינג", month: "ספטמבר 2026", budget: 3900, used: 0, status: "open" }
    ],
    docReq: { type: "חשבונית מס / קבלה", month: "מאי", year: "2026", payId: "", note: "", link: true },
    docRequests: [
      { sup: "SUP-000142", type: "חשבונית מס / קבלה", period: "יולי 2026", when: "לפני 2 ימים", status: "pending" },
      { sup: "SUP-000118", type: "חשבונית מס / קבלה", period: "יולי 2026", when: "לפני 5 ימים", status: "pending" }
    ],
    clientId: "CL-1042", clientTab: "overview", fieldModal: false, linkModal: false, threadInput: "",
    viewAs: "admin", settingsTab: "perms",
    helpOpen: false,
    portalSup: "SUP-000124", portalTab: "home", portalErr: "", portalDone: null,
    portalReq: { budget: 0, invoice: "", amount: "", desc: "", file: false },
    sim: { newClients: 2, retainer: 15000, churn: 4, supGrowth: 2, mediaChange: 0, usd: 3.67, delay: 0, months: 6 },
    simSaved: [],
    budgetLog: { "ספטמבר 2026": { "CL-1038": [{ from: 190000, to: 210000, by: "מיכל ברנע", role: "מנהלת מוצר", at: "08.09.2026, 11:20", note: "הלקוח הגדיל תקציב לקמפיין השקה", scope: "onward" }], "CL-1031": [{ from: 40000, to: 45000, by: "מיכל ברנע", role: "מנהלת מוצר", at: "03.09.2026, 15:05", note: "תוספת לחודש ספטמבר בלבד", scope: "month" }] } },
    mediaEdit: { amount: "", scope: "month", note: "" },
    budgetClosed: { "אוגוסט 2026": { by: "אורי כהן · קמפיינר", at: "31.08.2026, 17:48" } },
    meta: {
      "CL-1042": { acct: "act_118200447", name: "Oren Industries · Performance", spend: 96400, synced: "היום 08:00", cur: "ILS" },
      "CL-1038": { acct: "act_220931188", name: "PharmaTech IL · Main", spend: 188300, synced: "היום 08:00", cur: "ILS" }
    },
    metaModal: false, metaPick: "act_331200917",
    adConns: {
      meta: { on: true, name: "Nordia Digital · Business Manager", id: "BM 1022845519", accts: 4, synced: "היום 06:00" },
      google: { on: true, name: "Nordia Digital · MCC", id: "412-883-1020", accts: 2, synced: "היום 06:00" }
    },
    campaigns: [
      { id: "m1", plat: "meta", acct: "Oren Industries · Performance", name: "OREN_Leads_Sep", spend: 58200, client: "CL-1042", how: "rule", live: true },
      { id: "m2", plat: "meta", acct: "Oren Industries · Performance", name: "OREN_Retargeting_AO", spend: 38200, client: "CL-1042", how: "rule", live: true },
      { id: "g1", plat: "google", acct: "Nordia Clients · Search", name: "OREN_Search_Brand", spend: 14600, client: "CL-1042", how: "rule", live: true },
      { id: "m3", plat: "meta", acct: "PharmaTech IL · Main", name: "PHARMA_Launch_HCP", spend: 121300, client: "CL-1038", how: "rule", live: true },
      { id: "m4", plat: "meta", acct: "PharmaTech IL · Main", name: "PHARMA_Brand_Awareness", spend: 67000, client: "CL-1038", how: "rule", live: true },
      { id: "g2", plat: "google", acct: "Nordia Clients · Search", name: "PHARMA_Search_Generic", spend: 9800, client: "CL-1038", how: "rule", live: true },
      { id: "m5", plat: "meta", acct: "Magen Digital · Leads", name: "MAGEN_Leads_Car", spend: 18900, client: "CL-1031", how: "rule", live: true },
      { id: "g3", plat: "google", acct: "Nordia Clients · Search", name: "MAGEN_Search_Insurance", spend: 21400, client: "CL-1031", how: "rule", live: true },
      { id: "g4", plat: "google", acct: "Nordia Clients · PMax", name: "TAAM_PMax_Stores", spend: 12300, client: "CL-1027", how: "rule", live: false },
      { id: "m6", plat: "meta", acct: "Nordia Digital · Sandbox", name: "Summer_Promo_Test", spend: 3450, client: "", how: "", live: true },
      { id: "g5", plat: "google", acct: "Nordia Clients · Search", name: "Brand_Search_New", spend: 2180, client: "", how: "", live: true }
    ],
    adRules: [
      { prefix: "OREN_", client: "CL-1042" }, { prefix: "PHARMA_", client: "CL-1038" },
      { prefix: "MAGEN_", client: "CL-1031" }, { prefix: "TAAM_", client: "CL-1027" }, { prefix: "CAMPUS_", client: "CL-1012" }
    ],
    adFilter: "all", adNewRule: { prefix: "", client: "CL-1042" },
    users: [
      { id: "U1", name: "דנה לוי", email: "dana@nordia.co.il", role: "finmgr", mfa: true, last: "עכשיו", status: "active", over: {} },
      { id: "U2", name: "אורי כהן", email: "uri@nordia.co.il", role: "dept", mfa: true, last: "לפני שעה", status: "active", over: { export: true } },
      { id: "U3", name: "מיכל ברנע", email: "michal@nordia.co.il", role: "clientmgr", mfa: true, last: "היום 09:12", status: "active", over: {} },
      { id: "U4", name: "תומר סלע", email: "tomer@nordia.co.il", role: "clientmgr", mfa: false, last: "אתמול", status: "active", over: { approve: false } },
      { id: "U5", name: "אלון פרידמן", email: "alon@nordia.co.il", role: "vendor", mfa: true, last: "לפני 3 ימים", status: "active", over: {} },
      { id: "U6", name: "רותם גל", email: "rotem@nordia.co.il", role: "finteam", mfa: true, last: "היום 07:50", status: "active", over: {} },
      { id: "U7", name: "שירן אבוטבול", email: "shiran@nordia.co.il", role: "viewer", mfa: false, last: "—", status: "invited", over: {} }
    ],
    userSel: "U2",
    actPerms: {
      admin: { approve: true, pay: true, editBank: true, invite: true, export: true, editBudget: true, manageUsers: true, useAi: true },
      vendor: { approve: false, pay: false, editBank: false, invite: true, export: true, editBudget: false, manageUsers: false, useAi: true },
      dept: { approve: true, pay: false, editBank: false, invite: false, export: false, editBudget: false, manageUsers: false, useAi: true },
      finmgr: { approve: true, pay: true, editBank: true, invite: false, export: true, editBudget: true, manageUsers: false, useAi: true },
      finteam: { approve: false, pay: true, editBank: false, invite: false, export: true, editBudget: false, manageUsers: false, useAi: true },
      clientmgr: { approve: false, pay: false, editBank: false, invite: false, export: true, editBudget: true, manageUsers: false, useAi: true },
      viewer: { approve: false, pay: false, editBank: false, invite: false, export: false, editBudget: false, manageUsers: false, useAi: false }
    },
    budgetMonth: "ספטמבר 2026", budgetSel: [], bulkMode: "pct", bulkValue: "100",
    budgetAccess: [
      { user: "דנה לוי", role: "Finance Manager", since: "מרץ 2025" },
      { user: "מיכל ברנע", role: "Client Director", since: "מרץ 2025" },
      { user: "—", role: "מקום פנוי · טרם הוגדר", since: "—" }
    ],
    budgets: {
      "ספטמבר 2026": { "CL-1042": { approved: 120000, spent: 112400 }, "CL-1038": { approved: 210000, spent: 198600 }, "CL-1031": { approved: 45000, spent: 46900 }, "CL-1027": { approved: 60000, spent: 38200 }, "CL-1012": { approved: 20000, spent: 19100 } },
      "אוגוסט 2026": { "CL-1042": { approved: 120000, spent: 118900 }, "CL-1038": { approved: 190000, spent: 187300 }, "CL-1031": { approved: 45000, spent: 44100 }, "CL-1027": { approved: 60000, spent: 51800 }, "CL-1012": { approved: 20000, spent: 20400 } }
    },
    apiCfg: { autoCreate: true, updateExisting: true, notify: false },
    apiMap: [
      { ext: "company_name", sys: "name" }, { ext: "vat_id", sys: "legal" },
      { ext: "contact_person", sys: "contact" }, { ext: "email", sys: "email" },
      { ext: "phone", sys: "phone" }, { ext: "monthly_fee", sys: "retainer" },
      { ext: "media_budget", sys: "media" }, { ext: "deal_share", sys: "dealPct" }
    ],
    apiLog: [
      { t: "היום 09:41", src: "Cardcom", body: "charge.succeeded · CL-1042 · ₪21,060", res: "נקלט", tone: "ok" },
      { t: "היום 08:12", src: "CRM · HubSpot", body: "client.created · אורן תעשיות בע\"מ", res: "עודכן CL-1042", tone: "ok" },
      { t: "אתמול 17:55", src: "CRM · HubSpot", body: "client.created · טעם הבית מרקטס", res: "נוצר CL-1027", tone: "ok" },
      { t: "אתמול 14:20", src: "Cardcom", body: "charge.failed · CL-1027 · ₪13,300", res: "נקלט · נפתחה חריגה", tone: "warn" },
      { t: "אתמול 11:03", src: "CRM · HubSpot", body: "client.created · ללא ח.פ", res: "נדחה · שדה חובה חסר", tone: "bad" }
    ],
    perms: {
      admin: { dashboard: "full", suppliers: "full", payments: "full", approvals: "full", finance: "full", exceptions: "full", contracts: "full", documents: "full", receipts: "full", clients: "full", analytics: "full", reports: "full", settings: "full" },
      vendor: { dashboard: "full", suppliers: "full", payments: "read", approvals: "none", finance: "none", exceptions: "read", contracts: "full", documents: "full", receipts: "read", clients: "none", analytics: "read", reports: "read", settings: "none" },
      dept: { dashboard: "full", suppliers: "read", payments: "read", approvals: "full", finance: "none", exceptions: "read", contracts: "read", documents: "read", receipts: "none", clients: "read", analytics: "read", reports: "read", settings: "none" },
      finmgr: { dashboard: "full", suppliers: "full", payments: "full", approvals: "full", finance: "full", exceptions: "full", contracts: "read", documents: "full", receipts: "full", clients: "full", analytics: "full", reports: "full", settings: "read" },
      finteam: { dashboard: "full", suppliers: "read", payments: "full", approvals: "none", finance: "full", exceptions: "full", contracts: "none", documents: "read", receipts: "full", clients: "read", analytics: "read", reports: "full", settings: "none" },
      clientmgr: { dashboard: "full", suppliers: "read", payments: "read", approvals: "none", finance: "none", exceptions: "read", contracts: "read", documents: "read", receipts: "none", clients: "full", analytics: "read", reports: "read", settings: "none" },
      viewer: { dashboard: "read", suppliers: "read", payments: "read", approvals: "none", finance: "none", exceptions: "none", contracts: "read", documents: "read", receipts: "none", clients: "none", analytics: "read", reports: "read", settings: "none" }
    },
    sens: {
      admin: { bank: true, profit: true, tax: true, audit: true },
      vendor: { bank: false, profit: false, tax: true, audit: false },
      dept: { bank: false, profit: false, tax: false, audit: false },
      finmgr: { bank: true, profit: true, tax: true, audit: true },
      finteam: { bank: true, profit: false, tax: true, audit: false },
      clientmgr: { bank: false, profit: true, tax: false, audit: false },
      viewer: { bank: false, profit: false, tax: false, audit: false }
    },
    newField: { label: "", type: "currency", group: "מסחרי", value: "" },
    newLink: { sup: "SUP-000124", cost: "8,000", note: "ניהול קמפיינים" },
    clientFields: [
      { key: "legal", label: "ח.פ / עוסק", type: "text", group: "זיהוי" },
      { key: "clientNo", label: "מספר לקוח", type: "text", group: "זיהוי" },
      { key: "contact", label: "איש קשר", type: "text", group: "זיהוי" },
      { key: "phone", label: "טלפון", type: "phone", group: "זיהוי" },
      { key: "email", label: "אימייל", type: "email", group: "זיהוי" },
      { key: "setup", label: "עלות הקמה", type: "currency", group: "מסחרי" },
      { key: "retainer", label: "ריטיינר חודשי", type: "currency", group: "מסחרי" },
      { key: "media", label: "תקציב ממומן חודשי", type: "currency", group: "מסחרי" },
      { key: "dealPct", label: "אחוז מעסקה", type: "percent", group: "מסחרי" },
      { key: "terms", label: "תנאי תשלום", type: "text", group: "מסחרי" }
    ],
    fieldCatalog: [
      { key: "mgmtPct", label: "אחוז ניהול מדיה", type: "percent", group: "מסחרי", value: "12%" },
      { key: "platformFee", label: "עמלת פלטפורמה", type: "percent", group: "מסחרי", value: "2.5%" },
      { key: "roas", label: "יעד ROAS", type: "number", group: "ביצועים", value: "4.2" },
      { key: "credit", label: "מסגרת אשראי", type: "currency", group: "מסחרי", value: "₪60,000" },
      { key: "renewal", label: "תאריך חידוש", type: "date", group: "מסחרי", value: "31.12.2026" },
      { key: "acct", label: "כרטיס הנה״ח", type: "text", group: "זיהוי", value: "4001-22" },
      { key: "channel", label: "ערוץ רכישה", type: "select", group: "ביצועים", value: "הפניה" }
    ],
    clients: [
      { id: "CL-1042", name: "אורן תעשיות בע\"מ", status: "active", owner: "מיכל ברנע", since: "מרץ 2025", cardcom: "CC-88412",
        vals: { legal: "ח.פ 513882001", clientNo: "1042", contact: "יעל אורן", phone: "03-6120044", email: "yael@oren-ind.co.il", setup: "₪9,500", retainer: "₪18,000", media: "₪120,000", dealPct: "12%", terms: "שוטף+30" } },
      { id: "CL-1038", name: "פארמה־טק ישראל", status: "active", owner: "מיכל ברנע", since: "ינואר 2024", cardcom: "CC-88390", partner: "PT-01", pdir: "joint", feeType: "pct", fee: 30,
        vals: { legal: "ח.פ 512774410", clientNo: "1038", contact: "רון אלדד", phone: "09-7788220", email: "ron@pharmatech.co.il", setup: "₪14,000", retainer: "₪24,000", media: "₪210,000", dealPct: "10%", terms: "שוטף+45" } },
      { id: "CL-1031", name: "מגן ביטוח דיגיטל", status: "active", owner: "תומר סלע", since: "יוני 2025", cardcom: "CC-88361", partner: "PT-03", pdir: "in", feeType: "pct", fee: 8,
        vals: { legal: "ח.פ 514002288", clientNo: "1031", contact: "שני מגן", phone: "03-9004411", email: "shani@magen.co.il", setup: "₪6,000", retainer: "₪12,000", media: "₪45,000", dealPct: "10%", terms: "שוטף+30" } },
      { id: "CL-1027", name: "טעם הבית מרקטס", status: "hold", owner: "תומר סלע", since: "נובמבר 2025", cardcom: "CC-88327", partner: "PT-01", pdir: "in", feeType: "fixed", fee: 2500,
        vals: { legal: "ח.פ 515118800", clientNo: "1027", contact: "אבי טעם", phone: "08-8551200", email: "avi@taam.co.il", setup: "₪4,500", retainer: "₪8,500", media: "₪60,000", dealPct: "8%", terms: "שוטף+30" } },
      { id: "CL-1019", name: "Vertex Mobility", status: "active", owner: "מיכל ברנע", since: "פברואר 2026", cardcom: "CC-88290", partner: "PT-02", pdir: "in", feeType: null, fee: null,
        vals: { legal: "Reg. 4410229 · UK", clientNo: "1019", contact: "Dana Reed", phone: "+44 20 3000 1122", email: "ap@vertexmobility.com", setup: "$3,000", retainer: "$6,000", media: "—", dealPct: "—", terms: "שוטף+45" } },
      { id: "CL-1012", name: "קמפוס לרנינג", status: "inactive", owner: "תומר סלע", since: "אוגוסט 2025", cardcom: "CC-88201", partner: "PT-02", pdir: "out", feeType: "pct", fee: 10,
        vals: { legal: "ח.פ 513667711", clientNo: "1012", contact: "נעמה קמפוס", phone: "04-8112200", email: "naama@campus.co.il", setup: "₪3,000", retainer: "₪6,000", media: "₪20,000", dealPct: "7%", terms: "שוטף+60" } }
    ],
    partners: [
      { id: "PT-01", name: "סטודיו ארגמן", kind: "סוכנות קריאייטיב", contact: "עידו ארגמן", },
      { id: "PT-02", name: "Blue Peak Media", kind: "סוכנות מדיה · בריטניה", contact: "Sarah Cole", },
      { id: "PT-03", name: "גל קונסלטינג", kind: "ייעוץ עסקי", contact: "גל שמיר" }
    ],
    clSrc: "all",
    ptFilter: "all",
    advanced: (() => { try { return localStorage.getItem("payrail-adv") === "1"; } catch (e) { return false; } })(),
    cardcom: [
      { cl: "CL-1042", date: "15.09.2026", amount: 21060, method: "הוראת קבע", status: "ok", ref: "CC-4471182", doc: "חשבונית מס 4471", note: "ריטיינר ספטמבר + מדיה" },
      { cl: "CL-1042", date: "15.08.2026", amount: 21060, method: "הוראת קבע", status: "ok", ref: "CC-4468910", doc: "חשבונית מס 4402", note: "ריטיינר אוגוסט" },
      { cl: "CL-1042", date: "02.08.2026", amount: 9500, method: "העברה בנקאית", status: "ok", ref: "CC-4460022", doc: "חשבונית מס 4388", note: "עלות הקמה" },
      { cl: "CL-1038", date: "14.09.2026", amount: 45000, method: "כרטיס אשראי", status: "ok", ref: "CC-4470881", doc: "חשבונית מס 4470", note: "ריטיינר + 10% מעסקה" },
      { cl: "CL-1038", date: "14.08.2026", amount: 45000, method: "כרטיס אשראי", status: "ok", ref: "CC-4467120", doc: "חשבונית מס 4399", note: "ריטיינר אוגוסט" },
      { cl: "CL-1031", date: "10.09.2026", amount: 16500, method: "ביט", status: "ok", ref: "CC-4469902", doc: "חשבונית מס 4465", note: "ריטיינר ספטמבר" },
      { cl: "CL-1027", date: "12.09.2026", amount: 13300, method: "הוראת קבע", status: "failed", ref: "CC-4470112", doc: "—", note: "כרטיס נדחה · יתרה לא מספקת" },
      { cl: "CL-1019", date: "08.09.2026", amount: 22020, method: "העברה בנקאית", status: "ok", ref: "CC-4469330", doc: "Invoice 4460", note: "$6,000 · שער 3.67" },
      { cl: "CL-1012", date: "05.09.2026", amount: 7400, method: "הוראת קבע", status: "ok", ref: "CC-4468441", doc: "חשבונית מס 4455", note: "ריטיינר ספטמבר" }
    ],
    clientThreads: {
      "CL-1042": [
        { who: "מיכל ברנע", role: "מנהלת לקוח", when: "היום 09:12", text: "הלקוח אישר הגדלת תקציב מדיה ל־₪140,000 מאוקטובר. אפשר לעדכן את ההוראת קבע?", mine: false },
        { who: "דנה לוי", role: "הנהלת חשבונות", when: "היום 09:31", text: "מעדכנת בקארדקום. החיוב הבא ב־15.10 יהיה ₪23,460 כולל אחוז מעסקה.", mine: true },
        { who: "מיכל ברנע", role: "מנהלת לקוח", when: "היום 09:34", text: "מעולה. נשלח לו אישור בכתב כדי שיהיה תיעוד.", mine: false }
      ],
      "CL-1027": [
        { who: "דנה לוי", role: "הנהלת חשבונות", when: "אתמול 16:40", text: "ההוראת קבע נדחתה — כרטיס ללא יתרה. צריך לתפוס אותם לפני סוף החודש.", mine: true },
        { who: "תומר סלע", role: "מנהל לקוח", when: "אתמול 17:05", text: "דיברתי עם אבי, הם מעבירים כרטיס חדש מחר. סימנתי תזכורת.", mine: false }
      ],
      "CL-1012": [
        { who: "דנה לוי", role: "הנהלת חשבונות", when: "לפני 3 ימים", text: "שימו לב: עלות הספקים על הלקוח הזה גבוהה מההכנסה. צריך להחליט אם מעלים מחיר או מצמצמים ספקים.", mine: true }
      ]
    },
    clientReminders: [
      { cl: "CL-1042", when: "15.10.2026", label: "חיוב הוראת קבע מוגדל", amount: "₪23,460", who: "דנה לוי", kind: "חיוב עתידי", done: false },
      { cl: "CL-1042", when: "01.12.2026", label: "שיחת חידוש שנתי", amount: "—", who: "מיכל ברנע", kind: "חידוש", done: false },
      { cl: "CL-1027", when: "18.09.2026", label: "גביית חיוב שנדחה", amount: "₪13,300", who: "דנה לוי", kind: "גבייה", done: false },
      { cl: "CL-1038", when: "14.10.2026", label: "חיוב ריטיינר אוקטובר", amount: "₪45,000", who: "מערכת", kind: "חיוב עתידי", done: false },
      { cl: "CL-1012", when: "25.09.2026", label: "החלטה על תמחור מחדש", amount: "—", who: "תומר סלע", kind: "רווחיות", done: false }
    ],
    rec: { supNo: "SUP-000118", payId: "PAY-2026-001236", month: "יולי", year: "2026", docNo: "", docDate: "16.09.2026", amount: "₪24,800", note: "", file: false },
    receipts: [
      { payId: "PAY-2026-001240", sup: "CloudCore Hosting Inc", supNo: "SUP-000172", paid: "05.09.2026", amount: "$4,200", month: "אוגוסט 2026", docNo: "RC-88213", docDate: "06.09.2026", status: "received", kind: "Invoice + Receipt" },
      { payId: "PAY-2026-001236", sup: "טכנופלו מערכות בע\"מ", supNo: "SUP-000118", paid: "05.09.2026", amount: "₪24,800", month: "יולי 2026", docNo: "", docDate: "", status: "missing", kind: "חשבונית מס / קבלה", sent: 2, next: "19.09.2026" },
      { payId: "PAY-2026-001198", sup: "נכסי רמת החייל", supNo: "SUP-000098", paid: "30.08.2026", amount: "₪96,000", month: "אוגוסט 2026", docNo: "8841-R", docDate: "31.08.2026", status: "received", kind: "קבלה" },
      { payId: "PAY-2026-001184", sup: "אורבן מדיה בע\"מ", supNo: "SUP-000124", paid: "05.08.2026", amount: "₪23,100", month: "יולי 2026", docNo: "23401", docDate: "06.08.2026", status: "received", kind: "חשבונית מס / קבלה" },
      { payId: "PAY-2026-001177", sup: "יעל ברקוביץ׳ — ייעוץ", supNo: "SUP-000142", paid: "05.08.2026", amount: "₪18,000", month: "יולי 2026", docNo: "", docDate: "", status: "missing", kind: "חשבונית מס / קבלה", sent: 3, next: "הסלמה · חסימת תשלום הבא" },
      { payId: "PAY-2026-001160", sup: "משרד עו\"ד שגב ושותפים", supNo: "SUP-000109", paid: "01.08.2026", amount: "₪42,000", month: "יוני 2026", docNo: "8802", docDate: "02.08.2026", status: "received", kind: "חשבונית מס / קבלה" }
    ],
    inv: { template: "הסכם מסגרת לשירותים", formTpl: "חברה בע\"מ", name: "", email: "", phone: "", cat: "שיווק", dept: "שיווק", owner: "דנה לוי", cur: "ILS", terms: "שוטף+30", docs: ["אישור ניהול ספרים", "אישור ניכוי מס במקור", "תעודת התאגדות / עוסק", "אישור בעלות חשבון בנק"], expiry: "14 יום", contract: true },
    chatMsgs: [{ role: "ai", text: "שלום דנה. אני מחובר לנתוני נורדיה דיגיטל — ספקים, דרישות תשלום, חוזים ומסמכים. אפשר לשאול בשפה חופשית, או לבחור אחת מההצעות.", bullets: [], link: null }],
    supId: "SUP-000124", supTab: "overview", view: "all", cat: "all", listQuery: "", sel: [], page: 1,
    reqId: "PAY-2026-001281", payView: "all", paySel: [], threadTab: "supplier", modal: null, handled: [],
    finView: "finance", finSel: [], payModal: null, excId: null, batchName: "תשלומי ספקים · 15 בספטמבר",
    requests: [
      { id: "PAY-2026-001281", sup: "SUP-000124", supplier: "אורבן מדיה בע\"מ", invoice: "23455", amount: 28400, cur: "ILS", vat: 4332, month: "אוגוסט 2026", status: "manager", waitingDays: 2, due: "15 בספטמבר", dept: "שיווק", flag: "23% מעל הממוצע", desc: "ניהול קמפיין דיגיטלי — אוגוסט" },
      { id: "PAY-2026-001279", sup: "SUP-000118", supplier: "טכנופלו מערכות בע\"מ", invoice: "TF-9921", amount: 61200, cur: "ILS", vat: 9335, month: "אוגוסט 2026", status: "manager", waitingDays: 3, due: "15 בספטמבר", dept: "תשתיות", flag: "", desc: "תחזוקת מערכות רבעונית" },
      { id: "PAY-2026-001277", sup: "SUP-000131", supplier: "Northwind Analytics Ltd", invoice: "NW-4402", amount: 8600, cur: "USD", vat: 0, month: "אוגוסט 2026", status: "finance", waitingDays: 1, due: "20 בספטמבר", dept: "מוצר", flag: "ניכוי במקור 15%", desc: "מנוי פלטפורמת נתונים" },
      { id: "PAY-2026-001275", sup: "SUP-000109", supplier: "משרד עו\"ד שגב ושותפים", invoice: "8811", amount: 42000, cur: "ILS", vat: 6407, month: "אוגוסט 2026", status: "finance", waitingDays: 4, due: "10 בספטמבר", dept: "משפטי", flag: "באיחור", desc: "ליווי הסכם ספקים" },
      { id: "PAY-2026-001272", sup: "SUP-000161", supplier: "גרין קייטרינג", invoice: "1204", amount: 9350, cur: "ILS", vat: 1426, month: "אוגוסט 2026", status: "ready", waitingDays: 0, due: "15 בספטמבר", dept: "תפעול", flag: "", desc: "כיבוד משרדי — אוגוסט" },
      { id: "PAY-2026-001268", sup: "SUP-000142", supplier: "יעל ברקוביץ׳ — ייעוץ", invoice: "331", amount: 18000, cur: "ILS", vat: 2746, month: "אוגוסט 2026", status: "ready", waitingDays: 0, due: "15 בספטמבר", dept: "HR", flag: "", desc: "ייעוץ ארגוני" },
      { id: "PAY-2026-001265", sup: "SUP-000155", supplier: "פרינט האוס דפוס", invoice: "77120", amount: 12450, cur: "ILS", vat: 1899, month: "אוגוסט 2026", status: "changes", waitingDays: 5, due: "—", dept: "שיווק", flag: "מסמך חסר", desc: "הדפסת חומרי תערוכה" },
      { id: "PAY-2026-001261", sup: "SUP-000124", supplier: "אורבן מדיה בע\"מ", invoice: "23455", amount: 28400, cur: "ILS", vat: 4332, month: "אוגוסט 2026", status: "exception", waitingDays: 1, due: "—", dept: "שיווק", flag: "חשבונית כפולה", desc: "ניהול קמפיין דיגיטלי — אוגוסט" },
      { id: "PAY-2026-001254", sup: "SUP-000098", supplier: "נכסי רמת החייל", invoice: "R-0926", amount: 96000, cur: "ILS", vat: 14644, month: "ספטמבר 2026", status: "scheduled", waitingDays: 0, due: "30 בספטמבר", dept: "תפעול", flag: "", desc: "שכירות משרדים — ספטמבר" },
      { id: "PAY-2026-001240", sup: "SUP-000172", supplier: "CloudCore Hosting Inc", invoice: "CC-88213", amount: 4200, cur: "USD", vat: 0, month: "אוגוסט 2026", status: "paid", waitingDays: 0, due: "5 בספטמבר", dept: "תשתיות", flag: "", desc: "אחסון ותעבורה" },
      { id: "PAY-2026-001236", sup: "SUP-000118", supplier: "טכנופלו מערכות בע\"מ", invoice: "TF-9874", amount: 24800, cur: "ILS", vat: 3783, month: "יולי 2026", status: "paid", waitingDays: 0, due: "5 בספטמבר", dept: "תשתיות", flag: "", desc: "תחזוקת מערכות — יולי" },
      { id: "PAY-2026-001229", sup: "SUP-000166", supplier: "Studio Lumen", invoice: "SL-221", amount: 15600, cur: "ILS", vat: 2379, month: "יולי 2026", status: "rejected", waitingDays: 0, due: "—", dept: "שיווק", flag: "פער סכום", desc: "צילומי מוצר" }
    ],
    suppliers: [
      { id: "SUP-000124", name: "אורבן מדיה בע\"מ", legal: "ח.פ 514882301", type: "חברה בע\"מ", cat: "שיווק", dept: "שיווק", owner: "דנה לוי", status: "active", health: "watch", cur: "ILS", terms: "שוטף+30", paid: 284500, ytd: 196400, last: "5 בספטמבר", invoices: 18, avgAppr: "1.6 ימים", since: "מרץ 2024", email: "billing@urbanmedia.co.il", phone: "03-6441280", addr: "הארבעה 21, תל אביב", contact: "רותם שגב", bank: { bank: "לאומי (10)", branch: "800", acct: "••••4471", holder: "אורבן מדיה בע\"מ", state: "verified", since: "מרץ 2024" }, wh: "0% · אישור בתוקף עד 31.12.2026", healthNote: "חשבונית כפולה בבדיקה" },
      { id: "SUP-000118", name: "טכנופלו מערכות בע\"מ", legal: "ח.פ 513220987", type: "חברה בע\"מ", cat: "תשתיות", dept: "תשתיות", owner: "אורי כהן", status: "active", health: "ok", cur: "ILS", terms: "שוטף+30", paid: 512800, ytd: 341200, last: "5 בספטמבר", invoices: 26, avgAppr: "1.1 ימים", since: "ינואר 2023", email: "ap@technoflow.co.il", phone: "09-7742100", addr: "הנגר 4, הוד השרון", contact: "אילן ברק", bank: { bank: "פועלים (12)", branch: "541", acct: "••••9022", holder: "טכנופלו מערכות בע\"מ", state: "verified", since: "ינואר 2023" }, wh: "0% · אישור בתוקף עד 31.12.2026", healthNote: "" },
      { id: "SUP-000131", name: "Northwind Analytics Ltd", legal: "Reg. 11892043 · UK", type: "ספק חו\"ל", cat: "טכנולוגיה", dept: "מוצר", owner: "דנה לוי", status: "active", health: "watch", cur: "USD", terms: "שוטף+45", paid: 68400, ytd: 51200, last: "28 באוגוסט", invoices: 11, avgAppr: "0.8 ימים", since: "יוני 2025", email: "finance@northwind.io", phone: "+44 20 7946 0102", addr: "12 Paternoster Row, London", contact: "Elena Voss", bank: { bank: "Barclays", branch: "SWIFT BARCGB22", acct: "IBAN ••••8841", holder: "Northwind Analytics Ltd", state: "verified", since: "יוני 2025" }, wh: "15% · W-8BEN-E בתוקף עד 30.09.2026", healthNote: "W-8 פג בעוד 21 יום" },
      { id: "SUP-000142", name: "יעל ברקוביץ׳ — ייעוץ", legal: "ע.מ 038812447", type: "עוסק מורשה", cat: "ייעוץ", dept: "HR", owner: "אורי כהן", status: "active", health: "ok", cur: "ILS", terms: "שוטף+30", paid: 126000, ytd: 90000, last: "5 בספטמבר", invoices: 14, avgAppr: "1.2 ימים", since: "אוקטובר 2024", email: "yael@byc.co.il", phone: "052-8841220", addr: "רמת גן", contact: "יעל ברקוביץ׳", bank: { bank: "דיסקונט (11)", branch: "066", acct: "••••1180", holder: "יעל ברקוביץ׳", state: "verified", since: "אוקטובר 2024" }, wh: "30% · אישור פטור לא הוגש", healthNote: "" },
      { id: "SUP-000109", name: "משרד עו\"ד שגב ושותפים", legal: "ח.פ 512004411", type: "חברה בע\"מ", cat: "משפטי", dept: "משפטי", owner: "דנה לוי", status: "active", health: "ok", cur: "ILS", terms: "שוטף+30", paid: 398000, ytd: 214000, last: "1 באוגוסט", invoices: 22, avgAppr: "2.4 ימים", since: "פברואר 2022", email: "accounts@segev-law.co.il", phone: "03-6090900", addr: "ויצמן 2, תל אביב", contact: "נועה שגב", bank: { bank: "לאומי (10)", branch: "912", acct: "••••3390", holder: "שגב ושותפים", state: "verified", since: "פברואר 2022" }, wh: "0% · אישור בתוקף", healthNote: "" },
      { id: "SUP-000155", name: "פרינט האוס דפוס", legal: "ח.פ 515990012", type: "חברה בע\"מ", cat: "תפעול", dept: "שיווק", owner: "דנה לוי", status: "hold", health: "blocked", cur: "ILS", terms: "שוטף+30", paid: 74200, ytd: 41800, last: "12 ביולי", invoices: 9, avgAppr: "1.9 ימים", since: "אפריל 2025", email: "office@printhouse.co.il", phone: "08-9422110", addr: "המלאכה 9, לוד", contact: "מוטי אלון", bank: { bank: "מזרחי (20)", branch: "477", acct: "••••2210", holder: "פרינט האוס דפוס בע\"מ", state: "pending", since: "אתמול 17:20" }, wh: "0% · אישור פג ב־01.09.2026", healthNote: "שינוי בנק ממתין לאימות · אישור ניהול ספרים פג" },
      { id: "SUP-000161", name: "גרין קייטרינג", legal: "ח.פ 514003388", type: "חברה בע\"מ", cat: "מזון", dept: "תפעול", owner: "אורי כהן", status: "active", health: "watch", cur: "ILS", terms: "שוטף+30", paid: 88600, ytd: 62400, last: "5 בספטמבר", invoices: 16, avgAppr: "0.9 ימים", since: "נובמבר 2024", email: "info@greencatering.co.il", phone: "03-5510022", addr: "יגאל אלון 94, תל אביב", contact: "שירה מור", bank: { bank: "פועלים (12)", branch: "633", acct: "••••7745", holder: "גרין קייטרינג בע\"מ", state: "verified", since: "נובמבר 2024" }, wh: "0% · אישור בתוקף", healthNote: "אישור ניכוי מס פג בעוד 8 ימים" },
      { id: "SUP-000098", name: "נכסי רמת החייל", legal: "ח.פ 510882200", type: "חברה בע\"מ", cat: "נדל\"ן", dept: "תפעול", owner: "אורי כהן", status: "active", health: "ok", cur: "ILS", terms: "שוטף+0", paid: 1152000, ytd: 864000, last: "30 באוגוסט", invoices: 24, avgAppr: "0.6 ימים", since: "ינואר 2022", email: "billing@rch-assets.co.il", phone: "03-7100400", addr: "רמת החייל, תל אביב", contact: "עומר לוין", bank: { bank: "לאומי (10)", branch: "710", acct: "••••5512", holder: "נכסי רמת החייל בע\"מ", state: "verified", since: "ינואר 2022" }, wh: "0% · אישור בתוקף", healthNote: "" },
      { id: "SUP-000166", name: "Studio Lumen", legal: "ע.מ 201884773", type: "עוסק מורשה", cat: "פרסום", dept: "שיווק", owner: "דנה לוי", status: "review", health: "watch", cur: "ILS", terms: "שוטף+30", paid: 0, ytd: 0, last: "—", invoices: 0, avgAppr: "—", since: "בקליטה", email: "hello@studiolumen.com", phone: "054-7712004", addr: "פלורנטין 12, תל אביב", contact: "תום לוין", bank: { bank: "דיסקונט (11)", branch: "128", acct: "••••6690", holder: "תום לוין", state: "pending", since: "לפני 2 ימים" }, wh: "—", healthNote: "שם בעל החשבון שונה משם הספק" },
      { id: "SUP-000170", name: "אלפא לוגיסטיקה", legal: "—", type: "חברה בע\"מ", cat: "תפעול", dept: "תפעול", owner: "אורי כהן", status: "missing", health: "watch", cur: "ILS", terms: "—", paid: 0, ytd: 0, last: "—", invoices: 0, avgAppr: "—", since: "בקליטה", email: "ops@alpha-log.co.il", phone: "—", addr: "—", contact: "—", bank: { bank: "—", branch: "—", acct: "—", holder: "—", state: "missing", since: "—" }, wh: "—", healthNote: "חסרים: אישור ניהול ספרים, פרטי בנק" },
      { id: "SUP-000172", name: "CloudCore Hosting Inc", legal: "EIN 88-2104119 · US", type: "ספק חו\"ל", cat: "תוכנה", dept: "תשתיות", owner: "אורי כהן", status: "signature", health: "watch", cur: "USD", terms: "שוטף+45", paid: 12600, ytd: 12600, last: "5 בספטמבר", invoices: 3, avgAppr: "0.7 ימים", since: "יולי 2026", email: "ar@cloudcore.com", phone: "+1 415 555 0132", addr: "San Francisco, CA", contact: "Mark Ruiz", bank: { bank: "Chase", branch: "SWIFT CHASUS33", acct: "IBAN ••••2093", holder: "CloudCore Hosting Inc", state: "verified", since: "יולי 2026" }, wh: "0% · W-9 בתוקף", healthNote: "ממתין לחתימת החברה על ההסכם" },
      { id: "SUP-000191", name: "אורות דיזיין", legal: "ח.פ 516112004", type: "חברה בע\"מ", cat: "פרסום", dept: "שיווק", owner: "דנה לוי", status: "active", health: "ok", cur: "ILS", terms: "שוטף+30", paid: 31200, ytd: 12400, last: "12 ביוני", invoices: 4, avgAppr: "1.4 ימים", since: "ינואר 2026", email: "hello@orot-design.co.il", phone: "03-7712088", addr: "שוהם 3, תל אביב", contact: "ליאור אורות", bank: { bank: "לאומי (10)", branch: "645", acct: "••••3311", holder: "אורות דיזיין בע\"מ", state: "verified", since: "ינואר 2026" }, wh: "0% · אישור בתוקף", healthNote: "פעיל · אין עבודה פתוחה מול לקוח" },
      { id: "SUP-000177", name: "מיקרו־קופי סטודיו", legal: "—", type: "—", cat: "שיווק", dept: "שיווק", owner: "דנה לוי", status: "invited", health: "watch", cur: "ILS", terms: "—", paid: 0, ytd: 0, last: "—", invoices: 0, avgAppr: "—", since: "הוזמן ב־12 בספטמבר", email: "studio@microcopy.co.il", phone: "—", addr: "—", contact: "—", bank: { bank: "—", branch: "—", acct: "—", holder: "—", state: "missing", since: "—" }, wh: "—", healthNote: "ההזמנה נשלחה לפני 4 ימים · תזכורת אוטומטית מחר" }
    ]
  };

  pill(tone) { const t = TONE[tone] || TONE.neutral; return PILL_BASE + "background:" + t[0] + ";color:" + t[1]; }
  dotPill(tone, label) { return this.pill(tone); }
  money(r) {
    if (r.cur !== "USD") return NIS(r.amount);
    return this.props.dualCurrency ? USD(r.amount) + " · " + NIS(Math.round(r.amount * 3.67)) : USD(r.amount);
  }
  flagOn(flag) { return !!flag && (this.props.showFlags ?? true); }
  go(screen) { return () => this.setState({ screen, query: "", userMenu: false }); }
  initials(name) {
    const clean = name.replace(/["׳']/g, "").trim();
    const parts = clean.split(" ").filter(w => w.length > 1);
    return (parts[0] ? parts[0][0] : "") + (parts[1] ? parts[1][0] : "");
  }
  avatarTone(i) {
    const sets = [["var(--brand-100)", "var(--brand-800)"], ["var(--ok-bg)", "var(--ok-ink)"], ["var(--warn-bg)", "var(--warn-ink)"], ["var(--fill-2)", "var(--ink-2)"]];
    return sets[i % sets.length];
  }

  componentDidMount() { this.applyTheme(); }

  contracts() {
    return [
      { id: "CON-2026-044", sup: "Studio Lumen", title: "הסכם ספק — צילומי מוצר", status: "pending_supplier", signed: 0, total: 2, from: "16.09.2026", to: "31.12.2027", value: "לפי הזמנה", template: "הסכם מסגרת לשירותים", sent: "לפני יום" },
      { id: "CON-2026-041", sup: "CloudCore Hosting Inc", title: "הסכם ספק — אחסון ותעבורה", status: "pending_company", signed: 1, total: 2, from: "12.09.2026", to: "31.12.2027", value: "$4,200 לחודש", template: "הסכם שירותים חו״ל", sent: "לפני 4 ימים" },
      { id: "CON-2026-038", sup: "אורבן מדיה בע\"מ", title: "הסכם מסגרת שיווק", status: "active", signed: 2, total: 2, from: "01.03.2026", to: "31.12.2026", value: "₪28,000 לחודש", template: "הסכם מסגרת לשירותים", sent: "מרץ 2026" },
      { id: "CON-2026-031", sup: "טכנופלו מערכות בע\"מ", title: "הסכם תחזוקה רבעוני", status: "active", signed: 2, total: 2, from: "01.01.2026", to: "31.12.2026", value: "₪61,200 לרבעון", template: "הסכם מסגרת לשירותים", sent: "ינואר 2026" },
      { id: "CON-2026-024", sup: "משרד עו\"ד שגב ושותפים", title: "הסכם ליווי משפטי", status: "renew", signed: 3, total: 3, from: "15.10.2025", to: "15.10.2026", value: "₪42,000 לרבעון", template: "הסכם שירותים מקצועיים", sent: "אוקטובר 2025" },
      { id: "CON-2025-088", sup: "גרין קייטרינג", title: "הסכם מסגרת אספקה", status: "expired", signed: 2, total: 2, from: "01.09.2025", to: "31.08.2026", value: "₪9,000 לחודש", template: "הסכם מסגרת לשירותים", sent: "ספטמבר 2025" }
    ].map(c => {
      const m = {
        active: ["בתוקף", "ok"], pending_supplier: ["ממתין לחתימת הספק", "warn"],
        pending_company: ["ממתין לחתימת החברה", "warn"], renew: ["לחידוש בתוך 30 יום", "info"],
        expired: ["פג תוקף", "bad"]
      }[c.status];
      return {
        ...c, statusLabel: m[0], statusStyle: this.pill(m[1]),
        progress: c.signed + "/" + c.total,
        dots: [1, 2, 3].slice(0, c.total).map(i => ({ style: "width:7px;height:7px;border-radius:50%;background:" + (i <= c.signed ? "var(--ok)" : "var(--fill-2)") })),
        open: () => this.setState({ conId: c.id })
      };
    });
  }

  allocUsed(a) { return a.used; }

  links() {
    return this.state.supBudgets.filter(b => b.cl && b.month === "ספטמבר 2026").map(b => ({ cl: b.cl, sup: b.sup, cost: b.budget, note: b.project, used: b.used }));
  }

  onbSteps() {
    return [
      { t: "פרטי העסק", f: [["legalName", "שם העסק הרשום", 1], ["regNo", "ח.פ / ע.מ", 1, 1], ["type", "סוג עסק", 0, 0, ["חברה בע\"מ", "עוסק מורשה", "עוסק פטור", "ספק חו\"ל"]], ["addr", "כתובת העסק", 1]] },
      { t: "איש קשר", f: [["contact", "שם מלא", 1], ["email", "אימייל", 1, 1], ["phone", "טלפון", 1, 1]] },
      { t: "פרטי מס", f: [["taxFile", "מספר תיק ניכויים", 1, 1], ["wh", "שיעור ניכוי במקור", 0, 0, ["0%", "5%", "20%", "30%"]]] },
      { t: "פרטי בנק", f: [["bank", "בנק", 0, 0, ["לאומי (10)", "הפועלים (12)", "דיסקונט (11)", "מזרחי טפחות (20)", "הבינלאומי (31)"]], ["branch", "סניף", 1, 1], ["acct", "מספר חשבון", 1, 1], ["holder", "שם בעל החשבון", 1]] },
      { t: "מסמכים" }, { t: "הסכם" }, { t: "סקירה ושליחה" }
    ];
  }

  decideSupplier(id, kind) {
    return () => {
      const sp = this.state.suppliers.find(x => x.id === id);
      const map = {
        approve: { status: "active", note: "אושר היום · גישה לפורטל פעילה", t: "הספק אושר", b: "מייל אישור נשלח ל" + sp.email + " · הספק יכול להתחבר לפורטל" },
        changes: { status: "missing", note: "הוחזר לספק להשלמת פרטים", t: "הוחזר לספק להשלמה", b: "הספק קיבל מייל עם קישור לשאלון והערות לתיקון" },
        reject: { status: "archived", note: "הבקשה נדחתה · אין גישה למערכת", t: "הבקשה נדחתה", b: sp.name + " הועבר לארכיון ולא יקבל גישה" }
      }[kind];
      this.setState({ suppliers: this.state.suppliers.map(x => x.id !== id ? x : { ...x, status: map.status, healthNote: map.note, since: kind === "approve" ? "היום" : x.since }) });
      this.showToast(map.t, map.b);
    };
  }

  consumeBudget(ids) {
    const cons = this.state.consumed.slice();
    const budgets = this.state.supBudgets.slice();
    ids.forEach(id => {
      if (cons.indexOf(id) >= 0) return;
      const r = this.state.requests.find(x => x.id === id);
      if (!r || !this.budgetOn(r.sup)) return;
      let i = budgets.findIndex(b => b.sup === r.sup && b.month === r.month && b.status === "open" && b.budget - b.used >= r.amount);
      if (i < 0) i = budgets.findIndex(b => b.sup === r.sup && b.month === r.month && b.status === "open");
      if (i < 0) return;
      budgets[i] = { ...budgets[i], used: budgets[i].used + r.amount };
      cons.push(id);
    });
    return { supBudgets: budgets, consumed: cons };
  }

  clientStatusMeta(s) {
    return { active: ["פעיל", "ok"], hold: ["בהשהיה", "warn"], inactive: ["לא פעיל", "neutral"] }[s] || [s, "neutral"];
  }

  setClientStatus(id, status) {
    return () => {
      const c = this.state.clients.find(x => x.id === id);
      if (!c || c.status === status) return;
      const label = this.clientStatusMeta(status)[0];
      const entry = { status, label, at: new Date().toLocaleString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), by: "דנה לוי" };
      const log = this.state.clientStatusLog[id] || [];
      this.setState({
        clients: this.state.clients.map(x => x.id !== id ? x : { ...x, status }),
        clientStatusLog: { ...this.state.clientStatusLog, [id]: [entry].concat(log) }
      });
      this.showToast("סטטוס הלקוח עודכן", c.name + " → " + label + " · " + entry.at);
    };
  }

  budgetOn(supId) {
    const per = this.state.budgetCtl.per[supId];
    if (per === "on") return true;
    if (per === "off") return false;
    return this.state.budgetCtl.system;
  }

  mediaBudget(c) {
    const raw = String(c.vals.media || "").replace(/[^0-9]/g, "");
    return raw ? parseInt(raw, 10) : 0;
  }

  openBudgetMonth(month) {
    return () => {
      if (this.state.budgets[month]) { this.setState({ budgetMonth: month, budgetSel: [] }); return; }
      const rows = {};
      this.state.clients.filter(c => c.status === "active" && this.mediaBudget(c) > 0)
        .forEach(c => { rows[c.id] = { approved: this.mediaBudget(c), spent: 0 }; });
      this.setState({ budgets: { ...this.state.budgets, [month]: rows }, budgetMonth: month, budgetSel: [] });
      this.showToast(month + " נפתח", Object.keys(rows).length + " לקוחות פעילים נטענו אוטומטית עם התקציב המוגדר בתיק");
    };
  }

  isLiveMonth(m) { return m === "ספטמבר 2026"; }

  monthIds(m) {
    const ids = Object.keys(this.state.budgets[m] || {});
    if (this.state.budgetClosed[m]) return ids;
    return ids.filter(id => (this.state.clients.find(x => x.id === id) || {}).status === "active");
  }

  adSpend(clId) {
    const c = this.state.adConns;
    const list = this.state.campaigns.filter(x => x.client === clId && c[x.plat].on);
    const plats = [];
    if (list.some(x => x.plat === "meta")) plats.push("Meta");
    if (list.some(x => x.plat === "google")) plats.push("Google");
    return { n: list.length, spend: list.reduce((a, b) => a + b.spend, 0), plats: plats.join(" + "), list };
  }

  assignCampaign(id, client) {
    this.setState({ campaigns: this.state.campaigns.map(x => x.id !== id ? x : { ...x, client, how: client ? "manual" : "" }) });
    const c = this.state.clients.find(x => x.id === client);
    this.showToast(client ? "הקמפיין שויך" : "השיוך הוסר", client ? "ההוצאה נספרת עכשיו ל" + c.name + " בתקציבי מדיה" : "ההוצאה לא נספרת לאף לקוח");
  }

  addAdRule() {
    const s = this.state, p = s.adNewRule.prefix.trim();
    if (!p) { this.showToast("יש להזין תחילית", "למשל OREN_ — כל קמפיין שמתחיל כך ישויך אוטומטית"); return; }
    let n = 0;
    const campaigns = s.campaigns.map(x => { if (!x.client && x.name.toLowerCase().indexOf(p.toLowerCase()) === 0) { n++; return { ...x, client: s.adNewRule.client, how: "rule" }; } return x; });
    this.setState({ adRules: s.adRules.concat([{ prefix: p, client: s.adNewRule.client }]), campaigns, adNewRule: { prefix: "", client: s.adNewRule.client } });
    this.showToast("כלל שיוך נוסף", p + "… → " + (s.clients.find(x => x.id === s.adNewRule.client) || {}).name + " · " + n + " קמפיינים שויכו עכשיו");
  }

  effRow(m, id) {
    const row = (this.state.budgets[m] || {})[id] || { approved: 0, spent: 0 };
    const ad = this.adSpend(id);
    if (ad.n && this.isLiveMonth(m)) return { ...row, spent: ad.spend, auto: true, src: ad.plats + " · " + ad.n + " קמפיינים · אוטומטי" };
    return { ...row, auto: false, src: row.spentBy ? "ידני · " + row.spentBy : (row.spent ? (this.state.budgetClosed[m] ? "נקלט בסגירה" : "הוזן ידנית · ממתין לסגירה") : "ממתין להזנה") };
  }

  setSpent(cl, val) {
    const m = this.state.budgetMonth;
    if (this.adSpend(cl).n && this.isLiveMonth(m)) return;
    const row = this.state.budgets[m][cl];
    const n = parseInt(String(val).replace(/[^0-9]/g, ""), 10) || 0;
    this.setState({ budgets: { ...this.state.budgets, [m]: { ...this.state.budgets[m], [cl]: { ...row, spent: n, spentBy: "דנה לוי" } } } });
  }

  updateMedia(clId) {
    const s = this.state, m = "ספטמבר 2026";
    const c = s.clients.find(x => x.id === clId);
    const n = parseInt(String(s.mediaEdit.amount).replace(/[^0-9]/g, ""), 10) || 0;
    if (!c || !n) { this.showToast("יש להזין סכום", "התקציב הממומן החדש לחודש"); return; }
    const month = s.budgets[m] || {};
    const from = month[clId] ? month[clId].approved : this.mediaBudget(c);
    const entry = { from, to: n, by: "דנה לוי", role: "מנהלת מוצר", at: new Date().toLocaleString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), note: s.mediaEdit.note || "—", scope: s.mediaEdit.scope };
    const log = (s.budgetLog[m] || {})[clId] || [];
    this.setState({
      budgets: s.budgets[m] ? { ...s.budgets, [m]: { ...month, [clId]: { ...(month[clId] || { spent: 0 }), approved: n } } } : s.budgets,
      clients: s.mediaEdit.scope === "onward" ? s.clients.map(x => x.id !== clId ? x : { ...x, vals: { ...x.vals, media: "₪" + n.toLocaleString("en-US") } }) : s.clients,
      budgetLog: { ...s.budgetLog, [m]: { ...(s.budgetLog[m] || {}), [clId]: [entry].concat(log) } },
      mediaEdit: { amount: "", scope: "month", note: "" }
    });
    this.showToast("התקציב הממומן עודכן", c.name + " · " + NIS(from) + " → " + NIS(n) + " · מופיע מיד בתקציבי מדיה, בלי הזנה חוזרת של הקמפיינר");
  }

  closeMonth() {
    const m = this.state.budgetMonth;
    const ids = this.monthIds(m);
    const pending = ids.filter(id => !this.effRow(m, id).auto && !this.effRow(m, id).spent);
    if (pending.length) { this.showToast("לא ניתן לסגור", pending.length + " לקוחות עדיין ממתינים להזנת ניצול"); return; }
    this.setState({ budgetClosed: { ...this.state.budgetClosed, [m]: { by: "דנה לוי", at: new Date().toLocaleString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) } } });
    this.showToast(m + " נסגר", "הנתונים ננעלו ונשמרו לדשבורד ולדוחות");
  }

  bulkFill() {
    const m = this.state.budgetMonth;
    const rows = this.state.budgets[m] || {};
    const ids = this.state.budgetSel.length ? this.state.budgetSel : Object.keys(rows);
    const next = { ...rows };
    const v = parseInt(String(this.state.bulkValue).replace(/[^0-9]/g, ""), 10) || 0;
    ids.forEach(id => {
      next[id] = (this.adSpend(id).n && this.isLiveMonth(m)) ? rows[id] : { ...rows[id], spent: this.state.bulkMode === "pct" ? Math.round(rows[id].approved * v / 100) : v, spentBy: "מילוי מרובה" };
    });
    this.setState({ budgets: { ...this.state.budgets, [m]: next }, budgetSel: [] });
    this.showToast("מולא ל־" + ids.length + " לקוחות", this.state.bulkMode === "pct" ? v + "% מהתקציב המאושר" : NIS(v) + " לכל לקוח נבחר");
  }

  importPlatform() {
    const m = this.state.budgetMonth;
    const rows = this.state.budgets[m] || {};
    const factors = [0.94, 0.97, 1.04, 0.63, 0.99, 0.88];
    const next = {};
    Object.keys(rows).forEach((id, i) => { next[id] = (this.adSpend(id).n && this.isLiveMonth(m)) ? rows[id] : { ...rows[id], spent: Math.round(rows[id].approved * factors[i % factors.length]), spentBy: "קובץ פלטפורמות" }; });
    this.setState({ budgets: { ...this.state.budgets, [m]: next }, budgetSel: [] });
    this.showToast("קובץ הפלטפורמות נקלט", Object.keys(rows).length + " לקוחות עודכנו · Meta, Google ו־TikTok לפי מספר לקוח");
  }

  roleDefs() {
    return [
      { id: "admin", label: "Admin", he: "מנהל מערכת" },
      { id: "vendor", label: "Vendor Mgr", he: "מנהל ספקים" },
      { id: "dept", label: "Dept Mgr", he: "מנהל מחלקה" },
      { id: "finmgr", label: "Finance Mgr", he: "מנהל כספים" },
      { id: "finteam", label: "Finance", he: "צוות כספים" },
      { id: "clientmgr", label: "Client Mgr", he: "מנהל לקוח" },
      { id: "viewer", label: "Viewer", he: "צפייה בלבד" }
    ];
  }

  partnerVals(metrics, mv, seeProfit, cl0) {
    const s = this.state;
    const N = n => NIS(Math.round(n));
    const DIR = { in: "הופנה אלינו", out: "הפנינו לשותף", joint: "לקוח משותף" };
    const calc = c => {
      const m = metrics(c); const p = s.partners.find(x => x.id === c.partner);
      const amt = !p || !c.feeType || c.fee == null || c.fee === "" ? 0 : c.feeType === "pct" ? m.revenue * Number(c.fee) / 100 : c.feeType === "fixed" ? Number(c.fee) : 0;
      const cut = c.pdir !== "out" ? amt : 0;
      const comm = c.pdir === "out" ? amt : 0;
      const net = m.margin - cut + comm;
      return { m, p, cut, comm, net, pct: m.revenue ? Math.round(net / m.revenue * 100) : 0, feeTxt: feeTxt(c) };
    };
    const feeTxt = c => !c.feeType ? "עמלה לא הוגדרה" : c.feeType === "none" ? "ללא עמלה" : c.fee == null || c.fee === "" ? "עמלה לא הוגדרה" : c.feeType === "pct" ? c.fee + "% מההכנסה" : NIS(Number(c.fee)) + " לחודש";
    const viaP = s.clients.filter(c => c.partner), direct = s.clients.filter(c => !c.partner);
    const sum = (arr, f) => arr.reduce((a, c) => a + f(calc(c)), 0);
    const pRev = sum(viaP, x => x.m.revenue), allRev = sum(s.clients, x => x.m.revenue);
    const pCut = sum(viaP, x => x.cut), pNet = sum(viaP, x => x.net);
    const dRev = sum(direct, x => x.m.revenue), dNet = sum(direct, x => x.net);
    const pPct = pRev ? Math.round(pNet / pRev * 100) : 0, dPct = dRev ? Math.round(dNet / dRev * 100) : 0;
    const bar = (pct, color) => "height:100%;width:" + Math.max(0, Math.min(100, pct)) + "%;border-radius:4px;background:" + color;
    const tone = pct => !seeProfit ? "neutral" : pct < 15 ? "bad" : pct < 30 ? "warn" : "ok";
    const openClient = id => () => this.setState({ screen: "client", clientId: id, clientTab: "overview", query: "" });
    const chip = on => "padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "var(--on-brand)" : "var(--ink-2)");
    const p0 = s.partners.find(x => x.id === cl0.partner);
    const upd = patch => this.setState({ clients: s.clients.map(c => c.id === cl0.id ? { ...c, ...patch } : c) });
    return {
      goPartners: this.go("partners"),
      atPartnersNav: s.screen === "partners",
      atPartners: s.screen === "partners" && this.lvl("partners") !== "none",
      partnerCount: String(s.partners.length),
      pt: {
        rev: mv(N(pRev)), revShare: mv((allRev ? Math.round(pRev / allRev * 100) : 0) + "% מסך ההכנסה החודשית"),
        cut: mv(N(pCut)), net: mv(N(pNet)), netPct: mv(pPct + "% מההכנסה"),
        nClients: String(viaP.length), nAll: String(s.clients.length),
        dPct: mv(dPct + "%"), pPct: mv(pPct + "%"),
        dBar: bar(seeProfit ? dPct : 0, "var(--brand)"), pBar: bar(seeProfit ? pPct : 0, "var(--warn)"),
        insight: !seeProfit ? "נתוני רווחיות מוסתרים בתפקיד הנוכחי." : pPct >= dPct
          ? "גם אחרי החלוקה, לקוחות משיתופי פעולה רווחיים יותר מלקוחות ישירים: " + pPct + "% מול " + dPct + "%."
          : "אחרי החלוקה נשארים לנו " + pPct + "% מכל שקל בשיתופי פעולה, לעומת " + dPct + "% בלקוחות ישירים."
      },
      ptFilters: [{ id: "all", l: "כל השותפים" }].concat(s.partners.map(p => ({ id: p.id, l: p.name }))).map(f => ({
        label: f.l, style: chip(s.ptFilter === f.id),
        n: String(f.id === "all" ? viaP.length : viaP.filter(c => c.partner === f.id).length),
        pick: () => this.setState({ ptFilter: f.id })
      })),
      ptTableTitle: s.ptFilter === "all" ? "כל הלקוחות בשיתוף פעולה" : "הלקוחות של " + ((s.partners.find(p => p.id === s.ptFilter) || {}).name || ""),
      ptTableCount: String(viaP.filter(c => s.ptFilter === "all" || c.partner === s.ptFilter).length) + " לקוחות",
      partnerCards: s.partners.filter(p => s.ptFilter === "all" || p.id === s.ptFilter).map((p, i) => {
        const cs = viaP.filter(c => c.partner === p.id);
        const rev = sum(cs, x => x.m.revenue), cut = sum(cs, x => x.cut), net = sum(cs, x => x.net);
        const pct = rev ? Math.round(net / rev * 100) : 0;
        return {
          name: p.name, kind: p.kind, contact: p.contact, model: cs.filter(c => !c.feeType || (c.feeType !== "none" && (c.fee == null || c.fee === ""))).length ? cs.filter(c => !c.feeType || (c.feeType !== "none" && (c.fee == null || c.fee === ""))).length + " לקוחות בלי עמלה מוגדרת" : "העמלה נקבעת בנפרד לכל לקוח",
          initials: this.initials(p.name), avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
          rev: mv(N(rev)), cut: mv(N(cut)), net: mv(N(net)), pct: cs.length ? mv(pct + "%") : "—", pctStyle: this.pill(cs.length ? tone(pct) : "neutral"),
          empty: cs.length === 0,
          clients: cs.map(c => ({ name: c.name, dir: (DIR[c.pdir] || "") + " · " + feeTxt(c), open: openClient(c.id) })),
          filterLabel: s.ptFilter === p.id ? "הצג את כל השותפים" : "סנן לשותף הזה",
          filter: () => this.setState({ ptFilter: s.ptFilter === p.id ? "all" : p.id })
        };
      }),
      partnerRows: viaP.filter(c => s.ptFilter === "all" || c.partner === s.ptFilter).map(c => { const x = calc(c); return { name: c.name, partner: x.p ? x.p.name : "—", dir: DIR[c.pdir] || "—", fee: x.feeTxt, feeStyle: "font-size:12.5px;color:" + (x.feeTxt === "עמלה לא הוגדרה" ? "var(--warn-ink, var(--warn))" : "var(--ink-2)"), rev: mv(N(x.m.revenue)), cut: mv(N(x.cut)), net: mv(N(x.net)), pct: mv(x.pct + "%"), pctStyle: this.pill(tone(x.pct)), open: openClient(c.id) }; }),
      newPartner: () => {
        const id = "PT-" + String(s.partners.length + 1).padStart(2, "0");
        this.setState({ partners: s.partners.concat([{ id, name: "שותף חדש " + (s.partners.length + 1), kind: "להשלמה", contact: "—" }]) });
        this.showToast("שותף נוסף", "מתייגים אליו לקוחות מתוך תיק הלקוח");
      },
      clSrcFilters: [{ id: "all", l: "הכל" }, { id: "direct", l: "ישיר" }].concat(s.partners.map(p => ({ id: p.id, l: p.name }))).map(f => ({
        label: f.l, style: chip(s.clSrc === f.id),
        n: String(f.id === "all" ? s.clients.length : f.id === "direct" ? direct.length : viaP.filter(c => c.partner === f.id).length),
        pick: () => this.setState({ clSrc: f.id })
      })),
      clSrcCtl: {
        partner: cl0.partner || "", pdir: cl0.pdir || "in", has: !!p0,
        feeType: cl0.feeType || "", fee: cl0.fee == null ? "" : String(cl0.fee),
        feeIsPct: cl0.feeType === "pct", feeIsFixed: cl0.feeType === "fixed",
        feeTypeOpts: [{ id: "", name: "עמלה: לא הוגדרה" }, { id: "pct", name: "אחוז מההכנסה" }, { id: "fixed", name: "סכום קבוע לחודש" }, { id: "none", name: "ללא עמלה" }],
        setFeeType: e => upd({ feeType: e.target.value || null, fee: null }),
        setFee: e => upd({ fee: e.target.value === "" ? null : e.target.value }),
        partnerOpts: [{ id: "", name: "ישיר · ללא שותף" }].concat(s.partners.map(p => ({ id: p.id, name: p.name }))),
        dirOpts: [{ id: "in", name: DIR.in }, { id: "out", name: DIR.out }, { id: "joint", name: DIR.joint }],
        setPartner: e => { const v = e.target.value; upd({ partner: v || null, pdir: cl0.pdir || "in", feeType: v ? cl0.feeType || null : null, fee: v ? cl0.fee : null }); const p = s.partners.find(x => x.id === v); this.showToast(p ? "תויג לשיתוף פעולה" : "סומן כלקוח ישיר", cl0.name + (p ? " · " + p.name : "")); },
        setDir: e => upd({ pdir: e.target.value })
      }
    };
  }

  screenDefs() {
    return [
      { id: "dashboard", label: "לוח בקרה" }, { id: "suppliers", label: "ספקים" },
      { id: "payments", label: "דרישות תשלום" }, { id: "approvals", label: "האישורים שלי" },
      { id: "finance", label: "ביצוע תשלומים" }, { id: "exceptions", label: "חריגות" },
      { id: "contracts", label: "חוזים" }, { id: "documents", label: "אישורים ותוקף" },
      { id: "receipts", label: "קבלות אחרי תשלום" }, { id: "clients", label: "לקוחות ורווחיות" }, { id: "partners", label: "שיתופי פעולה" }, { id: "ads", label: "חיבורי פרסום" },
      { id: "analytics", label: "אנליטיקה" }, { id: "calendar", label: "יומן פיננסי" }, { id: "forecast", label: "תחזית וסימולציה" }, { id: "reports", label: "דוחות" },
      { id: "portal", label: "תצוגת פורטל ספק" },
      { id: "settings", label: "הגדרות מערכת" }
    ];
  }

  lvl(screen, role) {
    const r = role || this.state.viewAs;
    const m = this.state.perms[r] || {};
    const DEF = { partners: { admin: "full", finmgr: "full", finteam: "read", dept: "read" }, ads: { admin: "full", finmgr: "full", finteam: "read", vendor: "none" }, calendar: { admin: "full", finmgr: "full", finteam: "read", dept: "read" }, forecast: { admin: "full", finmgr: "full", finteam: "read" }, users: { admin: "full" }, portal: { admin: "full", vendor: "full", finmgr: "read" } };
    return m[screen] || (DEF[screen] || {})[r] || "none";
  }

  can(action, role) {
    const r = role || this.state.viewAs;
    return !!(this.state.actPerms[r] || {})[action];
  }

  chatAnswer(qRaw) {
    const q = (qRaw || "").trim();
    const role = (this.roleDefs().find(r => r.id === this.state.viewAs) || {}).he;
    const sens = this.state.sens[this.state.viewAs] || {};
    const deny = (what) => ({ text: "אין לך הרשאה לצפות ב" + what + " בתפקיד ״" + role + "״. אני עונה רק על מידע שמותר לך לראות במסכים עצמם.", bullets: ["לבקשת הרשאה: פנייה למנהל המערכת", "כל שאלה נרשמת ב־Audit Log"], link: null });
    if (!this.can("useAi")) return { text: "הצ׳אט אינו זמין לתפקיד ״" + role + "״.", bullets: [], link: null };
    const has = (...ws) => ws.some(w => q.indexOf(w) >= 0);
    if (has("רווח", "הפסד", "רווחיות", "הכנסה מלקוח")) {
      if (this.lvl("clients") === "none" || !sens.profit) return deny("רווחיות לקוחות");
      return { text: "לקוח אחד בהפסד חודשי: קמפוס לרנינג (עלות ספקים גבוהה מההכנסה). טעם הבית מרקטס בשיעור רווח נמוך וחיוב אחרון נדחה בקארדקום.", bullets: ["קמפוס לרנינג · הפסד · 2 ספקים מקושרים", "טעם הבית מרקטס · חיוב נדחה ₪13,300", "פארמה־טק · הלקוח הרווחי ביותר"], link: { label: "פתיחת רווחיות לקוחות", screen: "clients" } };
    }
    if (has("תחזית", "צפוי", "חודש הבא", "סימולציה", "תזרים")) {
      if (this.lvl("forecast") === "none") return deny("תחזיות ותזרים");
      const fc = this.forecastData();
      return { text: "תחזית תשלומי ספקים ל" + fc.rows[0].label + ": " + NIS(fc.rows[0].out) + " (טווח " + NIS(fc.rows[0].lo) + "–" + NIS(fc.rows[0].hi) + "). " + fc.insights[0].text, bullets: fc.insights.slice(1, 4).map(x => x.text), link: { label: "פתיחת תחזית וסימולציה", screen: "forecast" } };
    }
    const a = this.chatAnswerRaw(q);
    if (a.link) {
      const scr = ({ supplier: "suppliers", client: "clients" })[a.link.screen] || a.link.screen;
      if (this.lvl(scr) === "none") return deny(({ approvals: "תור האישורים", analytics: "נתוני הוצאות", suppliers: "נתוני ספקים", contracts: "חוזים", documents: "מסמכי ספקים", exceptions: "חריגות", finance: "ביצוע תשלומים", payments: "דרישות תשלום" })[scr] || "המידע הזה");
    }
    if (!sens.bank) a.bullets = (a.bullets || []).filter(b => b.indexOf("חשבון:") < 0);
    return a;
  }

  forecastData() {
    const months = ["אוקטובר 2026", "נובמבר 2026", "דצמבר 2026", "ינואר 2027", "פברואר 2027", "מרץ 2027"];
    const season = [1.04, 1.01, 1.12, 0.93, 0.96, 1.06];
    const base = 862500;
    const rows = months.map((m, i) => {
      const out = Math.round(base * season[i] * Math.pow(1.012, i + 1) / 100) * 100;
      const spread = 0.04 + i * 0.018;
      return { label: m, out, lo: Math.round(out * (1 - spread) / 100) * 100, hi: Math.round(out * (1 + spread) / 100) * 100 };
    });
    const pendingAmt = this.state.requests.filter(r => r.status !== "paid" && r.cur === "ILS").reduce((a, b) => a + b.amount, 0);
    const insights = [
      { tone: "warn", text: "דצמבר צפוי להיות החודש הכבד ברבעון: " + NIS(rows[2].out) + ", 12% מעל הממוצע — חוזים רבעוניים ושכירות מתחדשת." },
      { tone: "info", text: "דרישות פתוחות בסך " + NIS(pendingAmt) + " צפויות לצאת עד 15 באוקטובר לפי זמני האישור הממוצעים (1.8 ימים מנהל, 0.9 כספים)." },
      { tone: "bad", text: "2 ספקים עם מסמך שיפוג לפני מועד התשלום הבא — סיכון לעיכוב של כ־₪41,000 אם לא יוחלפו." },
      { tone: "info", text: "חשיפה לדולר: כ־$12,800 בחודש. שינוי של 0.10 בשער משנה את התזרים בכ־₪1,280." },
      { tone: "ok", text: "זמן האישור ירד ב־14% בשלושת החודשים האחרונים; התחזית מניחה שהמגמה נשמרת." }
    ];
    return { rows, insights };
  }

  simData() {
    const p = this.state.sim;
    const act = this.state.clients.filter(c => c.status === "active");
    const baseIn = act.reduce((a, c) => { const x = this.state.cardcom.find(y => y.cl === c.id); return a + (x ? x.amount : 0); }, 0);
    const baseCost = act.reduce((a, c) => a + this.links().filter(l => l.cl === c.id).reduce((s2, l) => s2 + l.cost, 0), 0);
    const names = ["אוקטובר", "נובמבר", "דצמבר", "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר"];
    const rows = [];
    let cum = 0;
    for (let i = 1; i <= p.months; i++) {
      const keep = Math.pow(1 - p.churn / 100, i);
      const added = p.newClients * i;
      const media = 1 + (p.mediaChange / 100) * 0.35;
      const inflow = Math.round((baseIn * keep + added * p.retainer) * media);
      const cost = Math.round((baseCost * keep + added * p.retainer * 0.42) * Math.pow(1 + p.supGrowth / 100, i) * (1 + (p.usd - 3.67) * 0.08));
      const shift = i === 1 ? -cost * (p.delay / 30) * 0.5 : (i === 2 ? cost * (p.delay / 30) * 0.5 : 0);
      const cash = Math.round(inflow - cost - shift);
      cum += cash;
      rows.push({ label: names[(i - 1) % 12], inflow, cost, margin: inflow - cost, cash, cum, pct: inflow ? Math.round(((inflow - cost) / inflow) * 100) : 0 });
    }
    return { rows, baseIn, baseCost };
  }

  submitPortal() {
    const s = this.state, p = s.portalReq;
    const sup = s.suppliers.find(x => x.id === s.portalSup);
    const open = s.supBudgets.filter(b => b.sup === sup.id && b.status === "open");
    const amt = parseInt(String(p.amount).replace(/[^0-9]/g, ""), 10) || 0;
    const needBudget = this.budgetOn(sup.id);
    const b = open[p.budget];
    if (!p.invoice.trim()) return this.setState({ portalErr: "נדרש מספר חשבונית" });
    if (!amt) return this.setState({ portalErr: "נדרש סכום לפני מע״מ" });
    if (!p.file) return this.setState({ portalErr: "נדרש לצרף את קובץ החשבונית" });
    if (s.requests.some(r => r.sup === sup.id && r.invoice === p.invoice.trim())) return this.setState({ portalErr: "חשבונית " + p.invoice + " כבר הוגשה בעבר — לא ניתן להגיש פעמיים" });
    if (needBudget && !b) return this.setState({ portalErr: "אין תקציב פתוח עבורך החודש. יש לפנות ל" + sup.owner + " לפתיחת תקציב." });
    if (needBudget && amt > b.budget - b.used) return this.setState({ portalErr: "הסכום חורג מיתרת התקציב (" + NIS(b.budget - b.used) + ") בפרויקט " + b.project });
    const tpl = s.requests.find(r => r.sup === sup.id) || s.requests[0];
    const n = 1290 + s.requests.length;
    const req = { ...tpl, id: "PAY-2026-00" + n, sup: sup.id, supplier: sup.name, invoice: p.invoice.trim(), amount: amt, cur: sup.cur, vat: sup.cur === "ILS" ? Math.round(amt * 0.18) : 0, month: b ? b.month : "ספטמבר 2026", status: "manager", waitingDays: 0, due: "15 באוקטובר", dept: sup.dept, flag: null, project: b ? b.project : undefined };
    this.setState({ requests: [req].concat(s.requests), portalDone: req.id, portalErr: "", portalReq: { budget: 0, invoice: "", amount: "", desc: "", file: false } });
    this.showToast("דרישה חדשה מהפורטל", req.id + " · " + sup.name + " · נכנסה לתור האישור של " + sup.owner);
  }

  connectMeta(clId) {
    const accts = { act_331200917: { name: "Magen Digital · Leads", spend: 38900 }, act_441009921: { name: "Taam Habait · Stores", spend: 51200 }, act_550019002: { name: "Campus Learning · Always-on", spend: 22400 } };
    const a = accts[this.state.metaPick] || accts.act_331200917;
    const m = this.state.budgetMonth, bud = this.state.budgets[m];
    this.setState({
      meta: { ...this.state.meta, [clId]: { acct: this.state.metaPick, name: a.name, spend: a.spend, synced: "עכשיו", cur: "ILS" } },
      metaModal: false,
      budgets: bud && bud[clId] ? { ...this.state.budgets, [m]: { ...bud, [clId]: { ...bud[clId], spent: a.spend } } } : this.state.budgets
    });
    this.showToast("חשבון המודעות חובר", a.name + " · ההוצאה נכנסת אוטומטית לניצול התקציב הממומן");
  }

  screenHelp(sc) {
    return ({
      dashboard: ["לוח בקרה", "תמונת מצב יומית: כמה שולם, מה ממתין, מה חריג ומה דורש ממך פעולה עכשיו.", ["המספרים מתעדכנים מכל flow במערכת", "לחיצה על כרטיס מובילה לרשימה המסוננת"]],
      suppliers: ["ספקים", "כל הספקים של הארגון, הסטטוס שלהם בתהליך הקליטה והבריאות שלהם לתשלום.", ["״הזמנת ספק״ שולחת קישור קליטה ממותג", "נקודה צבעונית = מצב המסמכים והבנק"]],
      supplier: ["כרטיס ספק", "Single Source of Truth על ספק: פרטים, חוזים, מסמכים, תקציבים, דרישות ותשלומים.", ["פרטי בנק מוצגים רק למורשים", "תקציב לפי פרויקט מגביל מה הספק יכול להגיש"]],
      payments: ["דרישות תשלום", "כל הדרישות שהוגשו, בכל שלב. זה המקור לכל התורים — אישורים וביצוע.", ["דגל = בדיקה אוטומטית שנכשלה", "אפשר לסנן ולשמור תצוגה"]],
      request: ["דרישת תשלום", "מסך ההחלטה: חשבונית, בדיקות אוטומטיות, תקציב, היסטוריה ושרשרת האישורים.", ["בדיקה חוסמת מונעת אישור", "הודעה לספק נפרדת מהערה פנימית"]],
      approvals: ["האישורים שלי", "רק מה שמחכה לחתימה שלך. אין צורך לחפש.", ["אישור מרובה חל רק על מה שבסמכותך"]],
      finance: ["ביצוע תשלומים", "התור של הכספים: מוכן לתשלום, היום, באיחור. משם יוצרים מרוכז ומס״ב.", ["מי שאישר אינו מי שמסמן שולם"]],
      batch: ["מרוכז תשלומים", "קבוצת תשלומים שיוצאת יחד לבנק, עם סכום כולל וקובץ מס״ב.", ["סימון המרוכז כשולם מעדכן כל ספק במייל"]],
      exceptions: ["חריגות", "כל מה שחריג: כפילויות, שינוי בנק, מסמך שפג, סכום חריג. לכל חריגה יש אחראי.", ["חומרה גבוהה חוסמת תשלום עד לטיפול"]],
      contracts: ["חוזים", "הסכמי ספקים, סדר חתימה ותוקף. חוזה שפג חוסם דרישות חדשות.", ["תבנית חוזה נבנית פעם אחת ומשמשת לכל הספקים"]],
      documents: ["אישורים ותוקף", "אישורים שספק חייב להחזיק כדי לקבל תשלום, והתראה לפני שהם פגים.", ["תזכורת נשלחת רק לספקים עם עבודה פתוחה"]],
      receipts: ["קבלות אחרי תשלום", "חשבונית מס/קבלה שהספק מעלה אחרי שקיבל כסף. הנהלת החשבונות רואה מה חסר.", ["תזכורת אוטומטית 7 ימים אחרי תשלום"]],
      clients: ["לקוחות", "תיקי לקוח: הכנסה מקארדקום מול עלות הספקים המקושרים — רווח או הפסד בכל חודש.", ["רווחיות מוצגת רק לתפקידים מורשים"]],
      partners: ["שיתופי פעולה", "לקוחות שמשותפים עם חברות שותפות: מי הביא את מי, כמה הם מכניסים ומה נשאר אחרי החלוקה.", ["מתייגים לקוח לשותף מתוך תיק הלקוח", "ברשימת הלקוחות אפשר לסנן לפי מקור"]],
      client: ["תיק לקוח", "כל הלקוח במקום אחד: שדות, תשלומים, ספקים, Meta Ads, שיחה ותזכורות.", ["שדה שנוסף זמין לכל הלקוחות"]],
      ads: ["חיבורי פרסום", "Meta ו־Google Ads מחוברים ברמת החשבון. ההוצאה נמשכת לפי קמפיין, משויכת ללקוח ומעדכנת את תקציבי המדיה בלי הזנה ידנית.", ["כלל לפי תחילית בשם הקמפיין משייך קמפיינים חדשים אוטומטית", "קמפיין לא משויך לא נספר לאף לקוח — מופיע כאן באזהרה"]],
      budget: ["תקציבי מדיה", "אזור מאובטח: תקציב ממומן מול ניצול בפועל לכל לקוח פעיל, לפי חודש.", ["לקוח עם Meta מחובר מתעדכן אוטומטית", "הגישה נקבעת ברשימה סגורה בלבד"]],
      analytics: ["אנליטיקה", "איפה הולך הכסף: פילוח לפי ספק, קטגוריה, מחלקה ומטבע, ומגמות לאורך זמן.", []],
      forecast: ["תחזית וסימולציה", "מה צפוי לצאת ולהיכנס בחודשים הקרובים, ומה יקרה אם משהו ישתנה.", ["התחזית מבוססת על היסטוריה, חוזים ודרישות פתוחות", "הסימולטור אינו משנה נתונים אמיתיים"]],
      calendar: ["יומן פיננסי", "מועדי תשלום צפויים, מאושרים ומבוצעים על לוח שנה — לתכנון תזרים.", []],
      reports: ["דוחות", "בניית דוח לפי מסננים וייצוא ל־CSV, Excel ו־PDF.", []],
      notifications: ["התראות", "כל מה שקרה ודורש תשומת לב, מכל flow במערכת.", []],
      settings: ["הגדרות מערכת", "הרשאות לפי מסך, פעולה ונתון רגיש; משתמשים; אינטגרציות ו־API.", ["״צפייה בתור תפקיד״ מראה בדיוק מה המשתמש רואה"]],
      invite: ["הזמנת ספק", "שליחת קישור קליטה ממותג: שאלון, מסמכים וחוזה לחתימה.", []],
      portal: ["פורטל ספק", "מה שהספק רואה: רק המידע שלו מול הארגון — סטטוס, תקציבים, דרישות, תשלומים ומסמכים.", ["הספק לא רואה ספקים אחרים, הערות פנימיות או רווחיות"]],
      supplierUpload: ["העלאת קבלה", "המסך שהספק מקבל במייל אחרי תשלום.", []]
    })[sc] || ["", "", []];
  }

  cyclePerm(role, screen) {
    return () => {
      const order = ["full", "read", "none"];
      const cur = this.lvl(screen, role);
      const next = order[(order.indexOf(cur) + 1) % 3];
      this.setState({ perms: { ...this.state.perms, [role]: { ...this.state.perms[role], [screen]: next } } });
    };
  }

  toggleSens(role, key) {
    return () => this.setState({ sens: { ...this.state.sens, [role]: { ...this.state.sens[role], [key]: !this.state.sens[role][key] } } });
  }

  apiTest() {
    const n = 1050 + this.state.clients.filter(c => c.id.indexOf("CL-10") === 0).length;
    const id = "CL-" + n;
    const fresh = {
      id, name: "ליבנה אנרגיה בע\"מ", status: "active", owner: "מיכל ברנע", since: "נקלט מה־API היום", cardcom: "CC-88" + n,
      vals: { legal: "ח.פ 516004422", clientNo: String(n), contact: "עמית ליבנה", phone: "04-6200155", email: "amit@livne-energy.co.il", setup: "₪7,500", retainer: "₪14,000", media: "₪85,000", dealPct: "10%", terms: "שוטף+30" }
    };
    this.setState({
      clients: [fresh].concat(this.state.clients),
      cardcom: [{ cl: id, date: "17.09.2026", amount: 22500, method: "הוראת קבע", status: "ok", ref: "CC-4471900", doc: "חשבונית מס 4472", note: "ריטיינר + אחוז מעסקה · נקלט מה־API" }].concat(this.state.cardcom),
      apiLog: [{ t: "עכשיו", src: "CRM · HubSpot", body: "client.created · ליבנה אנרגיה בע\"מ", res: "נוצר " + id, tone: "ok" }].concat(this.state.apiLog)
    });
    this.showToast("לקוח נקלט מה־API", id + " · ליבנה אנרגיה בע\"מ נוצר אוטומטית עם כל השדות הממופים");
  }

  submitReceipt() {
    const r = this.state.rec;
    if (!r.supNo) { this.setState({ recError: "נדרש מספר ספק או מספר עובד" }); return; }
    if (!r.docNo) { this.setState({ recError: "נדרש מספר חשבונית מס / קבלה" }); return; }
    if (!r.file) { this.setState({ recError: "נדרש לצרף את קובץ החשבונית או הקבלה" }); return; }
    this.setState({
      recError: "", recDone: true,
      receipts: this.state.receipts.map(x => x.payId !== r.payId ? x : { ...x, docNo: r.docNo, docDate: r.docDate, status: "received" })
    });
  }

  inviteDocs() {
    return ["אישור ניהול ספרים", "אישור ניכוי מס במקור", "תעודת התאגדות / עוסק", "אישור בעלות חשבון בנק", "אישור ביטוח", "W-8 / W-9"];
  }

  sendInvite() {
    const inv = this.state.inv;
    if (!inv.email || inv.email.indexOf("@") < 0) { this.setState({ invError: true }); return; }
    const n = 178 + this.state.suppliers.filter(x => x.status === "invited").length;
    const fresh = {
      id: "SUP-000" + n, name: inv.name || inv.email.split("@")[0], legal: "—", type: "—", cat: inv.cat,
      dept: inv.dept, owner: inv.owner, status: "invited", health: "watch", cur: inv.cur, terms: inv.terms,
      paid: 0, ytd: 0, last: "—", invoices: 0, avgAppr: "—", since: "הוזמן היום",
      email: inv.email, phone: inv.phone || "—", addr: "—", contact: inv.name || "—",
      bank: { bank: "—", branch: "—", acct: "—", holder: "—", state: "missing", since: "—" },
      wh: "—", healthNote: "ההזמנה נשלחה היום · תזכורת אוטומטית בעוד 3 ימים"
    };
    this.setState({
      suppliers: [fresh].concat(this.state.suppliers), screen: "suppliers", view: "onboarding", invSent: { id: fresh.id, email: inv.email },
      invStep: 1, invError: false,
      inv: { ...inv, name: "", email: "", phone: "" }
    });
    this.showToast("ההזמנה נשלחה ל" + (inv.name || inv.email), fresh.id + " נוצר בסטטוס ״הזמנה נשלחה״ · שאלון " + inv.template);
  }

  applyTheme() {
    const root = document.documentElement;
    Object.keys(DARK).forEach(k => {
      if (this.state.theme === "dark") root.style.setProperty(k, DARK[k]);
      else root.style.removeProperty(k);
    });
    root.style.colorScheme = this.state.theme;
  }

  chatAnswerRaw(qRaw) {
    const q = (qRaw || "").trim();
    const sups = this.state.suppliers;
    const reqs = this.state.requests;
    const has = (...ws) => ws.some(w => q.indexOf(w) >= 0);
    const sup = sups.find(x => {
      const key = x.name.replace(/["׳']/g, "").split(" ")[0];
      return key.length > 2 && q.indexOf(key) >= 0;
    });
    const pending = reqs.filter(r => (r.status === "manager" || r.status === "finance") && this.state.handled.indexOf(r.id) < 0);

    if (has("ממתין לאישור", "לאישור שלי", "מחכה לי", "האישורים שלי", "מה מחכה")) {
      return {
        text: pending.length + " דרישות ממתינות לאישורך, בסך " + NIS(pending.filter(r => r.cur === "ILS").reduce((a, b) => a + b.amount, 0)) + ". הוותיקה ממתינה " + Math.max.apply(null, pending.map(r => r.waitingDays)) + " ימים.",
        bullets: pending.map(r => r.supplier + " · " + this.money(r) + " · ממתין " + r.waitingDays + " ימים" + (r.flag ? " · " + r.flag : "")),
        link: { label: "פתיחת תור האישורים", screen: "approvals" }
      };
    }
    if (has("הכי הרבה", "הגדול ביותר", "מוביל", "top", "הכי גדול")) {
      const top = sups.slice().sort((a, b) => b.paid - a.paid).slice(0, 4);
      return {
        text: "הספק שקיבל את הסכום הגבוה ביותר הוא " + top[0].name + " — " + NIS(top[0].paid) + " מתחילת ההתקשרות (" + top[0].since + "), בעיקר שכירות משרדים.",
        bullets: top.map((x, i) => (i + 1) + ". " + x.name + " · " + (x.cur === "USD" ? USD(x.paid) : NIS(x.paid)) + " · " + x.invoices + " חשבוניות"),
        link: { label: "פתיחת אנליטיקת ספקים", screen: "analytics" }
      };
    }
    if (has("תשלום אחרון", "מתי שילמנו", "שילמנו ל", "אחרון")) {
      if (sup) {
        const last = reqs.filter(r => r.sup === sup.id && r.status === "paid")[0];
        return {
          text: "התשלום האחרון ל" + sup.name + " בוצע ב־" + sup.last + (last ? ", עבור חשבונית " + last.invoice + " בסך " + this.money(last) + "." : ". טרם נרשם תשלום בפועל במערכת."),
          bullets: [
            "סה״כ שולם לספק: " + (sup.cur === "USD" ? USD(sup.paid) : NIS(sup.paid)),
            "חשבוניות: " + sup.invoices + " · זמן אישור ממוצע: " + sup.avgAppr,
            "תנאי תשלום: " + sup.terms + " · חשבון: " + sup.bank.bank + " " + sup.bank.acct
          ],
          link: { label: "פתיחת כרטיס " + sup.name, screen: "supplier", supId: sup.id }
        };
      }
      return { text: "לאיזה ספק? אפשר לכתוב שם ספק או מספר ספק — למשל ״תשלום אחרון לטכנופלו״ או ״SUP-000124״.", bullets: sups.slice(0, 4).map(x => x.name + " · " + x.id), link: { label: "רשימת הספקים", screen: "suppliers" } };
    }
    if (has("חוזים", "חוזה", "חתימה", "הסכם")) {
      return {
        text: "החוזים נמצאים בתפריט הצד תחת ״חוזים״, ובכרטיס כל ספק בטאב ״חוזים״. כרגע יש חוזה אחד שממתין לחתימת החברה (CloudCore Hosting) ואחד שפג תוקפו (גרין קייטרינג).",
        bullets: ["תפריט הצד ← חוזים — כל החוזים לפי סטטוס", "כרטיס ספק ← טאב חוזים — החוזה של אותו ספק", "הגדרות ← תבניות חוזה — בניית תבנית ושדות חתימה"],
        link: { label: "מעבר למסך החוזים", screen: "contracts" }
      };
    }
    if (has("מסמכים", "פג תוקף", "תוקף", "ניהול ספרים")) {
      return {
        text: "5 מסמכים דורשים טיפול. אחד פג: אישור ניהול ספרים של פרינט האוס דפוס (1 בספטמבר) — תשלומים לספק חסומים עד להחלפתו.",
        bullets: ["פרינט האוס דפוס · אישור ניהול ספרים · פג", "גרין קייטרינג · ניכוי מס במקור · 8 ימים", "Northwind Analytics · W-8BEN-E · 21 ימים"],
        link: { label: "מסך מסמכי הספקים", screen: "documents" }
      };
    }
    if (has("חריגות", "כפול", "כפילות", "הקפאה", "חריגה")) {
      return {
        text: "6 חריגות פתוחות, 2 בחומרה גבוהה: חשבונית כפולה של אורבן מדיה (₪28,400) ושינוי חשבון בנק של פרינט האוס שממתין לאימות.",
        bullets: ["EXC-0412 · חשבונית כפולה · אורבן מדיה", "EXC-0411 · שינוי חשבון בנק · פרינט האוס", "EXC-0409 · מסמך פג תוקף · פרינט האוס"],
        link: { label: "מרכז החריגות", screen: "exceptions" }
      };
    }
    if (has("איך", "כיצד", "מאיפה")) {
      if (has("מרוכז", "מסב", "מס״ב", "העברה", "לשלם", "תשלום")) {
        return { text: "לביצוע תשלום: חדר כספים ← בוחרים את התור ״מוכן לתשלום״ ← מסמנים את הדרישות ← ״יצירת מרוכז תשלומים״ ← ייצוא קובץ מס״ב לבנק ← ״סימון המרוכז כשולם״ עם תאריך ואסמכתא.", bullets: ["הספקים מקבלים הודעת תשלום אוטומטית", "מי שאישר את הדרישה אינו מי שמסמן אותה כשולמה"], link: { label: "פתיחת חדר הכספים", screen: "finance" } };
      }
      if (has("ספק חדש", "להזמין", "קליטה")) {
        return { text: "להזמנת ספק: ספקים ← ״הזמנת ספק״ ← בוחרים תבנית שאלון ← מזינים אימייל ← הספק מקבל קישור ממותג וממלא אשף בן 7 שלבים ← בדיקה ואישור שלך ← נוצר מספר ספק.", bullets: ["אפשר גם ייבוא CSV לרשימת ספקים קיימת", "המערכת בודקת כפילות ח.פ ופרטי בנק בזמן הקליטה"], link: { label: "מסך הספקים", screen: "suppliers" } };
      }
      return { text: "לאישור דרישה: ״האישורים שלי״ ← פתיחת הדרישה ← בודקים חשבונית, בדיקות אוטומטיות וסיכום ← ״אישור התשלום״. אפשר גם לאשר כמה דרישות יחד מהתור, או לבקש תיקון עם נימוק שנשלח לספק.", bullets: ["בדיקה חוסמת מונעת אישור עד לטיפול", "כל החלטה נרשמת ב־Audit Log עם נימוק"], link: { label: "תור האישורים", screen: "approvals" } };
    }
    if (has("כמה שילמנו", "הוצאה", "קטגוריה", "סך הכל", "סה״כ")) {
      return {
        text: "בספטמבר 2026 שולמו ₪862,500 ל־12 ספקים — 4.2% מעל אוגוסט. מתחילת השנה: ₪6,415,000.",
        bullets: ["שיווק ופרסום · ₪248,400 · 29%", "תשתיות ותוכנה · ₪196,200 · 23%", "משפטי וייעוץ · ₪164,000 · 19%", "נדל״ן ותפעול · ₪142,900 · 17%"],
        link: { label: "פתיחת האנליטיקה", screen: "analytics" }
      };
    }
    if (sup) {
      const open = reqs.filter(r => r.sup === sup.id && r.status !== "paid").length;
      return {
        text: sup.name + " · " + sup.id + " · " + this.supStatusMeta(sup.status)[0] + ". סה״כ שולם " + (sup.cur === "USD" ? USD(sup.paid) : NIS(sup.paid)) + ", תשלום אחרון " + sup.last + ", " + open + " דרישות פתוחות.",
        bullets: [sup.healthNote || "תקין לעבודה ולתשלום", "תנאי תשלום " + sup.terms + " · ניכוי במקור " + sup.wh, "Owner: " + sup.owner + " · מחלקה " + sup.dept],
        link: { label: "פתיחת כרטיס הספק", screen: "supplier", supId: sup.id }
      };
    }
    return {
      text: "אני יכול לענות על נתוני ספקים, תשלומים, חוזים ומסמכים, וגם להסביר איך לבצע פעולות במערכת. נסי למשל אחת מאלה:",
      bullets: ["מתי היה התשלום האחרון לטכנופלו?", "מי הספק ששולם לו הכי הרבה?", "מה מחכה לאישור שלי?", "איפה נמצאים החוזים?", "איך יוצרים מרוכז תשלומים?"],
      link: null
    };
  }

  chatSend(text) {
    const q = (text !== undefined ? text : this.state.chatInput).trim();
    if (!q) return;
    const a = this.chatAnswer(q);
    this.setState({
      chatInput: "",
      chatMsgs: this.state.chatMsgs.concat([{ role: "user", text: q, bullets: [], link: null }, { role: "ai", text: a.text, bullets: a.bullets, link: a.link }])
    });
  }

  showToast(title, body) {
    this.setState({ toast: { title, body } });
    clearTimeout(this._t);
    this._t = setTimeout(() => this.setState({ toast: null }), 4200);
  }

  statusMeta(s) {
    const m = {
      draft: ["טיוטה", "neutral"], submitted: ["הוגשה", "neutral"], review: ["בבדיקה", "info"],
      manager: ["אישור מנהל", "warn"], finance: ["אישור כספים", "warn"], changes: ["הוחזר לתיקון", "warn"],
      ready: ["מוכן לתשלום", "info"], scheduled: ["נקבע לתשלום", "info"], paid: ["שולם", "ok"],
      rejected: ["נדחה", "bad"], exception: ["חריגה", "bad"]
    };
    return m[s] || [s, "neutral"];
  }

  supStatusMeta(s) {
    const m = {
      invited: ["הזמנה נשלחה", "neutral"], onboarding: ["בקליטה", "info"], missing: ["חסר מידע", "warn"],
      review: ["ממתין לבדיקה", "info"], signature: ["ממתין לחתימה", "info"], active: ["פעיל", "ok"],
      hold: ["מושהה", "bad"], inactive: ["לא פעיל", "neutral"], blocked: ["חסום", "bad"], archived: ["בארכיון", "neutral"]
    };
    return m[s] || [s, "neutral"];
  }

  healthMeta(h) {
    if (h === "ok") return ["תקין לעבודה ולתשלום", "ok"];
    if (h === "blocked") return ["חסום לתשלום", "bad"];
    return ["דורש תשומת לב", "warn"];
  }

  decide(id, kind) {
    return () => {
      const r = this.state.requests.find(x => x.id === id);
      if (!r) return;
      const next = kind === "approve" ? (r.status === "manager" ? "finance" : "ready") : kind === "reject" ? "rejected" : "changes";
      const consume = next === "ready" ? this.consumeBudget([id]) : {};
      this.setState({
        requests: this.state.requests.map(x => x.id !== id ? x : { ...x, status: next, waitingDays: 0 }),
        modal: null, paySel: this.state.paySel.filter(x => x !== id),
        handled: this.state.handled.concat([id]), ...consume
      });
      const msg = { approve: ["אושרה", next === "finance" ? "הועברה לאישור כספים" : "עברה למוכן לתשלום"], reject: ["נדחתה", "הספק קיבל הודעה עם הנימוק"], changes: ["הוחזרה לתיקון", "הספק התבקש לעדכן ולהגיש מחדש"] }[kind];
      this.showToast(r.id + " " + msg[0], msg[1] + " · " + r.supplier);
    };
  }

  markPaid(ids) {
    return () => {
      const fresh = [];
      ids.forEach(id => {
        if (this.state.receipts.some(x => x.payId === id)) return;
        const r = this.state.requests.find(x => x.id === id);
        if (!r) return;
        const sp = this.state.suppliers.find(x => x.id === r.sup);
        fresh.push({
          payId: r.id, sup: r.supplier, supNo: r.sup, paid: "15.09.2026", amount: this.money(r),
          month: r.month, docNo: "", docDate: "", status: "missing",
          kind: "חשבונית מס / קבלה", sent: 0, next: "18.09.2026 · תזכורת ראשונה"
        });
      });
      this.setState({
        requests: this.state.requests.map(x => ids.indexOf(x.id) < 0 ? x : { ...x, status: "paid", waitingDays: 0 }),
        payModal: null, finSel: [], receipts: fresh.concat(this.state.receipts), ...this.consumeBudget(ids)
      });
      this.showToast(ids.length === 1 ? ids[0] + " סומנה כשולמה" : ids.length + " תשלומים סומנו כשולמו",
        "הודעה נשלחה לספקים · נפתחה דרישת חשבונית מס/קבלה עם תזכורות אוטומטיות");
    };
  }

  toggle(key, id) {
    return () => {
      const cur = this.state[key];
      this.setState({ [key]: cur.includes(id) ? cur.filter(x => x !== id) : cur.concat([id]) });
    };
  }

  openSupplier(id) { return () => this.setState({ screen: "supplier", supId: id, supTab: "overview", query: "" }); }
  openRequest(id) { return () => this.setState({ screen: "request", reqId: id, query: "" }); }

  daysTo(dstr) {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(dstr || "");
    if (!m) return null;
    const today = new Date(2026, 8, 17);
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    return Math.round((d - today) / 86400000);
  }

  hasOpenWork(supId) {
    const linked = this.links().some(l => l.sup === supId);
    const alloc = this.state.supBudgets.some(b => b.sup === supId && b.status === "open" && b.budget - b.used > 0);
    const open = this.state.requests.some(r => r.sup === supId && ["manager", "finance", "ready", "scheduled", "changes"].indexOf(r.status) >= 0);
    return linked || alloc || open;
  }

  docsFor(sup) {
    const foreign = sup.type === "ספק חו\"ל";
    const lead = this.state.docRules.lead;
    const raw = [
      { name: "אישור ניהול ספרים 2026", type: "חובה", date: sup.id === "SUP-000155" ? "01.09.2026" : sup.id === "SUP-000191" ? "05.10.2026" : "31.12.2026" },
      { name: "אישור ניכוי מס במקור", type: "חובה", date: sup.id === "SUP-000161" ? "24.09.2026" : "31.12.2026" },
      { name: foreign ? (sup.id === "SUP-000172" ? "W-9" : "W-8BEN-E") : sup.type === "עוסק מורשה" ? "תעודת עוסק מורשה" : "תעודת התאגדות", type: "חובה", date: sup.id === "SUP-000131" ? "30.09.2026" : "" },
      { name: "אישור בעלות חשבון בנק", type: "חובה", date: "", missing: sup.bank.state !== "verified" },
      { name: "אישור ביטוח אחריות מקצועית", type: "רשות", date: sup.id === "SUP-000098" ? "15.10.2026" : "", optionalMissing: sup.id !== "SUP-000098" }
    ];
    return raw.map(d => {
      const days = this.daysTo(d.date);
      const state = d.optionalMissing ? "neutral"
        : d.missing ? "bad"
          : days === null ? "ok"
            : days < 0 ? "bad"
              : days <= lead ? "warn" : "ok";
      const until = d.optionalMissing ? "—" : d.date ? (days !== null && days < 0 ? "פג ב־" + d.date : d.date) : "ללא תוקף";
      return {
        name: d.name, type: d.type, until, days,
        daysLabel: days === null ? "—" : days < 0 ? Math.abs(days) + " יום באיחור" : days + " יום",
        state, pillStyle: this.pill(state),
        stateLabel: state === "ok" ? "בתוקף" : state === "warn" ? "פוג בעוד " + days + " יום" : state === "bad" ? (d.missing ? "חסר" : "פג תוקף") : "לא הוגש"
      };
    });
  }

  exceptions() {
    return [
      { id: "EXC-0412", type: "חשבונית כפולה", sev: "bad", title: "אותה חשבונית הוגשה פעמיים", entity: "אורבן מדיה בע\"מ · PAY-2026-001261", amount: "₪28,400", found: "זוהה אוטומטית · hash זהה לקובץ מ־2 בספטמבר", age: "יום", owner: "דנה לוי", action: "השוואת שתי הדרישות", detail: "חשבונית 23455 הוגשה ב־2 בספטמבר (PAY-2026-001281) וב־3 בספטמבר (PAY-2026-001261). שני הקבצים זהים בתוכן ובגודל. הדרישה המאוחרת הוקפאה אוטומטית ולא נכנסה לשרשרת אישורים.", options: ["ביטול הדרישה הכפולה", "אישור חריג — שתיהן תקפות", "החזרה לספק להבהרה"] },
      { id: "EXC-0411", type: "שינוי חשבון בנק", sev: "bad", title: "חשבון בנק חדש ממתין לאימות", entity: "פרינט האוס דפוס · SUP-000155", amount: "₪12,450 חסומים", found: "הספק עדכן בפורטל · אתמול 17:20", age: "יום", owner: "דנה לוי", action: "אימות dual control", detail: "הספק הזין חשבון חדש במזרחי (20) סניף 477 במקום חשבון פועלים (12) סניף 633. שם בעל החשבון תואם. אישור בעלות חשבון הועלה. נדרש אימות טלפוני מול איש קשר מתועד לפני הפעלה.", options: ["אימות הושלם — הפעלת החשבון", "האימות נכשל — נעילת הספק", "בקשת מסמך נוסף"] },
      { id: "EXC-0409", type: "מסמך פג תוקף", sev: "warn", title: "אישור ניהול ספרים פג", entity: "פרינט האוס דפוס · SUP-000155", amount: "תשלומים חסומים", found: "בדיקת רקע יומית · 1 בספטמבר", age: "15 יום", owner: "אורי כהן", action: "בקשת מסמך מהספק", detail: "האישור פג ב־1 בספטמבר 2026. שלוש תזכורות אוטומטיות נשלחו. כל תשלום לספק חסום עד להעלאת אישור בתוקף.", options: ["שליחת תזכורת נוספת", "אישור חריג לתשלום אחד", "השהיית הספק"] },
      { id: "EXC-0405", type: "פער סכום", sev: "warn", title: "הסכום שהוזן אינו תואם לחשבונית", entity: "Studio Lumen · PAY-2026-001229", amount: "פער ₪600", found: "חילוץ אוטומטי מול הזנה ידנית", age: "3 ימים", owner: "דנה לוי", action: "תיקון מול הספק", detail: "בטופס הוזן ₪15,600. בחשבונית שהועלתה מופיע ₪16,200. ההפרש ₪600 עשוי לנבוע מעיגול מע״מ או משורת חיוב נוספת.", options: ["עדכון לסכום מהחשבונית", "החזרה לספק לתיקון", "אישור הסכום שהוזן"] },
      { id: "EXC-0402", type: "תשלום באיחור", sev: "warn", title: "חלף מועד התשלום", entity: "משרד עו\"ד שגב ושותפים · PAY-2026-001275", amount: "₪42,000", found: "מועד תשלום 10 בספטמבר · טרם שולם", age: "4 ימים", owner: "אורי כהן", action: "קביעת תשלום מיידי", detail: "הדרישה אושרה אך לא נכנסה למרוכז התשלומים של 10 בספטמבר. תנאי התשלום שוטף+30 הופרו ב־4 ימים.", options: ["הוספה למרוכז הבא", "תשלום מיידי חריג", "עדכון הספק על עיכוב"] },
      { id: "EXC-0398", type: "חוזה פג תוקף", sev: "neutral", title: "הסכם מסגרת פג", entity: "גרין קייטרינג · CON-2025-088", amount: "—", found: "31 באוגוסט 2026", age: "16 יום", owner: "דנה לוי", action: "חידוש חוזה", detail: "ההסכם פג ב־31 באוגוסט. דרישות תשלום חדשות ייחסמו עד לחתימה על חוזה מחודש.", options: ["שליחת חוזה לחתימה", "הארכה ידנית ל־30 יום", "ארכוב הספק"] }
    ].map(e => ({
      ...e,
      sevLabel: e.sev === "bad" ? "חומרה גבוהה" : e.sev === "warn" ? "חומרה בינונית" : "חומרה נמוכה",
      sevStyle: this.pill(e.sev),
      iconBg: e.sev === "bad" ? "var(--bad-bg)" : e.sev === "warn" ? "var(--warn-bg)" : "var(--fill)",
      iconInk: e.sev === "bad" ? "var(--bad)" : e.sev === "warn" ? "var(--warn)" : "var(--ink-3)"
    }));
  }

  renderVals() {
    const s = this.state;
    const reqs = s.requests;
    const sups = s.suppliers;
    const pendingMine = reqs.filter(r => (r.status === "manager" || r.status === "finance") && s.handled.indexOf(r.id) < 0);
    const ready = reqs.filter(r => r.status === "ready" || r.status === "scheduled");
    const exList = this.exceptions();

    const trendPill = (txt, tone) => PILL_BASE + "padding:2px 7px;font-size:11px;background:" + TONE[tone][0] + ";color:" + TONE[tone][1];
    const spark = vals => {
      const mx = Math.max(...vals), mn = Math.min(...vals);
      return vals.map((v, i) => (i ? "L" : "M") + (i * (64 / (vals.length - 1))).toFixed(1) + " " + (19 - ((v - mn) / (mx - mn || 1)) * 16).toFixed(1)).join(" ");
    };

    const kpis = [
      { label: "שולם החודש", value: "₪862,500", sub: "38 תשלומים · 12 ספקים", trend: "+4.2%", tone: "ok", vals: [612, 698, 742, 776, 826, 862] },
      { label: "ממתין לאישור", value: "₪412,800", sub: pendingMine.length + " דרישות · 2.1 ימים בממוצע", trend: "+3 דרישות", tone: "warn", vals: [280, 318, 356, 402, 388, 412] },
      { label: "מוכן לתשלום", value: "₪187,400", sub: ready.length + " דרישות · מרוכז ל־15 בספטמבר", trend: "מרוכז פתוח", tone: "info", vals: [120, 142, 168, 150, 176, 187] },
      { label: "באיחור", value: "₪42,000", sub: "דרישה אחת · 4 ימי איחור", trend: "דורש טיפול", tone: "bad", vals: [0, 0, 18, 12, 30, 42] }
    ].map(k => ({
      label: k.label, value: k.value, sub: k.sub, trend: k.trend,
      trendStyle: trendPill(k.trend, k.tone), spark: spark(k.vals), sparkColor: TONE[k.tone][2]
    }));

    const months = [["ינו", 612], ["פבר", 548], ["מרץ", 701], ["אפר", 663], ["מאי", 742], ["יוני", 698], ["יולי", 812], ["אוג", 776], ["ספט", 862]];
    const cmax = 900, cmin = 480;
    const px = i => 46 + i * (584 / (months.length - 1));
    const py = v => 26 + (1 - (v - cmin) / (cmax - cmin)) * 132;
    const linePath = months.map((m, i) => (i ? "L" : "M") + px(i).toFixed(1) + " " + py(m[1]).toFixed(1)).join(" ");
    const chart = {
      line: linePath,
      area: linePath + " L630 158 L46 158 Z",
      grid: [900, 750, 600, 480].map(v => ({
        y: py(v).toFixed(1), label: "₪" + (v / 1000).toFixed(2) + "M",
        labelStyle: "position:absolute;left:2px;top:" + ((py(v) / 210) * 100).toFixed(2) + "%;transform:translateY(-50%);font-size:10px;color:var(--ink-3);direction:ltr"
      })),
      points: months.map((m, i) => ({ x: px(i).toFixed(1), y: py(m[1]).toFixed(1), r: i === months.length - 1 ? 4.5 : 3, label: m[0] })),
      tip: { x: (px(8) - 96).toFixed(1), y: (py(862) - 52).toFixed(1), tx: (px(8) - 44).toFixed(1), t1: (py(862) - 36).toFixed(1), t2: (py(862) - 19).toFixed(1) }
    };

    const cats = [["שיווק ופרסום", 248400, "var(--brand-700)"], ["תשתיות ותוכנה", 196200, "var(--brand)"], ["משפטי וייעוץ", 164000, "var(--brand-200)"], ["נדל\"ן ותפעול", 142900, "var(--ok)"], ["אחר", 111000, "var(--fill-2)"]];
    const catTotal = cats.reduce((a, c) => a + c[1], 0);
    const C = 2 * Math.PI * 46;
    let acc = 0;
    const donut = cats.map(c => {
      const frac = c[1] / catTotal;
      const seg = { label: c[0], value: NIS(c[1]), pct: Math.round(frac * 100) + "%", color: c[2], dash: (frac * C).toFixed(1) + " " + C.toFixed(1), offset: (-acc * C).toFixed(1) };
      acc += frac;
      return seg;
    });

    const cf = [[12, "ok"], [0, ""], [0, ""], [42, "ok"], [8, "next"], [0, ""], [0, ""], [76, "ok"], [18, "next"], [4, "late"], [0, ""], [128, "ok"], [22, "next"], [40, "next"]];
    const cashflow = cf.map((d, i) => {
      const h = d[0] === 0 ? 3 : Math.max(8, Math.round((d[0] / 128) * 88));
      const color = d[1] === "ok" ? "var(--brand)" : d[1] === "late" ? "var(--bad)" : d[1] === "next" ? "var(--brand-200)" : "var(--fill-2)";
      return { day: 15 + i, bar: "width:100%;height:" + h + "px;border-radius:3px;background:" + color, title: d[0] ? "₪" + (d[0] * 1000).toLocaleString("en-US") : "אין תשלומים" };
    });

    const sla = [
      { stage: "אישור מנהל מחלקה", avg: "1.8 ימים", trend: "−0.3", tone: "ok", w: 62 },
      { stage: "אישור כספים", avg: "0.9 ימים", trend: "−0.1", tone: "ok", w: 31 },
      { stage: "מהגשה עד תשלום", avg: "9.4 ימים", trend: "+1.2", tone: "warn", w: 78 }
    ].map(x => ({
      stage: x.stage, avg: x.avg, trend: x.trend, trendStyle: trendPill(x.trend, x.tone),
      bar: "height:100%;width:" + x.w + "%;border-radius:3px;background:" + (x.tone === "warn" ? "var(--warn)" : "var(--brand)")
    }));

    const activity = [
      { who: "אכ", text: "אורי כהן סימן PAY-2026-001240 כשולם · $4,200", time: "09:42", tone: 1 },
      { who: "SL", text: "Studio Lumen העלה אישור ניהול ספרים 2026", time: "09:18", tone: 0 },
      { who: "מ", text: "המערכת זיהתה חשבונית כפולה 23455 · אורבן מדיה", time: "08:55", tone: 2 },
      { who: "טמ", text: "טכנופלו מערכות הגישה דרישה TF-9921 · ₪61,200", time: "08:30", tone: 3 },
      { who: "CC", text: "CloudCore Hosting חתם על הסכם ספק CON-2026-041", time: "אתמול", tone: 0 },
      { who: "פה", text: "פרינט האוס עדכן פרטי חשבון בנק — ממתין לאימות", time: "אתמול", tone: 2 }
    ].map(a => ({ ...a, iconBg: this.avatarTone(a.tone)[0], iconInk: this.avatarTone(a.tone)[1] }));

    const expiringDocs = [
      { supplier: "פרינט האוס דפוס", doc: "אישור ניהול ספרים", due: "פג ב־1 בספטמבר", tone: "bad" },
      { supplier: "גרין קייטרינג", doc: "אישור ניכוי מס במקור", due: "8 ימים", tone: "warn" },
      { supplier: "Northwind Analytics", doc: "W-8BEN-E", due: "21 ימים", tone: "warn" },
      { supplier: "נכסי רמת החייל", doc: "אישור ביטוח", due: "29 ימים", tone: "neutral" }
    ].map(d => ({ ...d, pillStyle: this.pill(d.tone), remind: () => this.showToast("תזכורת נשלחה", d.supplier + " · " + d.doc) }));

    const myQueue = pendingMine.slice(0, 5).map((r, i) => {
      const m = this.statusMeta(r.status);
      return {
        id: r.id, supplier: r.supplier, invoice: r.invoice, amount: this.money(r),
        waiting: "ממתין " + r.waitingDays + " ימים", stage: m[0], stageStyle: this.pill(m[1]),
        flagged: this.flagOn(r.flag), flag: r.flag, flagStyle: this.pill(r.flag === "באיחור" || r.flag === "חשבונית כפולה" ? "bad" : "warn"),
        initials: this.initials(r.supplier), avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
        approve: this.decide(r.id, "approve"), open: this.openRequest(r.id)
      };
    });

    const views = [
      { id: "all", label: "כל הספקים", f: () => true },
      { id: "pending", label: "ממתינים לאישור", f: x => x.status === "review" },
      { id: "active", label: "פעילים", f: x => x.status === "active" },
      { id: "onboarding", label: "בקליטה", f: x => ["invited", "onboarding", "missing", "review", "signature"].includes(x.status) },
      { id: "docs", label: "דורש מסמכים", f: x => x.health !== "ok" },
      { id: "hold", label: "מושהים", f: x => ["hold", "blocked"].includes(x.status) }
    ];
    const lq = s.listQuery.trim().toLowerCase();
    const activeSupView = views.find(v => v.id === s.view) || views[0];
    let rows = sups.filter(activeSupView.f);
    if (s.cat !== "all") rows = rows.filter(x => x.cat === s.cat);
    if (lq) rows = rows.filter(x => (x.name + x.id + x.legal + x.contact).toLowerCase().includes(lq));
    const perPage = 8;
    const pageCount = Math.max(1, Math.ceil(rows.length / perPage));
    const page = Math.min(s.page, pageCount);
    const supplierRows = rows.slice((page - 1) * perPage, page * perPage).map((x, i) => {
      const sm = this.supStatusMeta(x.status);
      const hm = this.healthMeta(x.health);
      return {
        id: x.id, name: x.name, legal: x.legal, cat: x.cat, owner: x.owner, terms: x.terms,
        paid: x.cur === "USD" ? USD(x.paid) : NIS(x.paid), last: x.last, invoices: x.invoices,
        statusLabel: sm[0], statusStyle: this.pill(sm[1]),
        healthNote: x.healthNote || hm[0], healthStyle: this.pill(hm[1]), healthDot: "width:6px;height:6px;border-radius:50%;flex:none;background:" + TONE[hm[1]][2],
        initials: this.initials(x.name), avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
        open: this.openSupplier(x.id), checked: s.sel.includes(x.id), toggle: this.toggle("sel", x.id)
      };
    });

    const sup = sups.find(x => x.id === s.supId) || sups[0];
    const supMeta = this.supStatusMeta(sup.status);
    const supHealth = this.healthMeta(sup.health);
    const supPayments = reqs.filter(r => r.sup === sup.id).map(r => {
      const m = this.statusMeta(r.status);
      return { id: r.id, invoice: r.invoice, month: r.month, amount: this.money(r), due: r.due, statusLabel: m[0], statusStyle: this.pill(m[1]), open: this.openRequest(r.id) };
    });

    const payViewDefs = [
      { id: "all", label: "הכל", f: () => true },
      { id: "mine", label: "ממתין לאישור", f: r => r.status === "manager" || r.status === "finance" },
      { id: "approved", label: "מאושר לתשלום", f: r => r.status === "ready" || r.status === "scheduled" },
      { id: "paid", label: "שולם", f: r => r.status === "paid" },
      { id: "issues", label: "דורש טיפול", f: r => ["changes", "exception", "rejected"].includes(r.status) },
      { id: "over20", label: "מעל ₪20K", f: r => r.cur === "ILS" && r.amount > 20000 }
    ];
    const payActive = payViewDefs.find(v => v.id === s.payView) || payViewDefs[0];
    const payRows = reqs.filter(payActive.f).map((r, i) => {
      const m = this.statusMeta(r.status);
      const stage = r.status === "manager" ? "אלון פרידמן · מנהל מחלקה" : r.status === "finance" ? "דנה לוי · כספים" : (r.status === "ready" || r.status === "scheduled") ? "אורי כהן · ביצוע" : "—";
      return {
        id: r.id, supplier: r.supplier, invoice: r.invoice, month: r.month, dept: r.dept,
        amount: this.money(r), due: r.due, stage, statusLabel: m[0], statusStyle: this.pill(m[1]),
        flagged: this.flagOn(r.flag), flag: r.flag, flagStyle: this.pill(r.flag === "באיחור" || r.flag === "חשבונית כפולה" || r.flag === "פער סכום" ? "bad" : "warn"),
        initials: this.initials(r.supplier), avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
        open: this.openRequest(r.id), checked: s.paySel.includes(r.id), toggle: this.toggle("paySel", r.id)
      };
    });

    const r0 = reqs.find(x => x.id === s.reqId) || reqs[0];
    const rSup = sups.find(x => x.id === r0.sup) || sups[0];
    const rMeta = this.statusMeta(r0.status);
    const before = r0.amount - r0.vat;
    const fm = n => r0.cur === "USD" ? USD(n) : NIS(n);
    const atManager = r0.status === "manager";
    const atFinance = r0.status === "finance";
    const decided = ["ready", "scheduled", "paid", "rejected"].includes(r0.status);

    const checks = [
      { label: "הספק פעיל ומאושר לעבודה", state: rSup.status === "active" ? "ok" : "bad", note: rSup.status === "active" ? rSup.id + " · פעיל מאז " + rSup.since : "סטטוס: " + this.supStatusMeta(rSup.status)[0] },
      { label: "מספר חשבונית ייחודי לספק", state: r0.flag === "חשבונית כפולה" ? "bad" : "ok", note: r0.flag === "חשבונית כפולה" ? "אותה חשבונית הוגשה ב־2 בספטמבר · PAY-2026-001281" : "חשבונית " + r0.invoice + " לא הוגשה בעבר" },
      { label: "סה״כ = סכום לפני מע״מ + מע״מ", state: "ok", note: fm(before) + " + " + fm(r0.vat) + " = " + fm(r0.amount) },
      { label: "מסמכי חובה בתוקף", state: rSup.health === "blocked" ? "bad" : "ok", note: rSup.health === "blocked" ? rSup.healthNote : "5 מסמכים · הבא לפקיעה 31.12.2026" },
      { label: "חוזה בתוקף לתקופת החיוב", state: "ok", note: "הסכם מסגרת חתום · בתוקף עד 31.12.2026" },
      { label: "פרטי בנק מאומתים", state: rSup.bank.state === "verified" ? "ok" : "bad", note: rSup.bank.state === "verified" ? rSup.bank.bank + " · " + rSup.bank.acct + " · אומת " + rSup.bank.since : "חשבון חדש ממתין לאימות" },
      { label: "סכום ביחס להיסטוריית הספק", state: r0.flag === "23% מעל הממוצע" ? "warn" : "ok", note: r0.flag === "23% מעל הממוצע" ? "23% מעל ממוצע 6 חודשים (₪23,100)" : "בטווח הרגיל לספק" },
      { label: "חודש חשבונאי פתוח", state: "ok", note: r0.month + " · פתוח עד 25 בספטמבר" },
      (() => {
        if (!this.budgetOn(r0.sup)) return { label: "שיוך לתקציב פרויקט", state: "ok", note: "בקרת תקציב כבויה לספק זה — הגשה חופשית" };
        const monthly = s.supBudgets.filter(b => b.sup === r0.sup && b.month === r0.month && b.status === "open");
        if (!monthly.length) return { label: "שיוך לתקציב פרויקט", state: "bad", note: "אין תקציב פתוח ל" + r0.month + " — הדרישה אינה חלק מההסכם לחודש זה" };
        const fits = monthly.filter(b => b.budget - this.allocUsed(b) >= r0.amount);
        if (!fits.length) {
          const best = monthly.slice().sort((a, b) => (b.budget - this.allocUsed(b)) - (a.budget - this.allocUsed(a)))[0];
          const rest = best.budget - this.allocUsed(best);
          return { label: "שיוך לתקציב פרויקט", state: "bad", note: best.project + " · " + best.month + " · יתרה " + NIS(rest) + " מול דרישה של " + fm(r0.amount) + " — חריגה של " + NIS(r0.amount - rest) };
        }
        const a = fits[0];
        return { label: "שיוך לתקציב פרויקט", state: "ok", note: a.project + " · " + a.month + " · יתרה " + NIS(a.budget - this.allocUsed(a)) + " אחרי הדרישה " + NIS(a.budget - this.allocUsed(a) - r0.amount) };
      })()
    ].map(c => ({
      ...c, pillStyle: this.pill(c.state), iconInk: TONE[c.state][2], iconBg: TONE[c.state][0],
      stateLabel: c.state === "ok" ? "עבר" : c.state === "warn" ? "לתשומת לב" : "חוסם"
    }));

    const chain = [
      { title: "הוגשה על ידי הספק", who: rSup.contact + " · פורטל ספקים", when: "2 בספטמבר, 14:02", state: "done" },
      { title: "בדיקות אוטומטיות", who: checks.length + " בדיקות · " + checks.filter(c => c.state === "bad").length + " חוסמות", when: "2 בספטמבר, 14:02", state: checks.some(c => c.state === "bad") ? "fail" : "done" },
      { title: "אישור מנהל מחלקה", who: "אלון פרידמן · " + r0.dept, when: atManager ? "ממתין " + r0.waitingDays + " ימים" : "3 בספטמבר, 09:40", state: atManager ? "current" : "done" },
      { title: "אישור כספים", who: "דנה לוי · Finance Manager", when: atFinance ? "ממתין " + r0.waitingDays + " ימים" : decided ? "4 בספטמבר, 11:15" : "—", state: atFinance ? "current" : decided ? "done" : "todo" },
      { title: "ביצוע תשלום", who: "אורי כהן · Finance Team", when: r0.status === "paid" ? "15 בספטמבר · אסמכתא 884123" : "מועד " + r0.due, state: r0.status === "paid" ? "done" : "todo" }
    ].map(c => ({
      ...c,
      dotStyle: c.state === "done" ? "width:22px;height:22px;border-radius:50%;background:var(--ok-bg);color:var(--ok);display:grid;place-items:center;flex:none"
        : c.state === "current" ? "width:22px;height:22px;border-radius:50%;background:var(--warn-bg);color:var(--warn);display:grid;place-items:center;flex:none"
        : c.state === "fail" ? "width:22px;height:22px;border-radius:50%;background:var(--bad-bg);color:var(--bad);display:grid;place-items:center;flex:none"
        : "width:22px;height:22px;border-radius:50%;background:var(--fill);color:var(--ink-3);display:grid;place-items:center;flex:none",
      isDone: c.state === "done", isCurrent: c.state === "current", isFail: c.state === "fail", isTodo: c.state === "todo",
      titleStyle: c.state === "todo" ? "font-size:13px;color:var(--ink-3)" : "font-size:13px;font-weight:500"
    }));

    const thread = s.threadTab === "internal"
      ? [
        { who: "דנה לוי", role: "Finance Manager", when: "3 בספטמבר, 09:44", text: "בדקתי מול אלון — הקמפיין אושר בתקציב Q3. מאשרת מצדי.", tone: 0 },
        { who: "אורי כהן", role: "Finance Team", when: "3 בספטמבר, 10:02", text: "לשים לב שהחשבונית חוזרת גם בדרישה 001261. בדקתי — זו כפילות מצד הספק.", tone: 1 }
      ]
      : [
        { who: rSup.contact, role: "ספק", when: "2 בספטמבר, 14:05", text: "מצורפת חשבונית אוגוסט כולל פירוט שעות לקמפיין.", tone: 2 },
        { who: "אלון פרידמן", role: "מנהל מחלקה", when: "2 בספטמבר, 16:20", text: "אפשר לצרף את דוח המדיה לאוגוסט? נדרש לאישור.", tone: 0 },
        { who: rSup.contact, role: "ספק", when: "3 בספטמבר, 08:11", text: "הועלה עכשיו לקובץ המסמכים התומכים.", tone: 2 }
      ];

    const myApprovalRows = pendingMine.map((r, i) => {
      const m = this.statusMeta(r.status);
      return {
        id: r.id, supplier: r.supplier, invoice: r.invoice, amount: this.money(r), dept: r.dept, desc: r.desc,
        waiting: r.waitingDays + " ימים", stage: m[0], stageStyle: this.pill(m[1]), due: r.due,
        flagged: this.flagOn(r.flag), flag: r.flag, flagStyle: this.pill(r.flag === "באיחור" || r.flag === "חשבונית כפולה" ? "bad" : "warn"),
        initials: this.initials(r.supplier), avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
        open: this.openRequest(r.id), approve: this.decide(r.id, "approve"),
        checked: s.paySel.includes(r.id), toggle: this.toggle("paySel", r.id),
        reject: () => this.setState({ modal: { kind: "reject", id: r.id, title: "דחיית " + r.id, supplier: r.supplier } }),
        changes: () => this.setState({ modal: { kind: "changes", id: r.id, title: "החזרה לתיקון · " + r.id, supplier: r.supplier } })
      };
    });

    const finDefs = [
      { id: "finance", label: "ממתין לאישור כספים", f: r => r.status === "finance" },
      { id: "ready", label: "מוכן לתשלום", f: r => r.status === "ready" },
      { id: "scheduled", label: "נקבע לתשלום", f: r => r.status === "scheduled" },
      { id: "late", label: "באיחור", f: r => r.flag === "באיחור" },
      { id: "exception", label: "חריגות ותיקונים", f: r => r.status === "exception" || r.status === "changes" },
      { id: "paid", label: "שולם החודש", f: r => r.status === "paid" }
    ];
    const finActive = finDefs.find(v => v.id === s.finView) || finDefs[0];
    const finList = reqs.filter(finActive.f);
    const sumIls = list => NIS(list.filter(r => r.cur === "ILS").reduce((a, b) => a + b.amount, 0));
    const sumUsd = list => USD(list.filter(r => r.cur === "USD").reduce((a, b) => a + b.amount, 0));
    const finRows = finList.map(r => {
      const sp = sups.find(x => x.id === r.sup) || sups[0];
      const blocked = sp.health === "blocked" || sp.bank.state !== "verified";
      return {
        id: r.id, supplier: r.supplier, invoice: r.invoice, amount: this.money(r), due: r.due, dept: r.dept,
        bank: sp.bank.bank + " · " + sp.bank.acct, ok: !blocked, blocked,
        blockNote: sp.health === "blocked" ? "מסמך פג תוקף" : sp.bank.state !== "verified" ? "חשבון ממתין לאימות" : "",
        wh: sp.wh.indexOf("15%") === 0 ? "15%" : sp.wh.indexOf("30%") === 0 ? "30%" : "—",
        checked: s.finSel.includes(r.id), toggle: this.toggle("finSel", r.id), open: this.openRequest(r.id),
        pay: () => this.setState({ payModal: { ids: [r.id], title: r.id, sum: this.money(r), supplier: r.supplier } })
      };
    });
    const selectedFin = reqs.filter(r => s.finSel.includes(r.id));
    const batchSource = selectedFin.length ? selectedFin : reqs.filter(r => r.status === "ready" || r.status === "scheduled");
    const batchRows = batchSource.map(r => {
      const sp = sups.find(x => x.id === r.sup) || sups[0];
      return { id: r.id, supplier: r.supplier, invoice: r.invoice, amount: this.money(r), bank: sp.bank.bank + " · " + sp.bank.acct, due: r.due, initials: this.initials(r.supplier) };
    });
    const exOpenRec = exList.find(e => e.id === s.excId) || null;

    const cons = this.contracts();
    const conOpen = cons.find(c => c.id === s.conId) || null;
    const tplDefs = [
      { id: "T1", name: "הסכם מסגרת לשירותים", fields: 9, signers: "ספק → מנהל ספקים", used: 14, note: "ברירת מחדל לספקים מקומיים" },
      { id: "T2", name: "הסכם שירותים חו״ל", fields: 11, signers: "ספק → מנהל ספקים → יועץ משפטי", used: 3, note: "כולל W-8 וסעיף ניכוי במקור" },
      { id: "T3", name: "הסכם סודיות (NDA)", fields: 5, signers: "ספק בלבד", used: 22, note: "נשלח אוטומטית בקליטה" }
    ];
    const tplOpen = tplDefs.find(t => t.id === s.tplId) || null;
    const sigFields = [
      { label: "חתימת ספק", who: "ספק", page: "עמוד 3", req: true },
      { label: "שם מלא", who: "ספק", page: "עמוד 3", req: true },
      { label: "ח.פ / ע.מ", who: "ספק", page: "עמוד 3", req: true },
      { label: "תאריך", who: "ספק", page: "עמוד 3", req: true },
      { label: "חתימת החברה", who: "מנהל ספקים", page: "עמוד 3", req: true },
      { label: "אישור תנאי תשלום", who: "ספק", page: "עמוד 2", req: false }
    ];
    const formTpls = [
      { id: "חברה בע\"מ", fields: 18, docs: 5, note: "ח.פ, בעלי מניות, פרטי בנק, מס" },
      { id: "עוסק מורשה", fields: 14, docs: 4, note: "ע.מ, אישור ניכוי, פרטי בנק" },
      { id: "ספק חו\"ל", fields: 21, docs: 6, note: "W-8/W-9, IBAN, SWIFT, מטבע" },
      { id: "פרילנסר", fields: 11, docs: 3, note: "מסלול מקוצר לספק בודד" }
    ];

    const docsAll = [];
    s.suppliers.forEach(sp => {
      const work = this.hasOpenWork(sp.id);
      const activeSup = sp.status === "active";
      const eligible = activeSup && (!s.docRules.workOnly || work);
      this.docsFor(sp).forEach(d => {
        const notified = s.docNotices.indexOf(sp.id) >= 0;
        docsAll.push({
          sup: sp.name, supId: sp.id, name: d.name, type: d.type, until: d.until,
          state: d.state, stateLabel: d.stateLabel, pillStyle: d.pillStyle,
          days: d.days, daysLabel: d.daysLabel,
          expiring: d.state === "warn", blocking: d.state === "bad" && d.type === "חובה",
          eligible, work, activeSup,
          noticeLabel: d.state === "ok" || d.state === "neutral" ? "—"
            : !activeSup ? "לא נשלח · הספק אינו פעיל"
              : !eligible ? "לא נשלח · אין עבודה פתוחה"
                : notified ? "התראה נשלחה לספק" : "ממתין לסבב ההתראות",
          noticeStyle: this.pill(d.state === "ok" || d.state === "neutral" ? "neutral" : !eligible ? "neutral" : notified ? "ok" : "warn"),
          notify: () => {
            this.setState({ docNotices: s.docNotices.indexOf(sp.id) >= 0 ? s.docNotices : s.docNotices.concat([sp.id]) });
            this.showToast("התראה נשלחה ל" + sp.name, d.name + " יפוג ב־" + d.until + " · " + d.daysLabel + " · מייל עם קישור להעלאת מסמך מעודכן");
          },
          ask: () => this.setState({ docModal: { sup: sp.id, name: sp.name, email: sp.email, payId: "", month: "ספטמבר" } }),
          open: this.openSupplier(sp.id)
        });
      });
    });
    const cl0 = s.clients.find(c => c.id === s.clientId) || s.clients[0];
    const seeProfit = (s.sens[s.viewAs] || {}).profit !== false;
    const mv = v => seeProfit ? v : "•••";
    const metrics = c => {
      const charges = s.cardcom.filter(x => x.cl === c.id);
      const latest = charges[0] || { amount: 0, status: "ok" };
      const revenue = latest.amount;
      const cost = this.links().filter(x => x.cl === c.id).reduce((a, b) => a + b.cost, 0);
      const margin = revenue - cost;
      const pct = revenue ? Math.round((margin / revenue) * 100) : -100;
      const tone = margin < 0 ? "bad" : pct < 25 ? "warn" : "ok";
      const flags = [];
      if (margin < 0) flags.push("הפסד חודשי");
      else if (pct < 25) flags.push("שיעור רווח נמוך");
      if (latest.status === "failed") flags.push("חיוב נדחה בקארדקום");
      return { revenue, cost, margin, pct, tone, flags, collected: latest.status === "ok" };
    };
    const clRows = s.clients.filter(c => !s.clSrc || s.clSrc === "all" || (s.clSrc === "direct" ? !c.partner : c.partner === s.clSrc)).map((c, i) => {
      const m = metrics(c);
      const pp = (s.partners || []).find(x => x.id === c.partner);
      const st = this.clientStatusMeta(c.status);
      return {
        id: c.id, name: c.name, owner: c.owner, contact: c.vals.contact, retainer: c.vals.retainer,
        srcLabel: pp ? pp.name : "ישיר", srcStyle: this.pill(pp ? "info" : "neutral"), srcDir: pp ? ({ in: "הופנה אלינו", out: "הפנינו לשותף", joint: "לקוח משותף" })[c.pdir] || "" : "",
        media: c.vals.media, statusLabel: st[0], statusStyle: this.pill(st[1]),
        revenue: mv(NIS(m.revenue)), cost: mv(NIS(m.cost)), margin: mv(NIS(m.margin)),
        marginPct: mv(m.pct + "%"), marginStyle: this.pill(seeProfit ? m.tone : "neutral"),
        marginInk: m.margin < 0 ? "color:var(--bad-ink)" : "color:var(--ink)",
        suppliers: this.links().filter(x => x.cl === c.id).length,
        initials: this.initials(c.name), avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
        flagged: m.flags.length > 0, flag: m.flags[0] || "", flagStyle: this.pill(m.tone),
        open: () => this.setState({ screen: "client", clientId: c.id, clientTab: "overview", query: "" })
      };
    });
    const clm = metrics(cl0);
    const clSups = this.links().filter(x => x.cl === cl0.id).map(l => {
      const sp = sups.find(y => y.id === l.sup) || sups[0];
      const share = clm.revenue ? Math.round((l.cost / clm.revenue) * 100) : 0;
      return {
        id: sp.id, name: sp.name, cat: sp.cat, note: l.note + " · נוצל " + NIS(l.used) + " מתוך " + NIS(l.cost), cost: NIS(l.cost), share: share + "% מההכנסה",
        barStyle: "height:100%;width:" + Math.min(100, share) + "%;border-radius:3px;background:" + (share > 60 ? "var(--bad)" : share > 35 ? "var(--warn)" : "var(--brand)"),
        initials: this.initials(sp.name),
        openSup: this.openSupplier(sp.id),
        unlink: () => { this.setState({ supBudgets: s.supBudgets.filter(x => !(x.cl === cl0.id && x.sup === l.sup && x.project === l.note && x.month === "ספטמבר 2026")) }); this.showToast("הקישור הוסר", sp.name + " נותק מ" + cl0.name); }
      };
    });
    const groups = ["זיהוי", "מסחרי", "ביצועים"];
    const clFieldGroups = groups.map(g => ({
      name: g,
      fields: s.clientFields.filter(f => f.group === g).map(f => ({
        label: f.label, value: cl0.vals[f.key] || "—", type: f.type,
        custom: !!f.custom,
        remove: () => { this.setState({ clientFields: s.clientFields.filter(x => x.key !== f.key) }); this.showToast("השדה הוסר", f.label); }
      })),
      has: s.clientFields.filter(f => f.group === g).length > 0
    }));

    const q = s.query.trim();
    const hits = [];
    if (q) {
      reqs.filter(r => (r.id + r.invoice + r.supplier).toLowerCase().includes(q.toLowerCase())).slice(0, 4)
        .forEach(r => hits.push({ kind: "תשלום", title: r.supplier + " · חשבונית " + r.invoice, meta: r.id, open: this.openRequest(r.id) }));
      sups.filter(x => (x.name + x.id + x.legal).toLowerCase().includes(q.toLowerCase())).slice(0, 3)
        .forEach(x => hits.push({ kind: "ספק", title: x.name, meta: x.id, open: this.openSupplier(x.id) }));
    }

    return {
      ...this.partnerVals(metrics, mv, seeProfit, cl0),
      uiMode: s.advanced ? "advanced" : "simple",
      toggleAdvanced: () => { const v = !s.advanced; try { localStorage.setItem("payrail-adv", v ? "1" : "0"); } catch (e) {} this.setState({ advanced: v }); this.showToast(v ? "מצב מתקדם" : "מצב פשוט", v ? "מוצגים גרפים, תחזיות ועמודות נוספות" : "מוצג רק מה שנדרש לעבודה היומית"); },
      advTrack: "position:relative;width:34px;height:20px;border-radius:999px;flex:none;transition:background .15s ease;background:" + (s.advanced ? "var(--brand-solid)" : "var(--fill-2)"),
      advKnob: "position:absolute;top:3px;" + (s.advanced ? "left:3px" : "right:3px") + ";width:14px;height:14px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
      atDashboard: s.screen === "dashboard",
      atSuppliers: s.screen === "suppliers" || s.screen === "supplier",
      atPayments: s.screen === "payments" || s.screen === "request",
      atApprovals: s.screen === "approvals",
      atFinance: s.screen === "finance" || s.screen === "batch",
      atExceptions: s.screen === "exceptions",
      atContracts: s.screen === "contracts",
      atDocuments: s.screen === "documents",
      atAnalytics: s.screen === "analytics",
      atCalendar: s.screen === "calendar",
      atReports: s.screen === "reports",
      atSettings: s.screen.indexOf("settings") === 0,
      atPlaceholder: ["onboard", "ads", "dashboard", "suppliers", "supplier", "payments", "request", "approvals", "finance", "batch", "exceptions", "invite", "contracts", "receipts", "supplierUpload", "clients", "client", "settings", "budget", "documents", "analytics", "calendar", "reports", "notifications", "portal", "forecast", "partners"].indexOf(s.screen) < 0 && !(s.screen === "clients" || s.screen === "client" || s.screen === "receipts" || s.screen === "finance" || s.screen === "batch" || s.screen === "approvals"),
      atReceipts: s.screen === "receipts" && this.lvl("receipts") !== "none",
      atClientsNav: s.screen === "clients" || s.screen === "client",
      atClients: s.screen === "clients" && this.lvl("clients") !== "none",
      atClient: s.screen === "client" && this.lvl("clients") !== "none",
      atDenied: (s.screen === "clients" || s.screen === "client") && this.lvl("clients") === "none"
        || s.screen === "receipts" && this.lvl("receipts") === "none"
        || (s.screen === "finance" || s.screen === "batch") && this.lvl("finance") === "none"
        || s.screen === "approvals" && this.lvl("approvals") === "none"
        || s.screen === "partners" && this.lvl("partners") === "none",
      deniedScreen: ({ clients: "לקוחות ורווחיות", client: "תיק לקוח", receipts: "קבלות אחרי תשלום", finance: "ביצוע תשלומים", batch: "מרוכז תשלומים", approvals: "האישורים שלי", partners: "שיתופי פעולה" })[s.screen] || "המסך",
      deniedRole: (this.roleDefs().find(r => r.id === s.viewAs) || {}).he,
      backToAdmin: () => this.setState({ viewAs: "admin" }),

      roleRows: this.roleDefs().map(r => ({
        id: r.id, label: r.label, he: r.he,
        active: s.viewAs === r.id,
        style: "display:flex;align-items:center;gap:8px;width:100%;padding:9px 11px;border-radius:var(--r-s);cursor:pointer;text-align:right;font-size:12.5px;border:1px solid " + (s.viewAs === r.id ? "var(--brand-200)" : "transparent") + ";background:" + (s.viewAs === r.id ? "var(--brand-50)" : "transparent") + ";color:" + (s.viewAs === r.id ? "var(--brand-800)" : "var(--ink-2)"),
        pick: () => this.setState({ viewAs: r.id })
      })),
      permScreens: this.screenDefs().map(sc => ({
        label: sc.label,
        cells: this.roleDefs().map(r => {
          const v = this.lvl(sc.id, r.id);
          const tone = v === "full" ? "ok" : v === "read" ? "info" : "neutral";
          return {
            label: v === "full" ? "מלא" : v === "read" ? "צפייה" : "מוסתר",
            style: "cursor:pointer;border:0;padding:4px 10px;border-radius:999px;font-size:11.5px;background:" + TONE[tone][0] + ";color:" + TONE[tone][1],
            cycle: this.cyclePerm(r.id, sc.id)
          };
        })
      })),
      permRoleHeads: this.roleDefs().map(r => ({ label: r.label, he: r.he })),
      sensRows: [
        { key: "bank", label: "פרטי חשבון בנק של ספק" },
        { key: "profit", label: "רווחיות לקוח והכנסות" },
        { key: "tax", label: "מסמכי מס וניכוי במקור" },
        { key: "audit", label: "Audit Log מלא" }
      ].map(row => ({
        label: row.label,
        cells: this.roleDefs().map(r => {
          const on = (s.sens[r.id] || {})[row.key];
          return {
            style: "cursor:pointer;border:0;width:38px;height:22px;border-radius:999px;position:relative;background:" + (on ? "var(--brand-solid)" : "var(--fill-2)"),
            knobStyle: "position:absolute;top:3px;" + (on ? "left:3px" : "right:3px") + ";width:16px;height:16px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
            toggle: this.toggleSens(r.id, row.key)
          };
        })
      })),
      viewAsLabel: (this.roleDefs().find(r => r.id === s.viewAs) || {}).he,
      isImpersonating: s.viewAs !== "admin",
      savePerms: () => this.showToast("ההרשאות נשמרו", "השינוי חל מיד על כל המשתמשים בתפקיד"),

      inOut: (() => {
        const rows = this.monthIds(s.budgetMonth).map(id => this.effRow(s.budgetMonth, id));
        const app = rows.reduce((a, b) => a + b.approved, 0);
        const sp = rows.reduce((a, b) => a + b.spent, 0);
        return {
          media: mv(NIS(sp)), mediaApproved: mv(NIS(app)),
          mediaPct: app ? Math.round((sp / app) * 100) + "%" : "0%",
          mediaBar: "height:100%;width:" + (app ? Math.min(100, Math.round((sp / app) * 100)) : 0) + "%;border-radius:3px;background:var(--brand)",
          month: s.budgetMonth
        };
      })(),
      atBudgetNav: s.screen === "budget",
      atBudget: s.screen === "budget" && ["admin", "finmgr"].indexOf(s.viewAs) >= 0,
      atBudgetLocked: s.screen === "budget" && ["admin", "finmgr"].indexOf(s.viewAs) < 0,
      navShow: (() => {
        const v = k => this.lvl(k) !== "none";
        const o = {}; ["partners","dashboard","approvals","suppliers","contracts","documents","payments","finance","receipts","exceptions","clients","ads","forecast","analytics","calendar","reports","settings"].forEach(k => { o[k] = v(k); });
        o.budget = ["admin", "finmgr"].indexOf(s.viewAs) >= 0;
        o.gSup = o.suppliers || o.contracts || o.documents; o.gPay = o.payments || o.finance || o.receipts || o.exceptions;
        o.gCl = o.clients || o.partners || o.budget || o.ads; o.gPlan = o.forecast || o.analytics || o.calendar || o.reports;
        return o;
      })(),
      goBudget: this.go("budget"),
      goAds: this.go("ads"),
      atAds: s.screen === "ads" && this.lvl("ads") !== "none",
      atAdsNav: s.screen === "ads",
      ads: (() => {
        const on = p => s.adConns[p].on;
        const vis = s.campaigns.filter(x => on(x.plat));
        const un = vis.filter(x => !x.client);
        const tot = vis.reduce((a, b) => a + b.spend, 0), unT = un.reduce((a, b) => a + b.spend, 0);
        const cname = id => (s.clients.find(c => c.id === id) || {}).name || "—";
        const opts = [{ id: "", name: "— לא משויך —" }].concat(s.clients.map(c => ({ id: c.id, name: c.name })));
        const rows = vis.filter(x => s.adFilter === "all" || (s.adFilter === "un" ? !x.client : x.plat === s.adFilter));
        const plat = (p, label) => {
          const c = s.adConns[p];
          return {
            label, name: c.name, id: c.id, accts: c.accts + " חשבונות מודעות", synced: "סנכרון אחרון " + c.synced + " · אוטומטי כל יום",
            on: c.on, off: !c.on,
            n: String(s.campaigns.filter(x => x.plat === p).length),
            spend: NIS(s.campaigns.filter(x => x.plat === p).reduce((a, b) => a + b.spend, 0)),
            toggle: () => { this.setState({ adConns: { ...s.adConns, [p]: { ...c, on: !c.on, synced: !c.on ? "עכשיו" : c.synced } } }); this.showToast(c.on ? label + " נותק" : label + " חובר", c.on ? "קמפיינים מהפלטפורמה לא ייספרו, הניצול יחזור להזנה ידנית" : "הקמפיינים נמשכו ושויכו לפי הכללים"); },
            sync: () => { this.setState({ adConns: { ...s.adConns, [p]: { ...c, synced: "עכשיו" } }, campaigns: s.campaigns.map(x => x.plat !== p || !x.live ? x : { ...x, spend: x.spend + Math.round(x.spend * 0.012) }) }); this.showToast(label + " סונכרן", "ההוצאה עודכנה בכל הקמפיינים הפעילים ובתקציבי המדיה"); }
          };
        };
        return {
          meta: plat("meta", "Meta Ads"), google: plat("google", "Google Ads"),
          total: NIS(tot), assigned: NIS(tot - unT), unT: NIS(unT), unN: String(un.length), hasUn: un.length > 0,
          nCamp: String(vis.length), nClients: String(new Set(vis.filter(x => x.client).map(x => x.client)).size),
          filters: [{ id: "all", l: "הכל" }, { id: "un", l: "לא משויכים" }, { id: "meta", l: "Meta" }, { id: "google", l: "Google" }].map(t => ({
            label: t.l, style: "padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (s.adFilter === t.id ? "var(--brand-700)" : "var(--line)") + ";background:" + (s.adFilter === t.id ? "var(--brand-700)" : "var(--surface)") + ";color:" + (s.adFilter === t.id ? "var(--on-brand)" : "var(--ink-2)"),
            pick: () => this.setState({ adFilter: t.id })
          })),
          showUn: () => this.setState({ adFilter: "un" }),
          rows: rows.map(x => ({
            name: x.name, acct: x.acct, spend: NIS(x.spend),
            platLabel: x.plat === "meta" ? "Meta" : "Google",
            platStyle: "display:inline-grid;place-items:center;width:26px;height:26px;border-radius:7px;font-size:11px;font-weight:700;flex:none;background:" + (x.plat === "meta" ? "var(--brand-100)" : "var(--ok-bg)") + ";color:" + (x.plat === "meta" ? "var(--brand-800)" : "var(--ok-ink)"),
            platLetter: x.plat === "meta" ? "M" : "G",
            client: x.client, opts: opts.map(o => ({ ...o, sel: o.id === x.client })),
            assign: e => this.assignCampaign(x.id, e.target.value),
            howLabel: x.how === "rule" ? "כלל אוטומטי" : x.how === "manual" ? "שיוך ידני" : "ממתין לשיוך",
            howStyle: this.pill(x.how === "rule" ? "ok" : x.how === "manual" ? "neutral" : "warn"),
            liveLabel: x.live ? "פעיל" : "מושהה", liveInk: "font-size:11.5px;color:" + (x.live ? "var(--ok-ink)" : "var(--ink-3)"),
            rowStyle: x.client ? "" : "background:var(--warn-bg)"
          })),
          rules: s.adRules.map((r, i) => ({ prefix: r.prefix, client: cname(r.client), n: String(s.campaigns.filter(x => x.client === r.client && x.how === "rule").length), del: () => { this.setState({ adRules: s.adRules.filter((_, j) => j !== i) }); this.showToast("הכלל הוסר", "קמפיינים ששויכו כבר נשארים משויכים"); } })),
          newPrefix: s.adNewRule.prefix, onPrefix: e => this.setState({ adNewRule: { ...s.adNewRule, prefix: e.target.value } }),
          newClient: s.adNewRule.client, onClient: e => this.setState({ adNewRule: { ...s.adNewRule, client: e.target.value } }),
          clientOpts: s.clients.map(c => ({ id: c.id, name: c.name, sel: c.id === s.adNewRule.client })),
          addRule: () => this.addAdRule()
        };
      })(),
      budgetAccess: s.budgetAccess,
      budgetMonths: ["ספטמבר 2026", "אוגוסט 2026", "יולי 2026"].map(m => {
        const on = s.budgetMonth === m;
        const exists = !!s.budgets[m];
        return {
          label: m, exists, missing: !exists,
          style: "display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "var(--on-brand)" : "var(--ink-2)"),
          pick: this.openBudgetMonth(m)
        };
      }),
      budgetMonth: s.budgetMonth,
      budgetRows: this.monthIds(s.budgetMonth).map(id => {
        const c = s.clients.find(x => x.id === id) || { name: id, vals: {}, owner: "—" };
        const row = this.effRow(s.budgetMonth, id);
        const lg = ((s.budgetLog[s.budgetMonth] || {})[id] || [])[0];
        const defined = this.mediaBudget(c);
        const pct = row.approved ? Math.round((row.spent / row.approved) * 100) : 0;
        const rest = row.approved - row.spent;
        const tone = pct > 100 ? "bad" : pct < 70 ? "warn" : "ok";
        const dealPct = parseInt(String(c.vals.dealPct || "0").replace(/[^0-9]/g, ""), 10) || 0;
        return {
          id, name: c.name, owner: c.owner,
          defined: NIS(defined), approved: NIS(row.approved), spentRaw: String(row.spent),
          spent: NIS(row.spent), pct: pct + "%", rest: NIS(rest),
          fee: NIS(Math.round(row.spent * dealPct / 100)),
          statusLabel: pct > 100 ? "חריגה מהתקציב" : pct < 70 ? "ניצול חלקי" : "תקין",
          statusStyle: this.pill(tone),
          barStyle: "height:100%;width:" + Math.min(100, pct) + "%;border-radius:3px;background:" + (tone === "bad" ? "var(--bad)" : tone === "warn" ? "var(--warn)" : "var(--ok)"),
          restInk: rest < 0 ? "color:var(--bad-ink)" : "color:var(--ink-2)",
          checked: s.budgetSel.indexOf(id) >= 0,
          toggle: this.toggle("budgetSel", id),
          onSpent: e => this.setSpent(id, e.target.value),
          spentLocked: row.auto, spentOpen: !row.auto, spentSrc: row.src,
          srcStyle: "display:block;font-size:10.5px;margin-top:3px;color:" + (row.auto ? "var(--ok-ink)" : row.spent ? "var(--ink-3)" : "var(--warn-ink)"),
          approvedNote: lg ? "עודכן ע״י " + lg.by + " · " + lg.at.split(",")[0] : "מהתיק · בפתיחת החודש",
          approvedChanged: !!lg,
          open: () => this.setState({ screen: "client", clientId: id, clientTab: "payments" })
        };
      }),
      budgetEmpty: !s.budgets[s.budgetMonth],
      budgetTotals: (() => {
        const rows = Object.keys(s.budgets[s.budgetMonth] || {}).map(id => s.budgets[s.budgetMonth][id]);
        const app = rows.reduce((a, b) => a + b.approved, 0);
        const sp = rows.reduce((a, b) => a + b.spent, 0);
        const over = this.monthIds(s.budgetMonth).filter(id => {
          const r = this.effRow(s.budgetMonth, id);
          return r.approved && r.spent > r.approved;
        }).length;
        const under = this.monthIds(s.budgetMonth).filter(id => {
          const r = this.effRow(s.budgetMonth, id);
          return r.approved && (r.spent / r.approved) < 0.7;
        }).length;
        return {
          approved: NIS(app), spent: NIS(sp), rest: NIS(app - sp),
          pct: app ? Math.round((sp / app) * 100) + "%" : "0%",
          over: String(over), under: String(under), n: String(rows.length)
        };
      })(),
      budgetClose: (() => {
        const m = s.budgetMonth, ids = this.monthIds(m);
        const rs = ids.map(id => this.effRow(m, id));
        const pending = rs.filter(r => !r.auto && !r.spent).length;
        const cl = s.budgetClosed[m];
        return {
          auto: String(rs.filter(r => r.auto).length), pm: String(Object.keys(s.budgetLog[m] || {}).filter(id => ids.indexOf(id) >= 0).length),
          manual: String(rs.filter(r => !r.auto && r.spent).length), pending: String(pending),
          hasPending: pending > 0, closed: !!cl, open: !cl,
          closedLabel: cl ? "נסגר ע״י " + cl.by + " · " + cl.at : "",
          close: () => this.closeMonth()
        };
      })(),
      budgetSelCount: s.budgetSel.length, budgetHasSel: s.budgetSel.length > 0,
      budgetClearSel: () => this.setState({ budgetSel: [] }),
      bulkValue: s.bulkValue,
      onBulkValue: e => this.setState({ bulkValue: e.target.value }),
      bulkPct: s.bulkMode === "pct", bulkAmt: s.bulkMode === "amount",
      setBulkPct: () => this.setState({ bulkMode: "pct" }),
      setBulkAmt: () => this.setState({ bulkMode: "amount" }),
      bulkFill: () => this.bulkFill(),
      importPlatform: () => this.importPlatform(),
      budgetExport: () => this.showToast("ייצוא ניצול תקציב", s.budgetMonth + " · Excel עם פילוח לפי לקוח ופלטפורמה"),

      atDocuments2: s.screen === "documents",
      atAnalytics2: s.screen === "analytics",
      atCalendar2: s.screen === "calendar",
      atReports2: s.screen === "reports",
      atNotifications2: s.screen === "notifications",

      docViews: [
        { id: "all", label: "כל האישורים" }, { id: "bad", label: "פג או חסר" },
        { id: "warn", label: "פוג בתוך " + s.docRules.lead + " יום" },
        { id: "due", label: "פוג · יש עבודה פתוחה" }, { id: "ok", label: "בתוקף" }
      ].map(v => {
        const on = s.docView === v.id;
        const n = docsAll.filter(d => v.id === "all" || (v.id === "due" ? (d.expiring && d.eligible) : d.state === v.id)).length;
        return {
          label: v.label, n,
          style: "display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "var(--on-brand)" : "var(--ink-2)"),
          pick: () => this.setState({ docView: v.id })
        };
      }),
      docRows: docsAll.filter(d => s.docView === "all" || (s.docView === "due" ? (d.expiring && d.eligible) : d.state === s.docView)),
      docKpis: [
        { label: "פוג בתוך " + s.docRules.lead + " יום", value: String(docsAll.filter(d => d.expiring).length), tone: "warn", sub: "מתוכם " + docsAll.filter(d => d.expiring && d.eligible).length + " עם עבודה פתוחה" },
        { label: "פג או חסר", value: String(docsAll.filter(d => d.state === "bad").length), tone: "bad", sub: "חוסם תשלום לספק" },
        { label: "בתוקף", value: String(docsAll.filter(d => d.state === "ok").length), tone: "ok", sub: "אין חסימת תשלום" },
        { label: "לא הוגשו · רשות", value: String(docsAll.filter(d => d.state === "neutral").length), tone: "neutral", sub: "אינם חוסמים" }
      ].map(k => ({ ...k, pillStyle: this.pill(k.tone) })),
      docLeadOpts: [14, 30, 60].map(n => ({
        label: n + " יום",
        style: "padding:6px 11px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (s.docRules.lead === n ? "var(--brand-700)" : "var(--line)") + ";background:" + (s.docRules.lead === n ? "var(--brand-700)" : "var(--surface)") + ";color:" + (s.docRules.lead === n ? "var(--on-brand)" : "var(--ink-2)"),
        pick: () => this.setState({ docRules: { ...s.docRules, lead: n } })
      })),
      docRuleToggles: [
        { key: "workOnly", label: "רק ספקים פעילים עם עבודה פתוחה", note: "ספק פעיל בלי לקוח מקושר, תקציב פתוח או דרישה פתוחה — לא מקבל התראה", on: s.docRules.workOnly },
        { key: "notifyOwner", label: "עדכון גם ל־Owner הפנימי", note: "מנהל הספקים מקבל סיכום לפני שהמסמך פג", on: s.docRules.notifyOwner }
      ].map(t => ({
        label: t.label, note: t.note,
        style: "cursor:pointer;border:0;width:40px;height:23px;border-radius:999px;position:relative;flex:none;background:" + (t.on ? "var(--brand-solid)" : "var(--fill-2)"),
        knobStyle: "position:absolute;top:3px;" + (t.on ? "left:3px" : "right:3px") + ";width:17px;height:17px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
        toggle: () => this.setState({ docRules: { ...s.docRules, [t.key]: !s.docRules[t.key] } })
      })),
      docScanRun: () => {
        const targets = Array.from(new Set(docsAll.filter(d => d.expiring && d.eligible).map(d => d.supId)));
        this.setState({ docNotices: Array.from(new Set(s.docNotices.concat(targets))) });
        this.showToast("בדיקת תוקף הורצה", targets.length + " ספקים עם עבודה פתוחה קיבלו התראה · ספקים ללא עבודה פתוחה לא נכללו");
      },
      docScanNote: docsAll.filter(d => d.expiring && !d.eligible).length + " מסמכים פוגים אצל ספקים בלי עבודה פתוחה — מסומנים אך לא נשלחת אליהם התראה",

      anaModes: [
        { id: "cat", label: "לפי קטגוריה" }, { id: "dept", label: "לפי מחלקה" },
        { id: "sup", label: "לפי ספק" }, { id: "cur", label: "לפי מטבע" }
      ].map(m => ({
        label: m.label,
        style: "padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (s.anaMode === m.id ? "var(--brand-700)" : "var(--line)") + ";background:" + (s.anaMode === m.id ? "var(--brand-700)" : "var(--surface)") + ";color:" + (s.anaMode === m.id ? "var(--on-brand)" : "var(--ink-2)"),
        pick: () => this.setState({ anaMode: m.id })
      })),
      anaRows: (() => {
        const key = s.anaMode === "cat" ? (r => (sups.find(x => x.id === r.sup) || {}).cat || "אחר")
          : s.anaMode === "dept" ? (r => r.dept)
            : s.anaMode === "sup" ? (r => r.supplier)
              : (r => r.cur === "USD" ? "USD · חו״ל" : "ILS · מקומי");
        const agg = {};
        reqs.forEach(r => { const k = key(r); agg[k] = (agg[k] || 0) + (r.cur === "USD" ? Math.round(r.amount * 3.67) : r.amount); });
        const total = Object.keys(agg).reduce((a, k) => a + agg[k], 0) || 1;
        return Object.keys(agg).sort((a, b) => agg[b] - agg[a]).map(k => ({
          label: k, value: NIS(agg[k]), pct: Math.round((agg[k] / total) * 100) + "%",
          barStyle: "height:8px;border-radius:4px;background:var(--brand);width:" + Math.round((agg[k] / total) * 100) + "%"
        }));
      })(),
      anaStats: [
        { label: "סה״כ דרישות", value: String(reqs.length), sub: "12 ספקים · 6 מחלקות" },
        { label: "סכום ממוצע", value: NIS(Math.round(reqs.reduce((a, b) => a + (b.cur === "USD" ? b.amount * 3.67 : b.amount), 0) / reqs.length)), sub: "לדרישה" },
        { label: "זמן אישור ממוצע", value: "2.1 ימים", sub: "יעד 2 ימים" },
        { label: "מהגשה לתשלום", value: "9.4 ימים", sub: "+1.2 מול אוגוסט" }
      ],
      anaTop: sups.slice().sort((a, b) => b.paid - a.paid).slice(0, 5).map((x, i) => ({
        rank: String(i + 1), name: x.name, cat: x.cat,
        paid: x.cur === "USD" ? USD(x.paid) : NIS(x.paid), invoices: String(x.invoices),
        open: this.openSupplier(x.id)
      })),
      anaExceptions: [
        { label: "חשבונית כפולה", n: "1", pct: "17%" }, { label: "שינוי חשבון בנק", n: "1", pct: "17%" },
        { label: "מסמך פג תוקף", n: "1", pct: "17%" }, { label: "פער סכום", n: "1", pct: "17%" },
        { label: "תשלום באיחור", n: "1", pct: "17%" }, { label: "חוזה פג תוקף", n: "1", pct: "17%" }
      ],

      calMonth: "ספטמבר 2026",
      calCells: (() => {
        const pays = { 5: [["גרין קייטרינג", 9350, "ok"]], 10: [["שגב ושותפים", 42000, "late"]], 15: [["אורבן מדיה", 28400, "ok"], ["יעל ברקוביץ׳", 18000, "ok"], ["טכנופלו", 61200, "next"]], 20: [["Northwind", 31562, "next"]], 30: [["נכסי רמת החייל", 96000, "ok"]] };
        const cells = [];
        for (let i = 0; i < 2; i++) cells.push({ blank: true, day: "", items: [], style: "min-height:74px;border-radius:var(--r-s);background:transparent" });
        for (let d = 1; d <= 30; d++) {
          const items = (pays[d] || []).map(p => ({
            label: p[0], amount: NIS(p[1]),
            style: "display:block;font-size:10.5px;border-radius:5px;padding:2px 5px;margin-top:3px;background:" + (p[2] === "late" ? "var(--bad-bg)" : p[2] === "next" ? "var(--fill-2)" : "var(--brand-50)") + ";color:" + (p[2] === "late" ? "var(--bad-ink)" : "var(--ink-2)")
          }));
          const isToday = d === 17;
          cells.push({
            blank: false, day: String(d), items,
            style: "min-height:74px;border-radius:var(--r-s);padding:6px;background:" + (isToday ? "var(--brand-50)" : "var(--surface)") + ";border:1px solid " + (isToday ? "var(--brand-200)" : "var(--line)")
          });
        }
        return cells;
      })(),
      calDays: ["א", "ב", "ג", "ד", "ה", "ו", "ש"],
      calWeek: [
        { when: "15 בספטמבר", label: "אורבן מדיה · טכנופלו · יעל ברקוביץ׳", amount: "₪107,600", tone: "info" },
        { when: "20 בספטמבר", label: "Northwind Analytics · העברת חו״ל", amount: "$8,600", tone: "neutral" },
        { when: "30 בספטמבר", label: "נכסי רמת החייל · שכירות", amount: "₪96,000", tone: "info" },
        { when: "באיחור · 10 בספטמבר", label: "משרד עו״ד שגב ושותפים", amount: "₪42,000", tone: "bad" }
      ].map(x => ({ ...x, pillStyle: this.pill(x.tone) })),
      calTotals: { month: "₪486,900", paid: "₪862,500", open: "₪187,400" },

      repType: s.repType, repRange: s.repRange,
      setRepType: e => this.setState({ repType: e.target.value }),
      setRepRange: e => this.setState({ repRange: e.target.value }),
      repRun: () => this.showToast("הדוח הופק", s.repType + " · " + s.repRange + " · " + reqs.length + " שורות"),
      repExport: fmtName => () => this.showToast("ייצוא " + fmtName, s.repType + " · " + s.repRange),
      repExportCsv: () => this.showToast("ייצוא CSV", s.repType + " · " + s.repRange),
      repExportXls: () => this.showToast("ייצוא Excel", s.repType + " · " + s.repRange),
      repExportPdf: () => this.showToast("ייצוא PDF", s.repType + " · " + s.repRange),
      repSaved: [
        { name: "תשלומים שמחכים לי", note: "דרישות בסטטוס אישור · כל המחלקות", who: "דנה לוי" },
        { name: "מעל ₪20K החודש", note: "דרישות מעל 20,000 ₪ · ספטמבר", who: "דנה לוי" },
        { name: "ספקי שיווק · רבעון", note: "קטגוריה שיווק ופרסום · Q3", who: "מיכל ברנע" },
        { name: "מסמכים חסרים", note: "ספקים עם מסמך פג או חסר", who: "אורי כהן" }
      ].map(r => ({ ...r, run: () => this.showToast("דוח שמור הופק", r.name) })),
      repCols: (() => {
        const t = s.repType;
        if (t === "חשבוניות מס וקבלות") return [{ label: "ספק", w: "min-width:170px" }, { label: "תשלום", w: "width:150px" }, { label: "מסמך", w: "width:130px" }, { label: "חודש חיוב", w: "width:110px" }, { label: "סטטוס", w: "width:110px" }];
        if (t === "מסמכים ותוקף") return [{ label: "ספק", w: "min-width:170px" }, { label: "מסמך", w: "min-width:180px" }, { label: "נדרש", w: "width:80px" }, { label: "בתוקף עד", w: "width:130px" }, { label: "סטטוס", w: "width:120px" }];
        if (t === "רווחיות לקוחות") return [{ label: "לקוח", w: "min-width:170px" }, { label: "הכנסה", w: "width:120px" }, { label: "עלות ספקים", w: "width:120px" }, { label: "רווח", w: "width:120px" }, { label: "שיעור", w: "width:100px" }];
        if (t === "ניצול תקציב מדיה") return [{ label: "לקוח", w: "min-width:170px" }, { label: "חודש", w: "width:120px" }, { label: "מאושר", w: "width:120px" }, { label: "נוצל", w: "width:120px" }, { label: "ניצול", w: "width:100px" }];
        if (t === "זמני אישור ו־SLA") return [{ label: "שלב", w: "min-width:200px" }, { label: "ממוצע", w: "width:120px" }, { label: "מגמה", w: "width:120px" }, { label: "יעד", w: "width:120px" }, { label: "מצב", w: "width:110px" }];
        return [{ label: "מזהה", w: "width:150px" }, { label: "ספק", w: "min-width:170px" }, { label: "חודש", w: "width:108px" }, { label: "סכום", w: "width:110px" }, { label: "סטטוס", w: "width:130px" }];
      })(),
      repPreview: (() => {
        const t = s.repType;
        const txt = "font-size:12.5px";
        const num = "font-family:'Barlow Condensed',sans-serif;font-size:16px;direction:ltr;text-align:right;font-variant-numeric:tabular-nums";
        const dim = "font-size:11.5px;color:var(--ink-3);direction:ltr;text-align:right";
        if (t === "חשבוניות מס וקבלות") {
          return s.receipts.slice(0, 6).map(x => ({
            cells: [{ v: x.sup, style: txt }, { v: x.payId, style: dim }, { v: x.docNo || "—", style: txt }, { v: x.month, style: txt }],
            hasPill: true, pillLabel: x.status === "received" ? "התקבלה" : "חסרה", pillStyle: this.pill(x.status === "received" ? "ok" : "warn")
          }));
        }
        if (t === "מסמכים ותוקף") {
          return docsAll.filter(d => d.state !== "ok").slice(0, 6).map(d => ({
            cells: [{ v: d.sup, style: txt }, { v: d.name, style: txt }, { v: d.type, style: dim }, { v: d.until, style: txt }],
            hasPill: true, pillLabel: d.stateLabel, pillStyle: d.pillStyle
          }));
        }
        if (t === "רווחיות לקוחות") {
          return clRows.slice(0, 6).map(c => ({
            cells: [{ v: c.name, style: txt }, { v: c.revenue, style: num }, { v: c.cost, style: num }, { v: c.margin, style: num }],
            hasPill: true, pillLabel: c.marginPct, pillStyle: c.marginStyle
          }));
        }
        if (t === "ניצול תקציב מדיה") {
          return Object.keys(s.budgets[s.budgetMonth] || {}).slice(0, 6).map(id => {
            const c = s.clients.find(x => x.id === id) || { name: id };
            const r = s.budgets[s.budgetMonth][id];
            const pct = r.approved ? Math.round((r.spent / r.approved) * 100) : 0;
            return {
              cells: [{ v: c.name, style: txt }, { v: s.budgetMonth, style: txt }, { v: NIS(r.approved), style: num }, { v: NIS(r.spent), style: num }],
              hasPill: true, pillLabel: pct + "%", pillStyle: this.pill(pct > 100 ? "bad" : pct < 70 ? "warn" : "ok")
            };
          });
        }
        if (t === "זמני אישור ו־SLA") {
          return [
            { stage: "אישור מנהל מחלקה", avg: "1.8 ימים", trend: "−0.3", target: "2 ימים", tone: "ok", state: "בתוך היעד" },
            { stage: "אישור כספים", avg: "0.9 ימים", trend: "−0.1", target: "1 יום", tone: "ok", state: "בתוך היעד" },
            { stage: "מהגשה עד תשלום", avg: "9.4 ימים", trend: "+1.2", target: "7 ימים", tone: "warn", state: "מעל היעד" },
            { stage: "השלמת מסמכים מספק", avg: "4.1 ימים", trend: "+0.6", target: "3 ימים", tone: "warn", state: "מעל היעד" }
          ].map(x => ({
            cells: [{ v: x.stage, style: txt }, { v: x.avg, style: num }, { v: x.trend, style: dim }, { v: x.target, style: txt }],
            hasPill: true, pillLabel: x.state, pillStyle: this.pill(x.tone)
          }));
        }
        const list = t === "דרישות תשלום פתוחות" ? reqs.filter(r => r.status !== "paid") : reqs.filter(r => r.status === "paid" || r.status === "ready" || r.status === "scheduled");
        return (list.length ? list : reqs).slice(0, 6).map(r => {
          const m = this.statusMeta(r.status);
          return {
            cells: [{ v: r.id, style: dim }, { v: r.supplier, style: txt }, { v: r.month, style: txt }, { v: this.money(r), style: num }],
            hasPill: true, pillLabel: m[0], pillStyle: this.pill(m[1])
          };
        });
      })(),
      repTotal: (() => {
        const t = s.repType;
        if (t === "רווחיות לקוחות") return mv(NIS(s.clients.reduce((a, c) => a + metrics(c).margin, 0))) + " רווח";
        if (t === "ניצול תקציב מדיה") {
          const rows = Object.keys(s.budgets[s.budgetMonth] || {}).map(id => s.budgets[s.budgetMonth][id]);
          return NIS(rows.reduce((a, b) => a + b.spent, 0)) + " נוצל";
        }
        if (t === "חשבוניות מס וקבלות") return s.receipts.filter(x => x.status === "received").length + " מתוך " + s.receipts.length + " מסמכים";
        if (t === "מסמכים ותוקף") return docsAll.filter(d => d.state !== "ok").length + " דורשים טיפול";
        if (t === "זמני אישור ו־SLA") return "2 שלבים מעל היעד";
        const list = t === "דרישות תשלום פתוחות" ? reqs.filter(r => r.status !== "paid") : reqs;
        return NIS(list.reduce((a, b) => a + (b.cur === "USD" ? Math.round(b.amount * 3.67) : b.amount), 0));
      })(),
      repCount: (() => {
        const t = s.repType;
        if (t === "רווחיות לקוחות") return s.clients.length + " לקוחות";
        if (t === "ניצול תקציב מדיה") return Object.keys(s.budgets[s.budgetMonth] || {}).length + " לקוחות";
        if (t === "חשבוניות מס וקבלות") return s.receipts.length + " תשלומים";
        if (t === "מסמכים ותוקף") return docsAll.length + " מסמכים";
        if (t === "זמני אישור ו־SLA") return "4 שלבים";
        return reqs.length + " דרישות";
      })(),

      notifFilters: [
        { id: "all", label: "הכל" }, { id: "unread", label: "לא נקראו" }
      ].map(f => ({
        label: f.label,
        n: f.id === "all" ? s.notifs.length : s.notifs.filter(n => !n.read).length,
        style: "display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (s.notifFilter === f.id ? "var(--brand-700)" : "var(--line)") + ";background:" + (s.notifFilter === f.id ? "var(--brand-700)" : "var(--surface)") + ";color:" + (s.notifFilter === f.id ? "var(--on-brand)" : "var(--ink-2)"),
        pick: () => this.setState({ notifFilter: f.id })
      })),
      notifRows: s.notifs.filter(n => s.notifFilter === "all" || !n.read).map(n => {
        const tone = n.kind === "exception" || n.kind === "bank" || n.kind === "client" ? "bad" : n.kind === "approval" || n.kind === "doc" || n.kind === "budget" ? "warn" : "ok";
        return {
          title: n.title, body: n.body, when: n.when, unread: !n.read,
          iconBg: TONE[tone][0], iconInk: TONE[tone][2],
          dotStyle: "width:7px;height:7px;border-radius:50%;flex:none;background:" + (n.read ? "transparent" : "var(--brand)"),
          open: () => this.setState({ screen: n.screen, notifs: s.notifs.map(x => x.id === n.id ? { ...x, read: true } : x) })
        };
      }),
      notifUnread: String(s.notifs.filter(n => !n.read).length),
      notifHasUnread: s.notifs.filter(n => !n.read).length > 0,
      notifEmpty: s.notifs.filter(n => s.notifFilter === "all" || !n.read).length === 0,
      notifShowAll: () => this.setState({ notifFilter: "all" }),
      markAllRead: () => { this.setState({ notifs: s.notifs.map(n => ({ ...n, read: true })) }); this.showToast("סומן כנקרא", "כל ההתראות"); },
      notifPrefs: s.notifPrefs.map((p, i) => ({
        ev: p.ev,
        cells: [{ k: "mail", on: p.mail }, { k: "app", on: p.app }, { k: "slack", on: p.slack }].map(c => ({
          style: "cursor:pointer;border:0;width:36px;height:21px;border-radius:999px;position:relative;background:" + (c.on ? "var(--brand-solid)" : "var(--fill-2)"),
          knobStyle: "position:absolute;top:3px;" + (c.on ? "left:3px" : "right:3px") + ";width:15px;height:15px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
          toggle: () => this.setState({ notifPrefs: s.notifPrefs.map((x, j) => j !== i ? x : { ...x, [c.k]: !x[c.k] }) })
        }))
      })),

      atSettingsScreen: s.screen === "settings",
      setTabBudgetCtl: s.settingsTab === "budgetctl",
      settingsTabs: [{ id: "perms", label: "הרשאות ותפקידים" }, { id: "users", label: "משתמשים" }, { id: "api", label: "אינטגרציות ו־API" }, { id: "budgetctl", label: "בקרת תקציב ספקים" }].map(t => ({
        label: t.label,
        style: "border:0;background:transparent;cursor:pointer;padding:9px 14px;font-size:13px;border-bottom:2px solid " + (s.settingsTab === t.id ? "var(--brand-700)" : "transparent") + ";color:" + (s.settingsTab === t.id ? "var(--ink)" : "var(--ink-3)") + ";font-weight:" + (s.settingsTab === t.id ? "600" : "400"),
        pick: () => this.setState({ settingsTab: t.id })
      })),
      setTabPerms: s.settingsTab === "perms", setTabApi: s.settingsTab === "api",
      apiKey: "pk_live_ncd_8f21c4a9e77b",
      copyKey: () => this.showToast("המפתח הועתק", "יש לשמור אותו במאובטח — לא ניתן להציג אותו שוב"),
      apiCfg: s.apiCfg,
      apiToggle: {
        autoCreate: () => this.setState({ apiCfg: { ...s.apiCfg, autoCreate: !s.apiCfg.autoCreate } }),
        updateExisting: () => this.setState({ apiCfg: { ...s.apiCfg, updateExisting: !s.apiCfg.updateExisting } }),
        notify: () => this.setState({ apiCfg: { ...s.apiCfg, notify: !s.apiCfg.notify } })
      },
      apiSwitches: [
        { key: "autoCreate", label: "יצירת לקוח אוטומטית", note: "כל client.created במערכת החוץ פותח תיק לקוח", on: s.apiCfg.autoCreate },
        { key: "updateExisting", label: "עדכון לקוח קיים לפי ח.פ", note: "מונע כפילות כשהלקוח כבר קיים", on: s.apiCfg.updateExisting },
        { key: "notify", label: "התראה למנהל הלקוח", note: "מייל על כל לקוח שנקלט אוטומטית", on: s.apiCfg.notify }
      ].map(x => ({
        label: x.label, note: x.note,
        style: "cursor:pointer;border:0;width:40px;height:23px;border-radius:999px;position:relative;flex:none;background:" + (x.on ? "var(--brand-solid)" : "var(--fill-2)"),
        knobStyle: "position:absolute;top:3px;" + (x.on ? "left:3px" : "right:3px") + ";width:17px;height:17px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
        toggle: this.state.apiCfg[x.key] !== undefined ? (x.key === "autoCreate" ? () => this.setState({ apiCfg: { ...s.apiCfg, autoCreate: !s.apiCfg.autoCreate } }) : x.key === "updateExisting" ? () => this.setState({ apiCfg: { ...s.apiCfg, updateExisting: !s.apiCfg.updateExisting } }) : () => this.setState({ apiCfg: { ...s.apiCfg, notify: !s.apiCfg.notify } })) : () => {}
      })),
      apiMap: s.apiMap.map(m => ({ ext: m.ext, sys: (s.clientFields.find(f => f.key === m.sys) || { label: m.sys }).label })),
      apiLog: s.apiLog.map(l => ({ t: l.t, src: l.src, body: l.body, res: l.res, resStyle: this.pill(l.tone) })),
      apiTest: () => this.apiTest(),
      apiSources: [
        { name: "Cardcom", note: "סליקה · הו״ק, אשראי, ביט, העברה", state: "מחובר", tone: "ok", events: "charge.succeeded · charge.failed · refund" },
        { name: "CRM · HubSpot", note: "קליטת לקוחות חדשים", state: "מחובר", tone: "ok", events: "client.created · client.updated" },
        { name: "Google Ads", note: "MCC · הוצאה לפי קמפיין ← לקוח", state: s.adConns.google.on ? s.adConns.google.accts + " חשבונות · " + s.adConns.google.synced : "לא מחובר", tone: s.adConns.google.on ? "ok" : "neutral", events: "campaign.spend · daily" },
        { name: "Meta Ads", note: "Business Manager · הוצאה לפי קמפיין ← לקוח", state: s.adConns.meta.on ? s.adConns.meta.accts + " חשבונות · " + s.adConns.meta.synced : "לא מחובר", tone: s.adConns.meta.on ? "ok" : "neutral", events: "insights.spend · daily 08:00" },
        { name: "חשבשבת", note: "ייצוא חשבוניות ותשלומים", state: "ממתין להגדרה", tone: "warn", events: "invoice.export · payment.export" },
        { name: "Priority ERP", note: "סנכרון דו־כיווני", state: "לא מחובר", tone: "neutral", events: "—" }
      ].map(x => ({ ...x, stateStyle: this.pill(x.tone), connect: () => this.showToast(x.name, x.state === "מחובר" ? "מוגדר ופעיל · לוג קריאות זמין למטה" : "פתיחת אשף חיבור") })),
      webhooks: [
        { ev: "payment.paid", url: "https://crm.nordia.co.il/hooks/pay", ok: "99.8%" },
        { ev: "supplier.created", url: "https://crm.nordia.co.il/hooks/sup", ok: "100%" },
        { ev: "client.margin.alert", url: "https://slack.nordia.co.il/hooks/fin", ok: "97.2%" }
      ],
      goClients: this.go("clients"),
      clientCount: s.clients.length,
      clRows,
      clProfitHidden: !seeProfit,
      clTotals: {
        revenue: mv(NIS(s.clients.reduce((a, c) => a + metrics(c).revenue, 0))),
        cost: mv(NIS(s.clients.reduce((a, c) => a + metrics(c).cost, 0))),
        margin: mv(NIS(s.clients.reduce((a, c) => a + metrics(c).margin, 0))),
        loss: String(s.clients.filter(c => metrics(c).margin < 0).length),
        watch: String(s.clients.filter(c => { const m = metrics(c); return m.margin >= 0 && m.pct < 25; }).length)
      },
      cardcomSync: { last: "היום 09:41", count: String(s.cardcom.length), failed: String(s.cardcom.filter(x => x.status === "failed").length) },
      syncNow: () => this.showToast("סנכרון קארדקום הושלם", s.cardcom.length + " עסקאות נקלטו · 1 חיוב נדחה דורש טיפול"),
      newClient: () => {
        const id = "CL-" + (1060 + s.clients.length);
        const vals = {}; s.clientFields.forEach(f => { vals[f.key] = "—"; });
        this.setState({ clients: [{ id, name: "לקוח חדש", status: "active", owner: "דנה לוי", since: "נפתח היום", cardcom: "—", vals }].concat(s.clients), screen: "client", clientId: id, clientTab: "overview" });
        this.showToast("תיק לקוח נפתח", id + " · השלימו את השדות · אפשר גם לקלוט אוטומטית מה־API");
      },

      cl: {
        id: cl0.id, name: cl0.name, owner: cl0.owner, since: cl0.since, cardcom: cl0.cardcom,
        contact: cl0.vals.contact, phone: cl0.vals.phone, email: cl0.vals.email,
        initials: this.initials(cl0.name),
        revenue: mv(NIS(clm.revenue)), cost: mv(NIS(clm.cost)), margin: mv(NIS(clm.margin)), marginPct: mv(clm.pct + "%"),
        marginStyle: this.pill(seeProfit ? clm.tone : "neutral"),
        marginInk: clm.margin < 0 ? "font-family:'Barlow Condensed',sans-serif;font-size:27px;direction:ltr;text-align:right;color:var(--bad-ink)" : "font-family:'Barlow Condensed',sans-serif;font-size:27px;direction:ltr;text-align:right",
        statusLabel: this.clientStatusMeta(cl0.status)[0],
        statusStyle: this.pill(this.clientStatusMeta(cl0.status)[1]),
        back: this.go("clients")
      },
      clStatusOptions: [
        { id: "active", label: "פעיל" }, { id: "hold", label: "בהשהיה" }, { id: "inactive", label: "לא פעיל" }
      ].map(o => ({
        label: o.label,
        style: "padding:6px 13px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (cl0.status === o.id ? "var(--brand-700)" : "var(--line)") + ";background:" + (cl0.status === o.id ? "var(--brand-700)" : "var(--surface)") + ";color:" + (cl0.status === o.id ? "var(--on-brand)" : "var(--ink-2)"),
        pick: this.setClientStatus(cl0.id, o.id)
      })),
      clStatusLog: (s.clientStatusLog[cl0.id] || []).map(e => ({ label: e.label, at: e.at, by: e.by, pillStyle: this.pill(this.clientStatusMeta(e.status)[1]) })),
      mediaCard: (() => {
        const m = "ספטמבר 2026";
        const row = (s.budgets[m] || {})[cl0.id];
        const log = (s.budgetLog[m] || {})[cl0.id] || [];
        const ad0 = this.adSpend(cl0.id), mt = ad0.n > 0;
        const sp = mt ? ad0.spend : row ? row.spent : 0;
        const ap = row ? row.approved : this.mediaBudget(cl0);
        return {
          month: m, current: NIS(ap), base: cl0.vals.media || "—", spent: NIS(sp),
          spentSrc: mt ? "מקמפיינים · אוטומטי" : (row && row.spentBy ? "ידני · " + row.spentBy : "הקמפיינר יזין בסגירת החודש"),
          pct: ap ? Math.round(sp / ap * 100) + "%" : "—",
          log: log.map(e => ({ text: NIS(e.from) + " → " + NIS(e.to), meta: e.by + " · " + e.at + " · " + (e.scope === "onward" ? "מהחודש והלאה" : "לחודש זה בלבד"), note: e.note })),
          hasLog: log.length > 0,
          amount: s.mediaEdit.amount, onAmount: e => this.setState({ mediaEdit: { ...s.mediaEdit, amount: e.target.value } }),
          note: s.mediaEdit.note, onNote: e => this.setState({ mediaEdit: { ...s.mediaEdit, note: e.target.value } }),
          scopeMonth: s.mediaEdit.scope === "month", scopeOnward: s.mediaEdit.scope === "onward",
          setMonth: () => this.setState({ mediaEdit: { ...s.mediaEdit, scope: "month" } }),
          setOnward: () => this.setState({ mediaEdit: { ...s.mediaEdit, scope: "onward" } }),
          save: () => this.updateMedia(cl0.id)
        };
      })(),
      clStatusLogEmpty: (s.clientStatusLog[cl0.id] || []).length === 0,
      clLastChange: (s.clientStatusLog[cl0.id] || [])[0] ? "עודכן ל" + (s.clientStatusLog[cl0.id][0].label) + " · " + s.clientStatusLog[cl0.id][0].at + " · " + s.clientStatusLog[cl0.id][0].by : "לא שונה מאז יצירת הלקוח",
      clFlags: clm.flags.map(f => ({ text: f, style: this.pill(clm.tone) })),
      clHasFlags: clm.flags.length > 0,
      clFieldGroups,
      clSups, clSupsEmpty: clSups.length === 0,
      clCardcom: s.cardcom.filter(x => x.cl === cl0.id).map(x => ({
        date: x.date, amount: NIS(x.amount), method: x.method, ref: x.ref, doc: x.doc, note: x.note,
        statusLabel: x.status === "ok" ? "נגבה" : "נדחה",
        statusStyle: this.pill(x.status === "ok" ? "ok" : "bad"),
        methodStyle: this.pill("info")
      })),
      clCardcomEmpty: s.cardcom.filter(x => x.cl === cl0.id).length === 0,
      clThread: (s.clientThreads[cl0.id] || []).map((m, i) => ({
        who: m.who, role: m.role, when: m.when, text: m.text, initials: this.initials(m.who),
        rowStyle: m.mine ? "display:flex;gap:9px;flex-direction:row-reverse" : "display:flex;gap:9px",
        bubbleStyle: m.mine
          ? "max-width:78%;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:12px 4px 12px 12px;padding:10px 12px"
          : "max-width:78%;background:var(--fill);border:1px solid var(--line);border-radius:4px 12px 12px 12px;padding:10px 12px",
        avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1]
      })),
      clThreadEmpty: (s.clientThreads[cl0.id] || []).length === 0,
      threadInput: s.threadInput,
      onThreadInput: e => this.setState({ threadInput: e.target.value }),
      sendThread: () => {
        const t = s.threadInput.trim();
        if (!t) return;
        const cur = s.clientThreads[cl0.id] || [];
        this.setState({
          threadInput: "",
          clientThreads: { ...s.clientThreads, [cl0.id]: cur.concat([{ who: "דנה לוי", role: "הנהלת חשבונות", when: "עכשיו", text: t, mine: true }]) }
        });
      },
      clReminders: s.clientReminders.filter(x => x.cl === cl0.id).map((r, i) => ({
        when: r.when, label: r.label, amount: r.amount, who: r.who, kind: r.kind,
        kindStyle: this.pill(r.kind === "גבייה" ? "warn" : r.kind === "רווחיות" ? "bad" : "info"),
        done: r.done,
        boxStyle: "width:18px;height:18px;border-radius:6px;display:grid;place-items:center;flex:none;border:1px solid " + (r.done ? "var(--ok)" : "var(--line-2)") + ";background:" + (r.done ? "var(--ok-bg)" : "var(--surface)") + ";color:var(--ok)",
        toggle: () => this.setState({ clientReminders: s.clientReminders.map(x => x === r ? { ...x, done: !x.done } : x) })
      })),
      clRemindersEmpty: s.clientReminders.filter(x => x.cl === cl0.id).length === 0,
      addReminder: () => {
        this.setState({
          clientReminders: s.clientReminders.concat([{ cl: cl0.id, when: "01.11.2026", label: "תזכורת חדשה — לעדכן פרטים", amount: "—", who: "דנה לוי", kind: "חיוב עתידי", done: false }])
        });
        this.showToast("תזכורת נוספה", cl0.name + " · 01.11.2026 · ניתן לערוך את הפרטים");
      },
      clTabs: [
        { id: "overview", label: "סקירה ושדות" }, { id: "payments", label: "תקבולים · קארדקום" },
        { id: "suppliers", label: "ספקים ורווחיות" }, { id: "thread", label: "שיחה" }, { id: "reminders", label: "תזכורות" }
      ].map(t => ({
        label: t.label,
        style: "border:0;background:transparent;cursor:pointer;padding:9px 14px;font-size:13px;white-space:nowrap;border-bottom:2px solid " + (s.clientTab === t.id ? "var(--brand-700)" : "transparent") + ";color:" + (s.clientTab === t.id ? "var(--ink)" : "var(--ink-3)") + ";font-weight:" + (s.clientTab === t.id ? "600" : "400"),
        pick: () => this.setState({ clientTab: t.id })
      })),
      clTabOverview: s.clientTab === "overview", clTabPayments: s.clientTab === "payments",
      clTabSuppliers: s.clientTab === "suppliers", clTabThread: s.clientTab === "thread",
      clTabReminders: s.clientTab === "reminders",

      openFieldModal: () => this.setState({ fieldModal: true }),
      openLinkModal: () => this.setState({ linkModal: true }),
      fieldModal: {
        shown: s.fieldModal,
        close: () => this.setState({ fieldModal: false }),
        label: s.newField.label, type: s.newField.type, group: s.newField.group, value: s.newField.value,
        setLabel: e => this.setState({ newField: { ...s.newField, label: e.target.value } }),
        setType: e => this.setState({ newField: { ...s.newField, type: e.target.value } }),
        setGroup: e => this.setState({ newField: { ...s.newField, group: e.target.value } }),
        setValue: e => this.setState({ newField: { ...s.newField, value: e.target.value } }),
        catalog: s.fieldCatalog.filter(f => s.clientFields.every(x => x.key !== f.key)).map(f => ({
          label: f.label, type: f.type, group: f.group,
          add: () => {
            this.setState({
              clientFields: s.clientFields.concat([{ key: f.key, label: f.label, type: f.type, group: f.group, custom: true }]),
              clients: s.clients.map(c => c.id !== cl0.id ? c : { ...c, vals: { ...c.vals, [f.key]: f.value } }),
              fieldModal: false
            });
            this.showToast("השדה נוסף", f.label + " · זמין לכל הלקוחות");
          }
        })),
        save: () => {
          const lbl = s.newField.label.trim();
          if (!lbl) return;
          const key = "c" + Date.now();
          this.setState({
            clientFields: s.clientFields.concat([{ key, label: lbl, type: s.newField.type, group: s.newField.group, custom: true }]),
            clients: s.clients.map(c => c.id !== cl0.id ? c : { ...c, vals: { ...c.vals, [key]: s.newField.value || "—" } }),
            fieldModal: false, newField: { label: "", type: "currency", group: "מסחרי", value: "" }
          });
          this.showToast("השדה נוסף", lbl + " · " + s.newField.group);
        }
      },
      linkModal: {
        shown: s.linkModal,
        close: () => this.setState({ linkModal: false }),
        sup: s.newLink.sup, cost: s.newLink.cost, note: s.newLink.note,
        setSup: e => this.setState({ newLink: { ...s.newLink, sup: e.target.value } }),
        setCost: e => this.setState({ newLink: { ...s.newLink, cost: e.target.value } }),
        setNote: e => this.setState({ newLink: { ...s.newLink, note: e.target.value } }),
        options: sups.filter(x => x.status === "active").map(x => ({ value: x.id, label: x.name + " · " + x.cat })),
        save: () => {
          const cost = parseInt(String(s.newLink.cost).replace(/[^0-9]/g, ""), 10) || 0;
          const sp = sups.find(x => x.id === s.newLink.sup);
          this.setState({
            supBudgets: s.supBudgets.concat([{ sup: s.newLink.sup, cl: cl0.id, project: (s.newLink.note || "שירות") + " · " + cl0.name, month: "ספטמבר 2026", budget: cost, used: 0, status: "open" }]),
            linkModal: false
          });
          this.showToast("הספק קושר ללקוח", sp.name + " · " + NIS(cost) + " לחודש · מופיע גם בכרטיס הספק ובפורטל שלו");
        }
      },
      atSupplierUpload: s.screen === "supplierUpload",
      atOnboard: s.screen === "onboard",
      onbV: (() => {
        const o = s.onb, steps = this.onbSteps(), st = steps[o.step] || steps[0];
        const set = (k) => e => this.setState({ onb: { ...this.state.onb, err: "", v: { ...this.state.onb.v, [k]: e.target.value } } });
        const docs = ["אישור ניהול ספרים", "אישור ניכוי מס במקור", "תעודת התאגדות / עוסק", "אישור בעלות חשבון בנק"];
        const sp = s.suppliers.find(x => x.id === o.sup) || {};
        const validate = () => {
          if (st.f) { const miss = st.f.filter(x => x[2] && !String(o.v[x[0]] || "").trim()); if (miss.length) return "יש להשלים: " + miss.map(x => x[1]).join(", "); }
          if (o.step === 4 && docs.some(d => !o.docs[d])) return "יש להעלות את כל מסמכי החובה";
          if (o.step === 5 && !o.signed) return "יש לחתום על ההסכם כדי להמשיך";
          return "";
        };
        return {
          org: "נורדיה דיגיטל", supName: o.v.legalName || sp.name || "",
          stepNo: String(o.step + 1), total: String(steps.length), title: st.t,
          dots: steps.map((x, i) => ({ label: x.t, style: "flex:1;min-width:0;font-size:11px;text-align:center;padding-top:6px;border-top:2px solid " + (i <= o.step ? "var(--brand)" : "var(--line)") + ";color:" + (i === o.step ? "var(--ink)" : "var(--ink-3)") + ";overflow:hidden;text-overflow:ellipsis;white-space:nowrap" })),
          isFields: !!st.f, isDocs: o.step === 4, isAgree: o.step === 5, isReview: o.step === 6,
          fields: (st.f || []).map(x => ({ label: x[1] + (x[2] ? " *" : ""), value: o.v[x[0]] || "", on: set(x[0]), isSel: !!x[4], isText: !x[4], opts: (x[4] || []).map(v => ({ v, sel: v === o.v[x[0]] })), ltr: x[3] ? "direction:ltr;text-align:right" : "" })),
          docs: docs.map(d => ({ name: d, done: !!o.docs[d], todo: !o.docs[d], up: () => this.setState({ onb: { ...this.state.onb, err: "", docs: { ...this.state.onb.docs, [d]: true } } }) })),
          signed: o.signed, unsigned: !o.signed, sign: () => this.setState({ onb: { ...this.state.onb, err: "", signed: true } }),
          summary: [["שם העסק", o.v.legalName], ["ח.פ / ע.מ", o.v.regNo], ["סוג", o.v.type], ["איש קשר", o.v.contact], ["אימייל", o.v.email], ["תיק ניכויים", o.v.taxFile], ["בנק", (o.v.bank || "") + " · סניף " + (o.v.branch || "") + " · ****" + String(o.v.acct || "").slice(-3)], ["מסמכים", Object.keys(o.docs).length + " הועלו"], ["הסכם", o.signed ? "נחתם" : "—"]].map(x => ({ k: x[0], v: x[1] || "—" })),
          err: o.err, hasErr: !!o.err, done: o.done, notDone: !o.done, canBack: o.step > 0,
          nextLabel: o.step === steps.length - 1 ? "שליחה לאישור" : "המשך",
          back: () => this.setState({ onb: { ...o, step: Math.max(0, o.step - 1), err: "" } }),
          next: () => {
            const e = validate(); if (e) { this.setState({ onb: { ...o, err: e } }); return; }
            if (o.step < steps.length - 1) { this.setState({ onb: { ...o, step: o.step + 1, err: "" } }); return; }
            const v = o.v;
            this.setState({
              onb: { ...o, done: true },
              suppliers: s.suppliers.map(x => x.id !== o.sup ? x : { ...x, name: v.legalName || x.name, legal: (v.type === "חברה בע\"מ" ? "ח.פ " : "ע.מ ") + v.regNo, type: v.type, addr: v.addr, contact: v.contact, email: v.email, phone: v.phone, wh: v.wh, status: "review",
                bank: { bank: v.bank, branch: v.branch, acct: "****" + String(v.acct).slice(-3), holder: v.holder, state: "pending", since: "היום" }, healthNote: "השאלון הושלם · ממתין לאישור מנהל" })
            });
          },
          toAdmin: () => this.setState({ screen: "supplier", supId: o.sup, supTab: "overview" })
        };
      })(),
      goReceipts: this.go("receipts"),
      goSupplierUpload: () => this.setState({ screen: "supplierUpload", recDone: false, recError: "", query: "" }),

      recViews: [
        { id: "all", label: "הכל" }, { id: "missing", label: "חסרות קבלה" },
        { id: "received", label: "התקבלו" }
      ].map(v => {
        const on = s.recView === v.id;
        const n = v.id === "all" ? s.receipts.length : s.receipts.filter(x => x.status === v.id).length;
        return {
          label: v.label, n,
          style: "display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "var(--on-brand)" : "var(--ink-2)"),
          pick: () => this.setState({ recView: v.id })
        };
      }),
      recRows: s.receipts.filter(x => s.recView === "all" || x.status === s.recView).map(x => ({
        payId: x.payId, sup: x.sup, supNo: x.supNo, paid: x.paid, amount: x.amount, month: x.month,
        docNo: x.docNo || "—", docDate: x.docDate || "—", kind: x.kind,
        statusLabel: x.status === "received" ? "התקבלה" : "חסרה",
        statusStyle: this.pill(x.status === "received" ? "ok" : "warn"),
        received: x.status === "received", missing: x.status === "missing",
        sent: String(x.sent || 0), next: x.next || "—",
        escalated: (x.sent || 0) >= 3,
        remind: () => {
          this.setState({ receipts: s.receipts.map(y => y.payId !== x.payId ? y : { ...y, sent: (y.sent || 0) + 1, next: (y.sent || 0) + 1 >= 3 ? "הסלמה · חסימת תשלום הבא" : "בעוד 4 ימים" }) });
          this.showToast("תזכורת נשלחה ל" + x.sup, "קישור אישי להעלאת חשבונית מס/קבלה עבור " + x.payId);
        },
        openFile: () => this.showToast("פתיחת מסמך", x.docNo + " · " + x.sup)
      })),
      recMissing: s.receipts.filter(x => x.status === "missing").length,
      recReceived: s.receipts.filter(x => x.status === "received").length,
      recTotal: s.receipts.length,
      recCoverage: Math.round((s.receipts.filter(x => x.status === "received").length / s.receipts.length) * 100) + "%",
      recRemindAll: () => {
        const n = s.receipts.filter(x => x.status === "missing").length;
        this.setState({ receipts: s.receipts.map(y => y.status !== "missing" ? y : { ...y, sent: (y.sent || 0) + 1, next: (y.sent || 0) + 1 >= 3 ? "הסלמה · חסימת תשלום הבא" : "בעוד 4 ימים" }) });
        this.showToast("סבב תזכורות הורץ", n + " ספקים קיבלו מייל עם קישור אישי להעלאה");
      },
      recRules: [
        { key: "d3", label: "תזכורת 3 ימים אחרי התשלום", on: s.recRules.d3 },
        { key: "d7", label: "תזכורת נוספת ביום ה־7", on: s.recRules.d7 },
        { key: "d14", label: "תזכורת שלישית ביום ה־14", on: s.recRules.d14 },
        { key: "block", label: "חסימת התשלום הבא עד לקבלת המסמך", on: s.recRules.block }
      ].map(r => ({
        label: r.label,
        style: "cursor:pointer;border:0;width:40px;height:23px;border-radius:999px;position:relative;flex:none;background:" + (r.on ? "var(--brand-solid)" : "var(--fill-2)"),
        knobStyle: "position:absolute;top:3px;" + (r.on ? "left:3px" : "right:3px") + ";width:17px;height:17px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
        toggle: () => this.setState({ recRules: { ...s.recRules, [r.key]: !s.recRules[r.key] } })
      })),
      recDownloadAll: () => this.showToast("הורדת ארכיון", s.receipts.filter(x => x.status === "received").length + " מסמכים · ZIP לפי ספק וחודש"),
      recExport: () => this.showToast("ייצוא להנהלת חשבונות", "קובץ התאמה · חשבשבת / Priority"),

      rec: s.rec,
      recDone: s.recDone,
      recErrorText: s.recError,
      recHasError: !!s.recError,
      recSet: {
        supNo: e => this.setState({ rec: { ...s.rec, supNo: e.target.value }, recError: "" }),
        payId: e => {
          const hit = s.receipts.find(x => x.payId === e.target.value);
          this.setState({ rec: { ...s.rec, payId: e.target.value, amount: hit ? hit.amount : s.rec.amount, month: hit ? hit.month.split(" ")[0] : s.rec.month }, recError: "" });
        },
        month: e => this.setState({ rec: { ...s.rec, month: e.target.value } }),
        year: e => this.setState({ rec: { ...s.rec, year: e.target.value } }),
        docNo: e => this.setState({ rec: { ...s.rec, docNo: e.target.value }, recError: "" }),
        docDate: e => this.setState({ rec: { ...s.rec, docDate: e.target.value } }),
        amount: e => this.setState({ rec: { ...s.rec, amount: e.target.value } }),
        note: e => this.setState({ rec: { ...s.rec, note: e.target.value } }),
        file: () => this.setState({ rec: { ...s.rec, file: !s.rec.file }, recError: "" })
      },
      recFileOn: s.rec.file, recFileOff: !s.rec.file, recFormShown: !s.recDone,
      recPayOptions: s.receipts.map(x => ({ value: x.payId, label: x.payId + " · " + x.amount + " · שולם " + x.paid })),
      recSubmit: () => this.submitReceipt(),
      recAgain: () => this.setState({ recDone: false, rec: { ...s.rec, docNo: "", file: false } }),
      recBackToApp: this.go("receipts"),
      atInvite: s.screen === "invite",
      atContractsScreen: s.screen === "contracts",

      invStep1: s.invStep === 1, invStep2: s.invStep === 2, invStep3: s.invStep === 3,
      invNotLast: s.invStep < 3, invNotFirst: s.invStep > 1,
      invSteps: [{ n: "1", label: "תבנית שאלון" }, { n: "2", label: "פרטי ההזמנה" }, { n: "3", label: "בדיקה ושליחה" }].map((x, i) => {
        const idx = i + 1;
        const on = s.invStep === idx, done = s.invStep > idx;
        return {
          n: x.n, label: x.label,
          dotStyle: "width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:600;flex:none;background:" + (done ? "var(--ok-bg)" : on ? "var(--brand-solid)" : "var(--fill)") + ";color:" + (done ? "var(--ok-ink)" : on ? "var(--on-brand)" : "var(--ink-3)"),
          labelStyle: "font-size:12.5px;color:" + (on ? "var(--ink)" : "var(--ink-3)") + ";font-weight:" + (on ? "600" : "400"),
          go: () => this.setState({ invStep: idx })
        };
      }),
      invFormTpls: formTpls.map(t => ({
        id: t.id, fields: t.fields, docs: t.docs, note: t.note,
        style: "text-align:right;cursor:pointer;padding:13px 14px;border-radius:var(--r);background:var(--surface);border:1.5px solid " + (s.inv.formTpl === t.id ? "var(--brand-solid)" : "var(--line)") + ";box-shadow:" + (s.inv.formTpl === t.id ? "var(--sh-2)" : "var(--sh-1)"),
        checkStyle: "width:18px;height:18px;border-radius:50%;display:grid;place-items:center;flex:none;background:" + (s.inv.formTpl === t.id ? "var(--brand-solid)" : "var(--fill-2)") + ";color:var(--on-brand)",
        pick: () => this.setState({ inv: { ...s.inv, formTpl: t.id, cur: t.id === "ספק חו\"ל" ? "USD" : "ILS" } })
      })),
      inv: s.inv,
      invSet: {
        name: e => this.setState({ inv: { ...s.inv, name: e.target.value } }),
        email: e => this.setState({ inv: { ...s.inv, email: e.target.value }, invError: false }),
        phone: e => this.setState({ inv: { ...s.inv, phone: e.target.value } }),
        cat: e => this.setState({ inv: { ...s.inv, cat: e.target.value } }),
        dept: e => this.setState({ inv: { ...s.inv, dept: e.target.value } }),
        owner: e => this.setState({ inv: { ...s.inv, owner: e.target.value } }),
        cur: e => this.setState({ inv: { ...s.inv, cur: e.target.value } }),
        terms: e => this.setState({ inv: { ...s.inv, terms: e.target.value } }),
        expiry: e => this.setState({ inv: { ...s.inv, expiry: e.target.value } }),
        contract: () => this.setState({ inv: { ...s.inv, contract: !s.inv.contract } })
      },
      invDocs: this.inviteDocs().map(d => ({
        label: d, on: s.inv.docs.indexOf(d) >= 0,
        boxStyle: "width:17px;height:17px;border-radius:5px;display:grid;place-items:center;flex:none;background:" + (s.inv.docs.indexOf(d) >= 0 ? "var(--brand-solid)" : "var(--fill)") + ";border:1px solid " + (s.inv.docs.indexOf(d) >= 0 ? "var(--brand-solid)" : "var(--line-2)") + ";color:var(--on-brand)",
        toggle: () => this.setState({ inv: { ...s.inv, docs: s.inv.docs.indexOf(d) >= 0 ? s.inv.docs.filter(x => x !== d) : s.inv.docs.concat([d]) } })
      })),
      invDocsCount: s.inv.docs.length,
      invError: s.invError,
      invNext: () => this.setState({ invStep: Math.min(3, s.invStep + 1) }),
      invBack: () => this.setState({ invStep: Math.max(1, s.invStep - 1) }),
      invCancel: this.go("suppliers"),
      invSend: () => this.sendInvite(),
      invRecipient: s.inv.name || s.inv.email || "טרם הוזן",
      invEmailShown: s.inv.email || "טרם הוזן",
      invContractLabel: s.inv.contract ? "כן · " + s.inv.template : "לא נדרשת חתימה",
      invContractBox: "width:17px;height:17px;border-radius:5px;display:grid;place-items:center;flex:none;background:" + (s.inv.contract ? "var(--brand-solid)" : "var(--fill)") + ";border:1px solid " + (s.inv.contract ? "var(--brand-solid)" : "var(--line-2)") + ";color:var(--on-brand)",

      conRows: cons,
      conKpis: [
        { label: "חוזים בתוקף", value: String(cons.filter(c => c.status === "active").length), tone: "ok", sub: "מתוך " + cons.length + " חוזים" },
        { label: "ממתינים לחתימה", value: String(cons.filter(c => c.status.indexOf("pending") === 0).length), tone: "warn", sub: "הוותיק — 4 ימים" },
        { label: "לחידוש ב־30 יום", value: String(cons.filter(c => c.status === "renew").length), tone: "info", sub: "שגב ושותפים · 15.10" },
        { label: "פגי תוקף", value: String(cons.filter(c => c.status === "expired").length), tone: "bad", sub: "חוסם דרישות חדשות" }
      ].map(k => ({ ...k, pillStyle: this.pill(k.tone) })),
      conTabList: s.conTab === "list", conTabTpl: s.conTab === "templates",
      conTabs: [{ id: "list", label: "חוזים" }, { id: "templates", label: "תבניות ושדות חתימה" }].map(t => ({
        label: t.label,
        style: "border:0;background:transparent;cursor:pointer;padding:9px 14px;font-size:13px;border-bottom:2px solid " + (s.conTab === t.id ? "var(--brand-700)" : "transparent") + ";color:" + (s.conTab === t.id ? "var(--ink)" : "var(--ink-3)") + ";font-weight:" + (s.conTab === t.id ? "600" : "400"),
        pick: () => this.setState({ conTab: t.id })
      })),
      conTemplates: tplDefs.map(t => ({ ...t, open: () => this.setState({ tplId: t.id }) })),
      newContract: () => this.showToast("העלאת הסכם", "בחרו PDF · המערכת תמיר אותו לתבנית עם שדות חתימה"),
      conOpen: conOpen ? {
        shown: true, id: conOpen.id, sup: conOpen.sup, title: conOpen.title, statusLabel: conOpen.statusLabel,
        statusStyle: conOpen.statusStyle, from: conOpen.from, to: conOpen.to, value: conOpen.value,
        template: conOpen.template, progress: conOpen.progress, sent: conOpen.sent,
        needsSupplier: conOpen.status === "pending_supplier", needsCompany: conOpen.status === "pending_company",
        isActive: conOpen.status === "active", isExpired: conOpen.status === "expired" || conOpen.status === "renew",
        signers: [
          { who: conOpen.sup, role: "ספק", state: conOpen.signed >= 1 ? "חתם 12.09.2026, 10:24" : "ממתין · נשלח " + conOpen.sent, done: conOpen.signed >= 1 },
          { who: "דנה לוי", role: "מנהלת ספקים", state: conOpen.signed >= 2 ? "חתמה 13.09.2026, 08:40" : "ממתין לתורה", done: conOpen.signed >= 2 },
          { who: "עו״ד נועה שגב", role: "יועצת משפטית", state: conOpen.total < 3 ? "לא נדרש בתבנית זו" : conOpen.signed >= 3 ? "חתמה 14.09.2026" : "ממתין לתורה", done: conOpen.signed >= 3 }
        ].map(x => ({
          ...x,
          dotStyle: "width:22px;height:22px;border-radius:50%;display:grid;place-items:center;flex:none;background:" + (x.done ? "var(--ok-bg)" : "var(--fill)") + ";color:" + (x.done ? "var(--ok)" : "var(--ink-3)")
        })),
        audit: [
          { t: "16.09.2026 · 09:02", x: "המסמך נשלח לחתימה · " + conOpen.sup },
          { t: "16.09.2026 · 09:02", x: "hash SHA-256 נשמר · 9f2c…a41b" },
          { t: conOpen.signed >= 1 ? "12.09.2026 · 10:24" : "—", x: conOpen.signed >= 1 ? "הספק חתם · IP 82.80.14.7 · אימות באימייל" : "טרם נחתם על ידי הספק" }
        ],
        remind: () => { this.setState({ conId: null }); this.showToast("תזכורת נשלחה", conOpen.sup + " · " + conOpen.id); },
        sign: () => { this.setState({ conId: null }); this.showToast("נחתם בשם החברה", conOpen.id + " · העותק החתום נשלח לשני הצדדים"); },
        renew: () => { this.setState({ conId: null }); this.showToast("חוזה לחידוש נשלח", conOpen.sup + " · תוקף חדש עד 31.12.2027"); },
        close: () => this.setState({ conId: null })
      } : { shown: false, signers: [], audit: [] },
      tplOpen: tplOpen ? {
        shown: true, name: tplOpen.name, fields: tplOpen.fields, signers: tplOpen.signers, used: tplOpen.used,
        sigFields: sigFields.map(f => ({ ...f, reqLabel: f.req ? "חובה" : "רשות", reqStyle: this.pill(f.req ? "info" : "neutral") })),
        addField: () => this.showToast("שדה נוסף", "גררו אותו למקום הרצוי על המסמך"),
        save: () => { this.setState({ tplId: null }); this.showToast("התבנית נשמרה", tplOpen.name + " · " + sigFields.length + " שדות חתימה"); },
        close: () => this.setState({ tplId: null })
      } : { shown: false, sigFields: [] },
      atSupplierList: s.screen === "suppliers",
      atSupplierProfile: s.screen === "supplier",
      atPaymentsList: s.screen === "payments",
      atRequest: s.screen === "request",
      atApprovalsScreen: s.screen === "approvals" && this.lvl("approvals") !== "none",
      atFinanceScreen: s.screen === "finance" && this.lvl("finance") !== "none",
      atBatch: s.screen === "batch" && this.lvl("finance") !== "none",
      atExceptions: s.screen === "exceptions",

      supViews: views.map(v => {
        const on = s.view === v.id;
        return {
          label: v.label, n: sups.filter(v.f).length,
          style: "display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "#fff" : "var(--ink-2)"),
          pick: () => this.setState({ view: v.id, sel: [], page: 1 })
        };
      }),
      supplierRows, listEmpty: supplierRows.length === 0,
      listCount: rows.length + " מתוך " + sups.length + " ספקים",
      pageLabel: "עמוד " + page + " מתוך " + pageCount,
      pagePrev: () => this.setState({ page: Math.max(1, page - 1) }),
      pageNext: () => this.setState({ page: Math.min(pageCount, page + 1) }),
      listQuery: s.listQuery, onListQuery: e => this.setState({ listQuery: e.target.value, page: 1 }),
      cat: s.cat, onCat: e => this.setState({ cat: e.target.value, page: 1 }),
      cats: ["all"].concat(Array.from(new Set(sups.map(x => x.cat)))).map(c => ({ value: c, label: c === "all" ? "כל הקטגוריות" : c })),
      clearFilters: () => this.setState({ view: "all", cat: "all", listQuery: "", page: 1 }),
      selCount: s.sel.length, hasSel: s.sel.length > 0,
      clearSel: () => this.setState({ sel: [] }),
      bulkRemind: () => { this.showToast("תזכורות נשלחו", s.sel.length + " ספקים · בקשת מסמכים חסרים"); this.setState({ sel: [] }); },
      bulkOwner: () => { this.showToast("Owner עודכן", s.sel.length + " ספקים הועברו לאורי כהן"); this.setState({ sel: [] }); },
      bulkExport: () => this.showToast("ייצוא הוכן", s.sel.length + " ספקים · CSV הורד"),
      inviteSupplier: () => this.setState({ screen: "invite", invStep: 1, invError: false, query: "" }),
      openManual: () => this.setState({ addModal: true, manualErr: "" }),
      invSentShow: !!s.invSent, invSent: s.invSent ? { ...s.invSent, open: () => { const sp = s.suppliers.find(x => x.id === s.invSent.id) || {}; this.setState({ screen: "onboard", onb: { sup: s.invSent.id, step: 0, done: false, err: "", signed: false, docs: {}, v: { email: sp.email || "", contact: sp.contact !== "—" ? sp.contact : "", legalName: "", type: "חברה בע\"מ", wh: "0%", bank: "לאומי (10)" } } }); }, close: () => this.setState({ invSent: null }) } : {},
      pendingSupShow: s.suppliers.some(x => x.status === "review") && s.view !== "pending",
      pendingSupN: String(s.suppliers.filter(x => x.status === "review").length),
      showPendingSup: () => this.setState({ view: "pending", page: 1 }),
      manualM: (() => {
        const m = s.manual, set = k => e => this.setState({ manual: { ...m, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value } });
        return {
          shown: s.addModal, err: s.manualErr, hasErr: !!s.manualErr,
          fields: [["name", "שם הספק", "למשל: סטודיו נגה"], ["regNo", "ח.פ / ע.מ", "514882301"], ["email", "אימייל", "billing@studio.co.il"], ["phone", "טלפון", "050-0000000"]].map(x => ({ label: x[1], ph: x[2], value: m[x[0]], on: set(x[0]), ltr: x[0] !== "name" ? "direction:ltr;text-align:right" : "" })),
          typeOpts: ["חברה בע\"מ", "עוסק מורשה", "עוסק פטור", "ספק חו\"ל"].map(o => ({ o, sel: o === m.type })), onType: set("type"),
          catOpts: ["שיווק", "פרסום", "תוכנה", "תשתיות", "מזון", "דפוס", "ייעוץ"].map(o => ({ o, sel: o === m.cat })), onCat: set("cat"),
          access: m.access, onAccess: set("access"),
          close: () => this.setState({ addModal: false }),
          save: () => {
            if (!m.name.trim() || !m.regNo.trim() || m.email.indexOf("@") < 0) { this.setState({ manualErr: "נדרשים שם, ח.פ / ע.מ ואימייל תקין" }); return; }
            if (s.suppliers.some(x => x.legal.replace(/[^0-9]/g, "") === m.regNo.replace(/[^0-9]/g, ""))) { this.setState({ manualErr: "ספק עם מספר זה כבר קיים במערכת" }); return; }
            const id = "SUP-000" + (180 + s.suppliers.length);
            const fresh = { id, name: m.name, legal: (m.type === "חברה בע\"מ" ? "ח.פ " : "ע.מ ") + m.regNo, type: m.type, cat: m.cat, dept: m.cat, owner: m.owner, status: "active", health: "watch", cur: "ILS", terms: "שוטף + 30",
              paid: 0, ytd: 0, last: "—", invoices: 0, avgAppr: "—", since: "היום", email: m.email, phone: m.phone || "—", addr: "—", contact: "—",
              bank: { bank: "—", branch: "—", acct: "—", holder: "—", state: "missing", since: "—" }, wh: "—",
              healthNote: m.access ? "נוצר ידנית · נשלח לספק מייל גישה להשלמת פרטי בנק ומסמכים" : "נוצר ידנית · חסרים פרטי בנק ומסמכים" };
            this.setState({ suppliers: [fresh].concat(s.suppliers), addModal: false, screen: "supplier", supId: id, supTab: "overview", manual: { ...m, name: "", regNo: "", email: "", phone: "" } });
            this.showToast("הספק נוצר · " + id, m.access ? "נשלח מייל גישה לפורטל להשלמת בנק ומסמכים" : "אפשר לשייך לפרויקט ולהשלים פרטים בכרטיס");
          }
        };
      })(),
      importSuppliers: () => this.showToast("ייבוא CSV", "מיפוי שדות וזיהוי כפילויות"),

      sup: {
        id: sup.id, name: sup.name, legal: sup.legal, type: sup.type, cat: sup.cat, dept: sup.dept,
        owner: sup.owner, terms: sup.terms, since: sup.since, email: sup.email, phone: sup.phone,
        addr: sup.addr, contact: sup.contact, wh: sup.wh, last: sup.last, invoices: sup.invoices,
        avgAppr: sup.avgAppr, initials: this.initials(sup.name),
        paid: sup.cur === "USD" ? USD(sup.paid) : NIS(sup.paid),
        ytd: sup.cur === "USD" ? USD(sup.ytd) : NIS(sup.ytd),
        avgMonth: sup.cur === "USD" ? USD(Math.round(sup.ytd / 9)) : NIS(Math.round(sup.ytd / 9)),
        statusLabel: supMeta[0], statusStyle: this.pill(supMeta[1]),
        healthLabel: supHealth[0], healthStyle: this.pill(supHealth[1]),
        healthNote: sup.healthNote || supHealth[0],
        bankLine: sup.bank.bank + " · סניף " + sup.bank.branch + " · " + sup.bank.acct,
        bankHolder: sup.bank.holder, bankSince: sup.bank.since,
        bankPending: sup.bank.state === "pending",
        bankLabel: sup.bank.state === "verified" ? "מאומת" : sup.bank.state === "pending" ? "ממתין לאימות" : "חסר",
        bankStyle: this.pill(sup.bank.state === "verified" ? "ok" : "bad")
      },
      supHasAlert: sup.health !== "ok",
      supTabs: [
        { id: "overview", label: "סקירה" }, { id: "payments", label: "תשלומים" },
        { id: "receipts", label: "קבלות אחרי תשלום" },
        { id: "budgets", label: "תקציבי פרויקטים" },
        { id: "contracts", label: "חוזים" }, { id: "documents", label: "מסמכים" },
        { id: "activity", label: "פעילות" }, { id: "notes", label: "הערות" }
      ].map(t => ({
        label: t.label,
        style: "border:0;background:transparent;cursor:pointer;padding:9px 14px;font-size:13px;border-bottom:2px solid " + (s.supTab === t.id ? "var(--brand-700)" : "transparent") + ";color:" + (s.supTab === t.id ? "var(--ink)" : "var(--ink-3)") + ";font-weight:" + (s.supTab === t.id ? "600" : "400"),
        pick: () => this.setState({ supTab: t.id })
      })),
      supTabOverview: s.supTab === "overview", supTabPayments: s.supTab === "payments",
      supTabContracts: s.supTab === "contracts", supTabDocuments: s.supTab === "documents",
      supTabActivity: s.supTab === "activity", supTabNotes: s.supTab === "notes",
      supTabReceipts: s.supTab === "receipts",
      supTabBudgets: s.supTab === "budgets",
      supBudgetOn: this.budgetOn(sup.id),
      supBudgetOff: !this.budgetOn(sup.id),
      supBudgetMode: s.budgetCtl.per[sup.id] || "inherit",
      supBudgetModeLabel: ({ on: "מופעל לספק זה", off: "כבוי לספק זה", inherit: s.budgetCtl.system ? "ברירת מחדל מערכת · מופעל" : "ברירת מחדל מערכת · כבוי" })[s.budgetCtl.per[sup.id] || "inherit"],
      supBudgetSwitch: [
        { id: "inherit", label: "לפי המערכת" }, { id: "on", label: "מופעל" }, { id: "off", label: "כבוי" }
      ].map(o => {
        const cur = s.budgetCtl.per[sup.id] || "inherit";
        const on = cur === o.id;
        return {
          label: o.label,
          style: "padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "var(--on-brand)" : "var(--ink-2)"),
          pick: () => {
            const per = { ...s.budgetCtl.per };
            if (o.id === "inherit") delete per[sup.id]; else per[sup.id] = o.id;
            this.setState({ budgetCtl: { ...s.budgetCtl, per } });
            this.showToast("בקרת התקציב עודכנה", sup.name + " · " + o.label);
          }
        };
      }),
      supAllocs: s.supBudgets.filter(x => x.sup === sup.id).map(a => {
        const rest = a.budget - this.allocUsed(a);
        const pct = a.budget ? Math.round((a.used / a.budget) * 100) : 0;
        const tone = a.status === "closed" ? "neutral" : rest <= 0 ? "warn" : "ok";
        return {
          project: a.project, client: a.cl ? ((s.clients.find(c => c.id === a.cl) || {}).name || a.cl) : "פנימי · ללא לקוח", openClient: a.cl ? () => this.setState({ screen: "client", clientId: a.cl, clientTab: "overview" }) : () => {}, month: a.month, budget: NIS(a.budget), used: NIS(a.used), rest: NIS(rest),
          pct: pct + "%", barStyle: "height:100%;width:" + Math.min(100, pct) + "%;border-radius:3px;background:" + (rest <= 0 ? "var(--warn)" : "var(--ok)"),
          statusLabel: a.status === "closed" ? "חודש סגור" : rest <= 0 ? "נוצל במלואו" : "פתוח להגשה",
          statusStyle: this.pill(tone),
          close: () => {
            this.setState({ supBudgets: s.supBudgets.map(x => x === a ? { ...x, status: x.status === "open" ? "closed" : "open" } : x) });
            this.showToast(a.status === "open" ? "התקציב נסגר להגשה" : "התקציב נפתח מחדש", a.project + " · " + a.month);
          }
        };
      }),
      supAllocsEmpty: s.supBudgets.filter(x => x.sup === sup.id).length === 0,
      supAllocOpen: s.supBudgets.filter(x => x.sup === sup.id && x.status === "open" && x.budget - x.used > 0).map(a => ({
        label: a.project + " · " + a.month, rest: NIS(a.budget - a.used)
      })),
      supAllocOpenCount: s.supBudgets.filter(x => x.sup === sup.id && x.status === "open" && x.budget - x.used > 0).length,
      supAllocTotal: NIS(s.supBudgets.filter(x => x.sup === sup.id && x.month.indexOf("ספטמבר") === 0).reduce((a, b) => a + b.budget, 0)),
      openAlloc: () => this.setState({ allocModal: { sup: sup.id, name: sup.name } }),
      allocModal: {
        shown: !!s.allocModal,
        name: s.allocModal ? s.allocModal.name : "",
        cl: s.newAlloc.cl, setCl: e => this.setState({ newAlloc: { ...s.newAlloc, cl: e.target.value } }),
        clOpts: [{ id: "", name: "— ללא לקוח (פנימי) —" }].concat(s.clients.filter(c => c.status === "active").map(c => ({ id: c.id, name: c.name }))).map(o => ({ ...o, sel: o.id === s.newAlloc.cl })),
        project: s.newAlloc.project, month: s.newAlloc.month, year: s.newAlloc.year, amount: s.newAlloc.amount,
        setProject: e => this.setState({ newAlloc: { ...s.newAlloc, project: e.target.value } }),
        setMonth: e => this.setState({ newAlloc: { ...s.newAlloc, month: e.target.value } }),
        setYear: e => this.setState({ newAlloc: { ...s.newAlloc, year: e.target.value } }),
        setAmount: e => this.setState({ newAlloc: { ...s.newAlloc, amount: e.target.value } }),
        close: () => this.setState({ allocModal: null }),
        save: () => {
          const a = s.newAlloc;
          const amount = parseInt(String(a.amount).replace(/[^0-9]/g, ""), 10) || 0;
          if (!a.project.trim() || !amount) return;
          this.setState({
            supBudgets: s.supBudgets.concat([{ sup: s.allocModal.sup, cl: a.cl, project: a.project, month: a.month + " " + a.year, budget: amount, used: 0, status: "open" }]),
            allocModal: null, newAlloc: { cl: "", project: "", month: "ספטמבר", year: "2026", amount: "" }
          });
          this.showToast("השיוך נשמר", a.project + " · " + NIS(amount) + (a.cl ? " · מופיע גם בתיק הלקוח ובחישוב הרווחיות" : ""));
        }
      },
      budgetCtlSystem: s.budgetCtl.system,
      budgetCtlStyle: "cursor:pointer;border:0;width:44px;height:25px;border-radius:999px;position:relative;flex:none;background:" + (s.budgetCtl.system ? "var(--brand-solid)" : "var(--fill-2)"),
      budgetCtlKnob: "position:absolute;top:3px;" + (s.budgetCtl.system ? "left:3px" : "right:3px") + ";width:19px;height:19px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
      toggleBudgetSystem: () => {
        this.setState({ budgetCtl: { ...s.budgetCtl, system: !s.budgetCtl.system } });
        this.showToast("בקרת תקציב ספקים", !s.budgetCtl.system ? "הופעלה לכל הספקים · ספק יכול להגיש רק מול תקציב פתוח" : "כובתה · ספקים יכולים להגיש דרישה חופשית");
      },
      budgetCtlRows: sups.filter(x => x.status === "active").map(x => {
        const mode = s.budgetCtl.per[x.id] || "inherit";
        const on = this.budgetOn(x.id);
        return {
          name: x.name, id: x.id, cat: x.cat,
          allocs: String(s.supBudgets.filter(b => b.sup === x.id && b.status === "open").length),
          modeLabel: ({ on: "מופעל", off: "כבוי", inherit: "לפי המערכת" })[mode],
          modeStyle: this.pill(on ? "ok" : "neutral"),
          cycle: () => {
            const order = ["inherit", "on", "off"];
            const next = order[(order.indexOf(mode) + 1) % 3];
            const per = { ...s.budgetCtl.per };
            if (next === "inherit") delete per[x.id]; else per[x.id] = next;
            this.setState({ budgetCtl: { ...s.budgetCtl, per } });
          },
          open: this.openSupplier(x.id)
        };
      }),
      supReceipts: s.receipts.filter(x => x.supNo === sup.id).map(x => ({
        payId: x.payId, paid: x.paid, amount: x.amount, month: x.month, kind: x.kind,
        docNo: x.docNo || "—", docDate: x.docDate || "—",
        statusLabel: x.status === "received" ? "התקבלה" : "חסרה",
        statusStyle: this.pill(x.status === "received" ? "ok" : "warn"),
        received: x.status === "received", missing: x.status === "missing",
        openFile: () => this.showToast("פתיחת מסמך", x.docNo + " · " + sup.name),
        ask: () => this.setState({ docModal: { sup: sup.id, name: sup.name, email: sup.email, payId: x.payId, month: x.month.split(" ")[0] } })
      })),
      supReceiptsEmpty: s.receipts.filter(x => x.supNo === sup.id).length === 0,
      supReceiptsMissing: s.receipts.filter(x => x.supNo === sup.id && x.status === "missing").length,
      supHasMissingReceipts: s.receipts.filter(x => x.supNo === sup.id && x.status === "missing").length > 0,
      supAllReceiptsIn: s.receipts.filter(x => x.supNo === sup.id).length > 0 && s.receipts.filter(x => x.supNo === sup.id && x.status === "missing").length === 0,
      supDocRequests: s.docRequests.filter(x => x.sup === sup.id).map(x => ({
        type: x.type, period: x.period, when: x.when,
        statusLabel: x.status === "pending" ? "ממתין לספק" : "הושלם",
        statusStyle: this.pill(x.status === "pending" ? "warn" : "ok"),
        remind: () => this.showToast("תזכורת נשלחה", sup.name + " · " + x.type + " עבור " + x.period)
      })),
      supHasDocRequests: s.docRequests.filter(x => x.sup === sup.id).length > 0,
      askDocument: () => this.setState({ docModal: { sup: sup.id, name: sup.name, email: sup.email, payId: "", month: "מאי" } }),
      docModal: {
        shown: !!s.docModal,
        name: s.docModal ? s.docModal.name : "",
        email: s.docModal ? s.docModal.email : "",
        type: s.docReq.type, month: s.docReq.month, year: s.docReq.year, note: s.docReq.note,
        linkOn: s.docReq.link,
        linkStyle: "cursor:pointer;border:0;width:40px;height:23px;border-radius:999px;position:relative;flex:none;background:" + (s.docReq.link ? "var(--brand-solid)" : "var(--fill-2)"),
        linkKnob: "position:absolute;top:3px;" + (s.docReq.link ? "left:3px" : "right:3px") + ";width:17px;height:17px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
        setType: e => this.setState({ docReq: { ...s.docReq, type: e.target.value } }),
        setMonth: e => this.setState({ docReq: { ...s.docReq, month: e.target.value } }),
        setYear: e => this.setState({ docReq: { ...s.docReq, year: e.target.value } }),
        setNote: e => this.setState({ docReq: { ...s.docReq, note: e.target.value } }),
        toggleLink: () => this.setState({ docReq: { ...s.docReq, link: !s.docReq.link } }),
        send: () => {
          const d = s.docModal;
          const period = s.docReq.month + " " + s.docReq.year;
          this.setState({
            docRequests: [{ sup: d.sup, type: s.docReq.type, period, when: "עכשיו", status: "pending" }].concat(s.docRequests),
            docModal: null, docReq: { ...s.docReq, note: "" }
          });
          this.showToast("הבקשה נשלחה ל" + d.name, s.docReq.type + " עבור " + period + " · מייל עם קישור ישיר להעלאה נשלח ל" + d.email);
        },
        close: () => this.setState({ docModal: null })
      },
      supPayments, supPaymentsEmpty: supPayments.length === 0,
      supDocs: this.docsFor(sup),
      supContracts: (sup.status === "active" || sup.status === "hold")
        ? [{ id: "CON-2026-0" + sup.id.slice(-2), title: "הסכם מסגרת לשירותים", state: "חתום", stateStyle: this.pill("ok"), from: sup.since, to: "31.12.2026", signers: "ספק · מנהל ספקים" }]
        : sup.status === "signature"
          ? [{ id: "CON-2026-041", title: "הסכם ספק — CloudCore", state: "ממתין לחתימת החברה", stateStyle: this.pill("warn"), from: "12.09.2026", to: "—", signers: "ספק חתם · ממתין למנהל ספקים" }]
          : [],
      supActivity: [
        { time: "05.09 · 09:18", text: "אורי כהן סימן " + (supPayments[0] ? supPayments[0].id : "PAY-2026-001240") + " כשולם", who: "Finance" },
        { time: "03.09 · 14:02", text: "המערכת יצרה דרישת תשלום מחשבונית שהועלתה בפורטל", who: "System" },
        { time: "28.08 · 11:40", text: "מסמך הועלה: אישור ניהול ספרים 2026", who: sup.contact },
        { time: "14.07 · 16:25", text: "פרטי בנק אומתו · " + sup.bank.acct, who: "דנה לוי" },
        { time: sup.since, text: "הספק נקלט ואושר · נוצר " + sup.id, who: "Vendor Manager" }
      ],
      supNotes: [
        { who: "דנה לוי", when: "לפני 3 ימים", text: "שולחים חשבונית תמיד ב־2 לחודש. לבקש פירוט שעות לקמפיינים מעל ₪20K." },
        { who: "אורי כהן", when: "אוגוסט", text: "מאשרים תשלום רק לאחר אישור מנהל השיווק — סוכם מול הספק." }
      ],
      addNote: () => this.showToast("הערה נשמרה", "ההערה פנימית ואינה נראית לספק"),
      supReview: (() => {
        const can = ["admin", "vendor"].indexOf(s.viewAs) >= 0;
        const docs = this.docsFor(sup) || [];
        const okDocs = docs.filter(d => d.state === "ok").length;
        const dot = t => "width:8px;height:8px;border-radius:50%;flex:none;background:var(--" + t + ")";
        return {
          show: sup.status === "review", can, cannot: !can,
          checks: [
            { label: "פרטי עסק", val: sup.legal !== "—" ? "הושלם" : "חסר", dot: dot(sup.legal !== "—" ? "ok" : "warn") },
            { label: "פרטי בנק", val: sup.bank.state === "missing" ? "חסר" : "ממתין לאימות", dot: dot(sup.bank.state === "missing" ? "bad" : "warn") },
            { label: "מסמכים", val: okDocs + "/" + docs.length, dot: dot(okDocs === docs.length ? "ok" : "warn") },
            { label: "כפילות", val: "לא נמצאה", dot: dot("ok") }
          ],
          approve: this.decideSupplier(sup.id, "approve"), changes: this.decideSupplier(sup.id, "changes"), reject: this.decideSupplier(sup.id, "reject")
        };
      })(),
      supActions: {
        newRequest: () => sup.status !== "active" ? this.showToast("הספק טרם אושר", "דרישת תשלום אפשרית רק לספק פעיל") : this.setState({ screen: "portal", portalSup: sup.id, portalTab: "new", portalDone: null, portalErr: "" }),
        hold: () => this.showToast("הספק הושהה", sup.id + " · תשלומים פתוחים נעצרו"),
        portal: () => sup.status !== "active" ? this.showToast("הספק טרם אושר", "גישה לפורטל נפתחת רק אחרי אישור") : this.setState({ screen: "portal", portalSup: sup.id, portalTab: "home", portalDone: null, portalErr: "" }),
        canTransact: sup.status === "active",
        back: this.go("suppliers")
      },

      payViews: payViewDefs.map(v => {
        const on = s.payView === v.id;
        return {
          label: v.label, n: reqs.filter(v.f).length,
          style: "display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;border:1px solid " + (on ? "var(--brand-700)" : "var(--line)") + ";background:" + (on ? "var(--brand-700)" : "var(--surface)") + ";color:" + (on ? "#fff" : "var(--ink-2)"),
          pick: () => this.setState({ payView: v.id, paySel: [] })
        };
      }),
      payRows, payEmpty: payRows.length === 0,
      payCount: payRows.length + " מתוך " + reqs.length + " דרישות",
      paySelCount: s.paySel.length, hasPaySel: s.paySel.length > 0,
      clearPaySel: () => this.setState({ paySel: [] }),
      bulkApprove: () => {
        const ids = s.paySel;
        this.setState({
          requests: reqs.map(x => ids.indexOf(x.id) < 0 ? x : { ...x, status: x.status === "manager" ? "finance" : "ready", waitingDays: 0 }),
          paySel: [], handled: s.handled.concat(ids)
        });
        this.showToast(ids.length + " דרישות אושרו", "סה״כ ₪" + reqs.filter(x => ids.indexOf(x.id) >= 0).reduce((a, b) => a + b.amount, 0).toLocaleString("en-US") + " · הועברו לשלב הבא");
      },
      bulkExportPay: () => this.showToast("ייצוא הוכן", "דרישות תשלום · Excel הורד"),
      payClearView: () => this.setState({ payView: "all" }),

      req: {
        id: r0.id, supplier: r0.supplier, invoice: r0.invoice, month: r0.month, desc: r0.desc, dept: r0.dept,
        due: r0.due, cur: r0.cur === "USD" ? "USD · דולר" : "ILS · שקל", total: fm(r0.amount),
        before: fm(before), vat: fm(r0.vat), vatRate: r0.cur === "USD" ? "ללא מע״מ · ספק חו״ל" : "18%",
        net: rSup.wh.indexOf("15%") === 0 ? fm(Math.round(r0.amount * 0.85)) : fm(r0.amount),
        wh: rSup.wh, terms: rSup.terms, statusLabel: rMeta[0], statusStyle: this.pill(rMeta[1]),
        submitted: "2 בספטמבר 2026, 14:02", initials: this.initials(r0.supplier),
        supplierPaid: rSup.cur === "USD" ? USD(rSup.paid) : NIS(rSup.paid),
        supplierInvoices: rSup.invoices, supplierAvg: rSup.avgAppr,
        bankLine: rSup.bank.bank + " · " + rSup.bank.acct,
        flagged: this.flagOn(r0.flag), flag: r0.flag,
        flagStyle: this.pill(r0.flag === "באיחור" || r0.flag === "חשבונית כפולה" ? "bad" : "warn"),
        openSupplier: this.openSupplier(r0.sup),
        taxDocLabel: (() => {
          const rec = s.receipts.find(x => x.payId === r0.id);
          if (!rec) return r0.status === "paid" ? "טרם נפתחה דרישה" : "ייפתח אוטומטית עם התשלום";
          return rec.status === "received" ? "התקבלה · " + rec.docNo : "חסרה · " + (rec.sent || 0) + " תזכורות נשלחו";
        })(),
        taxDocStyle: (() => {
          const rec = s.receipts.find(x => x.payId === r0.id);
          if (!rec) return this.pill("neutral");
          return this.pill(rec.status === "received" ? "ok" : "warn");
        })(),
        taxDocMissing: (() => {
          const rec = s.receipts.find(x => x.payId === r0.id);
          return !!rec && rec.status === "missing";
        })(),
        askTaxDoc: () => this.setState({ docModal: { sup: rSup.id, name: rSup.name, email: rSup.email, payId: r0.id, month: r0.month.split(" ")[0] } })
      },
      reqChecks: checks, reqBlocking: checks.some(c => c.state === "bad"),
      reqBlockingNote: checks.filter(c => c.state === "bad").map(c => c.label).join(" · "),
      reqPassed: checks.filter(c => c.state === "ok").length + " מתוך " + checks.length + " בדיקות עברו",
      reqChain: chain, reqDecided: decided,
      aiSummary: r0.supplier + " מבקש " + fm(r0.amount) + " עבור " + r0.month + ". " + (r0.flag === "23% מעל הממוצע" ? "הסכום גבוה ב־23% מממוצע ששת החודשים האחרונים (₪23,100) — הפער נובע מקמפיין נוסף שאושר בתקציב Q3. " : "הסכום בטווח הרגיל לספק. ") + "החשבונית תקינה ומסמכי החובה בתוקף.",
      thread: thread.map(m => ({ ...m, avatarBg: this.avatarTone(m.tone)[0], avatarInk: this.avatarTone(m.tone)[1], initials: this.initials(m.who) })),
      threadSupplier: s.threadTab === "supplier", threadInternal: s.threadTab === "internal",
      setThreadSupplier: () => this.setState({ threadTab: "supplier" }),
      setThreadInternal: () => this.setState({ threadTab: "internal" }),
      sendMessage: () => this.showToast(s.threadTab === "internal" ? "הערה פנימית נוספה" : "ההודעה נשלחה לספק", s.threadTab === "internal" ? "נראית לצוות בלבד" : rSup.email),
      reqApprove: this.decide(r0.id, "approve"),
      reqReject: () => this.setState({ modal: { kind: "reject", id: r0.id, title: "דחיית " + r0.id, supplier: r0.supplier } }),
      reqChanges: () => this.setState({ modal: { kind: "changes", id: r0.id, title: "החזרה לתיקון · " + r0.id, supplier: r0.supplier } }),
      reqBack: this.go("payments"),
      reqCanAct: (atManager || atFinance) && !checks.some(c => c.state === "bad"),
      reqLocked: (atManager || atFinance) && checks.some(c => c.state === "bad"),
      reqWaitingSupplier: r0.status === "changes" || r0.status === "exception",
      reqWaitTitle: r0.status === "changes" ? "ממתין לתיקון מהספק" : "מוקפא כחריגה",
      reqWaitBody: r0.status === "changes"
        ? "הדרישה הוחזרה ל" + r0.supplier + " ב־4 בספטמבר. עם ההגשה המתוקנת היא תחזור לתור האישורים מהשלב שבו נעצרה."
        : "הדרישה הוקפאה אוטומטית עד להחלטה במרכז החריגות: " + (r0.flag || "חריגה") + ". אין אפשרות לאשר או לשלם בזמן ההקפאה.",
      reqRemind: () => this.showToast("תזכורת נשלחה", r0.supplier + " · " + rSup.email),
      reqActLabel: atManager ? "אישור מנהל מחלקה" : "אישור כספי סופי",

      myApprovalRows, myApprovalsEmpty: myApprovalRows.length === 0,
      myApprovalsTotal: NIS(pendingMine.filter(r => r.cur === "ILS").reduce((a, b) => a + b.amount, 0)),

      finViews: finDefs.map(v => {
        const on = s.finView === v.id;
        const list = reqs.filter(v.f);
        return {
          label: v.label, n: list.length, sum: sumIls(list),
          style: "position:relative;display:flex;align-items:center;gap:8px;width:100%;padding:10px 12px;border-radius:var(--r-s);cursor:pointer;text-align:right;font-size:12.5px;border:1px solid " + (on ? "var(--brand-200)" : "transparent") + ";background:" + (on ? "var(--brand-50)" : "transparent") + ";color:" + (on ? "var(--brand-800)" : "var(--ink-2)"),
          pick: () => this.setState({ finView: v.id, finSel: [] })
        };
      }),
      finRows, finEmpty: finRows.length === 0, finTitle: finActive.label,
      finTotalIls: sumIls(finList), finTotalUsd: sumUsd(finList), finCount: finList.length,
      finSelCount: s.finSel.length, hasFinSel: s.finSel.length > 0, finSelTotal: sumIls(selectedFin),
      clearFinSel: () => this.setState({ finSel: [] }),
      goBatch: () => this.setState({ screen: "batch" }),
      paySelected: () => this.setState({ payModal: { ids: s.finSel, title: s.finSel.length + " תשלומים", sum: sumIls(selectedFin), supplier: s.finSel.length + " ספקים" } }),

      batchRows, batchCount: batchRows.length, batchIls: sumIls(batchSource), batchUsd: sumUsd(batchSource),
      batchName: s.batchName, onBatchName: e => this.setState({ batchName: e.target.value }),
      batchExport: () => this.showToast("קובץ מס״ב נוצר", batchRows.length + " העברות · masav-20260915.txt הורד"),
      batchPay: () => this.setState({ payModal: { ids: batchSource.map(r => r.id), title: s.batchName, sum: sumIls(batchSource), supplier: batchRows.length + " ספקים" } }),
      batchBack: this.go("finance"),
      batchHistory: [
        { id: "BAT-2026-017", name: "תשלומי ספקים · 5 בספטמבר", n: 22, sum: "₪412,900", when: "5 בספטמבר 2026", state: "בוצע", stateStyle: this.pill("ok") },
        { id: "BAT-2026-016", name: "תשלומי ספקים · 30 באוגוסט", n: 18, sum: "₪318,400", when: "30 באוגוסט 2026", state: "בוצע", stateStyle: this.pill("ok") },
        { id: "BAT-2026-015", name: "העברות חו״ל · אוגוסט", n: 4, sum: "$21,800", when: "28 באוגוסט 2026", state: "בוצע", stateStyle: this.pill("ok") }
      ],

      exRows: exList.map(e => ({ ...e, open: () => this.setState({ excId: e.id }) })),
      exOpen: exOpenRec ? {
        shown: true, id: exOpenRec.id, type: exOpenRec.type, title: exOpenRec.title, entity: exOpenRec.entity,
        amount: exOpenRec.amount, found: exOpenRec.found, age: exOpenRec.age, owner: exOpenRec.owner,
        detail: exOpenRec.detail, sevLabel: exOpenRec.sevLabel, sevStyle: exOpenRec.sevStyle,
        isBank: exOpenRec.id === "EXC-0411",
        options: exOpenRec.options.map((o, i) => ({
          label: o,
          style: i === 0
            ? "width:100%;padding:10px 12px;border-radius:var(--r-s);border:1px solid var(--brand-700);background:var(--brand-700);color:#fff;cursor:pointer;font-size:13px;font-weight:500"
            : "width:100%;padding:10px 12px;border-radius:var(--r-s);border:1px solid var(--line-2);background:var(--surface);color:var(--ink);cursor:pointer;font-size:13px",
          act: () => { this.setState({ excId: null }); this.showToast(exOpenRec.id + " נסגרה", o + " · ההחלטה והנימוק נשמרו ב־Audit Log"); }
        }))
      } : { shown: false, options: [] },
      exClose: () => this.setState({ excId: null }),

      modal: {
        shown: !!s.modal, title: s.modal ? s.modal.title : "", supplier: s.modal ? s.modal.supplier : "",
        isReject: s.modal ? s.modal.kind === "reject" : false,
        isChanges: s.modal ? s.modal.kind === "changes" : false,
        confirmLabel: s.modal ? (s.modal.kind === "reject" ? "דחיית הדרישה" : "החזרה לספק") : "",
        confirmStyle: s.modal && s.modal.kind === "reject"
          ? "padding:8px 14px;border-radius:var(--r-s);border:1px solid var(--bad);background:var(--bad);color:#fff;cursor:pointer;font-size:13px;font-weight:500"
          : "padding:8px 14px;border-radius:var(--r-s);border:1px solid var(--brand-700);background:var(--brand-700);color:#fff;cursor:pointer;font-size:13px;font-weight:500",
        confirm: s.modal ? this.decide(s.modal.id, s.modal.kind) : () => {},
        close: () => this.setState({ modal: null })
      },
      payModal: {
        shown: !!s.payModal, title: s.payModal ? s.payModal.title : "",
        sum: s.payModal ? s.payModal.sum : "", supplier: s.payModal ? s.payModal.supplier : "",
        confirm: s.payModal ? this.markPaid(s.payModal.ids) : () => {},
        close: () => this.setState({ payModal: null })
      },
      placeholderNote: ({
        documents: "אישורים שספק חייב להחזיק — ניהול ספרים, ניכוי מס, ביטוח ובעלות חשבון. תצוגת האישורים של ספק בודד נמצאת כבר בכרטיס הספק.",
        analytics: "פילוחי הוצאה לפי ספק, קטגוריה, מחלקה ומטבע, מגמות, Top Suppliers וזמני אישור. המדדים המרכזיים מוצגים כבר בלוח הבקרה.",
        calendar: "תצוגת לוח שנה של מועדי תשלום צפויים, מאושרים ומבוצעים. תזרים 14 יום מוצג כבר בלוח הבקרה.",
        reports: "בניית דוח לפי מסננים, שמירת דוחות וייצוא ל־CSV, Excel ו־PDF. ייצוא נקודתי קיים בכל טבלה.",
        notifications: "מרכז התראות אישי והגדרת ערוצים ו־digest. ההתראות עצמן נשלחות כבר מכל flow במערכת."
      })[s.screen] || "",
      placeholderLinks: ({
        documents: [{ label: "אישורים בכרטיס ספק", act: this.go("suppliers") }, { label: "קבלות אחרי תשלום", act: this.go("receipts") }],
        analytics: [{ label: "לוח בקרה", act: this.go("dashboard") }, { label: "רווחיות לקוחות", act: this.go("clients") }],
        calendar: [{ label: "לוח בקרה", act: this.go("dashboard") }, { label: "חדר כספים", act: this.go("finance") }],
        reports: [{ label: "דרישות תשלום", act: this.go("payments") }, { label: "לקוחות", act: this.go("clients") }],
        notifications: [{ label: "מרכז חריגות", act: this.go("exceptions") }, { label: "האישורים שלי", act: this.go("approvals") }]
      })[s.screen] || [],
      placeholderTitle: ({
        suppliers: "ספקים", supplier: "כרטיס ספק", payments: "דרישות תשלום", request: "דרישת תשלום",
        approvals: "האישורים שלי", finance: "ביצוע תשלומים", batch: "מרוכז תשלומים", exceptions: "מרכז חריגות",
        contracts: "חוזים", documents: "אישורים ותוקף", analytics: "אנליטיקה", calendar: "יומן פיננסי",
        reports: "דוחות", notifications: "התראות", settings: "הגדרות מערכת"
      })[s.screen] || "המסך",

      goDashboard: this.go("dashboard"), goSuppliers: this.go("suppliers"), goPayments: this.go("payments"),
      goApprovals: this.go("approvals"), goFinance: this.go("finance"), goExceptions: this.go("exceptions"),
      goContracts: this.go("contracts"), goDocuments: this.go("documents"), goAnalytics: this.go("analytics"),
      goCalendar: this.go("calendar"), goReports: this.go("reports"), goSettings: this.go("settings"),
      goNotifications: this.go("notifications"),
      openNewRequest: () => this.setState({ screen: "portal", portalTab: "new", portalDone: null, portalErr: "" }),
      docOpen: () => this.showToast("המסמך נפתח בתצוגה מלאה", "צפייה מוגנת · כל פתיחה נרשמת ב־Audit Log"),
      docDownload: () => this.can("export") ? this.showToast("ההורדה החלה", "PDF חתום עם hash מאומת") : this.showToast("אין הרשאת ייצוא", "התפקיד שלך אינו רשאי להוריד מסמכים"),
      docSupporting: () => this.showToast("מסמכים תומכים", "דו״ח שעות ספטמבר · אישור מסירה"),
      goPortal: () => this.setState({ screen: "portal", portalTab: "home", portalDone: null, portalErr: "", query: "" }),
      goForecast: this.go("forecast"),
      atPortal: s.screen === "portal" && this.lvl("portal") !== "none",
      atForecast: s.screen === "forecast" && this.lvl("forecast") !== "none",
      atPortalNav: s.screen === "portal", atForecastNav: s.screen === "forecast",

      help: (() => { const h = this.screenHelp(s.screen === "portal" || s.screen === "forecast" ? s.screen : s.screen); return { title: h[0], body: h[1], tips: h[2], has: !!h[0] }; })(),
      helpOpen: s.helpOpen && !!this.screenHelp(s.screen)[0],
      helpShow: () => this.setState({ helpOpen: true }),
      helpHide: () => this.setState({ helpOpen: false }),
      helpToggle: () => this.setState({ helpOpen: !s.helpOpen }),

      ...(() => {
        const ps = sups.find(x => x.id === s.portalSup) || sups[0];
        const myReqs = reqs.filter(r => r.sup === ps.id);
        const stLabel = st => ({ manager: ["בבדיקת מנהל", "warn"], finance: ["בבדיקת כספים", "warn"], ready: ["אושר · ממתין לתשלום", "info"], scheduled: ["מתוזמן לתשלום", "info"], paid: ["שולם", "ok"], changes: ["נדרש תיקון ממך", "bad"], rejected: ["נדחה", "bad"], submitted: ["הוגש", "neutral"] })[st] || [st, "neutral"];
        const open = s.supBudgets.filter(b => b.sup === ps.id && b.status === "open");
        const needB = this.budgetOn(ps.id);
        const recMiss = s.receipts.filter(x => x.supNo === ps.id && x.status === "missing");
        const docReqs = s.docRequests.filter(x => x.sup === ps.id && x.status === "pending");
        const ptabs = [{ id: "home", l: "בית" }, { id: "new", l: "דרישה חדשה" }, { id: "reqs", l: "הדרישות שלי" }, { id: "docs", l: "מסמכים" }];
        return {
          portal: {
            name: ps.name, id: ps.id, statusLabel: this.supStatusMeta(ps.status)[0], statusStyle: this.pill(ps.status === "active" ? "ok" : "warn"),
            owner: ps.owner, terms: ps.terms, email: ps.email, initials: this.initials(ps.name),
            paidTotal: ps.cur === "USD" ? USD(ps.paid) : NIS(ps.paid), last: ps.last,
            openCount: myReqs.filter(r => r.status !== "paid").length,
            needBudget: needB, noBudget: needB && open.length === 0, hasProjects: open.length > 0,
            budgets: open.map((b, i) => ({ project: b.project, month: b.month, left: NIS(b.budget - b.used), total: NIS(b.budget), pct: Math.round((b.used / b.budget) * 100), barStyle: "display:block;height:100%;border-radius:3px;background:" + (b.used >= b.budget ? "var(--bad)" : "var(--brand)") + ";width:" + Math.min(100, Math.round((b.used / b.budget) * 100)) + "%", value: String(i), label: b.project + " · יתרה " + NIS(b.budget - b.used) })),
            reqs: myReqs.map(r => ({ id: r.id, invoice: r.invoice, month: r.month, amount: this.money(r), label: stLabel(r.status)[0], style: this.pill(stLabel(r.status)[1]) })),
            reqsEmpty: myReqs.length === 0,
            alerts: [].concat(
              recMiss.map(x => ({ tone: "warn", text: "חסרה חשבונית מס/קבלה עבור תשלום " + x.payId + " (" + x.amount + ")", act: () => this.setState({ screen: "supplierUpload", recDone: false, rec: { ...s.rec, supNo: ps.id, payId: x.payId, amount: x.amount } }), cta: "העלאה" })),
              docReqs.map(x => ({ tone: "info", text: "החברה ביקשה ממך: " + x.type + " עבור " + x.period, act: () => this.setState({ screen: "supplierUpload", recDone: false, rec: { ...s.rec, supNo: ps.id } }), cta: "העלאה" })),
              myReqs.filter(r => r.status === "changes").map(r => ({ tone: "bad", text: "נדרש תיקון בדרישה " + r.id, act: () => this.setState({ portalTab: "reqs" }), cta: "צפייה" }))
            ).map(a => ({ ...a, style: "display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:var(--r-s);font-size:12.5px;background:" + TONE[a.tone][0] + ";color:" + TONE[a.tone][1] })),
            tabs: ptabs.map(t => ({ label: t.l, style: "flex:1;border:0;cursor:pointer;padding:10px 4px;font-size:12.5px;background:transparent;border-bottom:2px solid " + (s.portalTab === t.id ? "var(--brand-solid)" : "transparent") + ";color:" + (s.portalTab === t.id ? "var(--ink)" : "var(--ink-3)") + ";font-weight:" + (s.portalTab === t.id ? "600" : "400"), pick: () => this.setState({ portalTab: t.id, portalDone: null, portalErr: "" }) })),
            tHome: s.portalTab === "home", tNew: s.portalTab === "new", tReqs: s.portalTab === "reqs", tDocs: s.portalTab === "docs",
            req: s.portalReq, err: s.portalErr, hasErr: !!s.portalErr, done: s.portalDone, isDone: !!s.portalDone, notDone: !s.portalDone,
            fileOn: s.portalReq.file, fileOff: !s.portalReq.file,
            vatShown: ps.cur === "ILS" && s.portalReq.amount ? "מע״מ 18%: " + NIS(Math.round((parseInt(String(s.portalReq.amount).replace(/[^0-9]/g, ""), 10) || 0) * 0.18)) : "",
            set: {
              budget: e => this.setState({ portalReq: { ...s.portalReq, budget: parseInt(e.target.value, 10) || 0 }, portalErr: "" }),
              invoice: e => this.setState({ portalReq: { ...s.portalReq, invoice: e.target.value }, portalErr: "" }),
              amount: e => this.setState({ portalReq: { ...s.portalReq, amount: e.target.value }, portalErr: "" }),
              desc: e => this.setState({ portalReq: { ...s.portalReq, desc: e.target.value } }),
              file: () => this.setState({ portalReq: { ...s.portalReq, file: !s.portalReq.file, invoice: s.portalReq.invoice || "INV-" + (4500 + reqs.length), amount: s.portalReq.amount || "12,400" }, portalErr: "" })
            },
            submit: () => this.submitPortal(),
            again: () => this.setState({ portalDone: null, portalTab: "reqs" }),
            supOptions: sups.filter(x => x.status === "active").map(x => ({ value: x.id, label: x.name })),
            pickSup: e => this.setState({ portalSup: e.target.value, portalTab: "home", portalDone: null, portalErr: "" }),
            docsList: [].concat(
              recMiss.map(x => ({ name: "חשבונית מס / קבלה · " + x.month, state: "חסר", style: this.pill("warn") })),
              s.receipts.filter(x => x.supNo === ps.id && x.status === "received").map(x => ({ name: x.kind + " " + x.docNo + " · " + x.month, state: "התקבל", style: this.pill("ok") }))
            ),
            uploadAny: () => this.setState({ screen: "supplierUpload", recDone: false, rec: { ...s.rec, supNo: ps.id } })
          }
        };
      })(),

      ...(() => {
        const fc = this.forecastData();
        const max = Math.max.apply(null, fc.rows.map(r => r.hi)) * 1.02;
        const min = Math.min.apply(null, fc.rows.map(r => r.lo)) * 0.95;
        const W = 600, H = 160, bw = (W - 56) / fc.rows.length;
        const y = v => 10 + (H - 10) * (1 - (v - min) / (max - min));
        const fcGrid = [0, 1, 2, 3].map(i => { const v = min + (max - min) * (i / 3); return { y: y(v).toFixed(1), ty: (y(v) + 3.5).toFixed(1), label: "₪" + Math.round(v / 1000) + "K" }; });
        const pts = fc.rows.map((r, i) => ({ x: 56 + bw * i + bw / 2, y: y(r.out), lo: y(r.lo), hi: y(r.hi) }));
        const sd = this.simData();
        const smax = Math.max.apply(null, sd.rows.map(r => Math.max(r.inflow, r.cost))) || 1;
        const sbw = 600 / sd.rows.length;
        const sp = this.state.sim;
        const sl = (k, min, max2, step, lbl, fmt) => ({ key: k, label: lbl, min, max: max2, step, value: sp[k], shown: fmt(sp[k]), on: e => this.setState({ sim: { ...this.state.sim, [k]: parseFloat(e.target.value) } }) });
        const tot = sd.rows.reduce((a, r) => ({ inflow: a.inflow + r.inflow, cost: a.cost + r.cost, cash: a.cash + r.cash }), { inflow: 0, cost: 0, cash: 0 });
        const worst = sd.rows.reduce((a, r) => r.cash < a.cash ? r : a, sd.rows[0]);
        return {
          fc: {
            rows: fc.rows.map(r => ({ label: r.label, out: NIS(r.out), range: NIS(r.lo) + " – " + NIS(r.hi) })),
            insights: fc.insights.map(x => ({ text: x.text, dot: "width:8px;height:8px;border-radius:50%;flex:none;margin-top:6px;background:" + ({ warn: "var(--warn)", bad: "var(--bad)", ok: "var(--ok)", info: "var(--brand)" })[x.tone] })),
            line: pts.map((p, i) => (i ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1)).join(" "),
            band: pts.map((p, i) => (i ? "L" : "M") + p.x.toFixed(1) + " " + p.hi.toFixed(1)).join(" ") + " " + pts.slice().reverse().map(p => "L" + p.x.toFixed(1) + " " + p.lo.toFixed(1)).join(" ") + " Z",
            dots: pts.map((p, i) => ({ x: p.x.toFixed(1), y: p.y.toFixed(1), label: fc.rows[i].label.split(" ")[0], ly: H + 20 })),
            grid: fcGrid,
            next: NIS(fc.rows[0].out), q4: NIS(fc.rows[0].out + fc.rows[1].out + fc.rows[2].out), half: NIS(fc.rows.reduce((a, r) => a + r.out, 0))
          },
          sim: {
            sliders: [
              sl("newClients", 0, 10, 1, "לקוחות חדשים בחודש", v => String(v)),
              sl("retainer", 5000, 40000, 1000, "ריטיינר ממוצע ללקוח חדש", v => NIS(v)),
              sl("churn", 0, 20, 1, "נטישת לקוחות בחודש", v => v + "%"),
              sl("supGrowth", -10, 15, 1, "שינוי חודשי בעלות ספקים", v => (v > 0 ? "+" : "") + v + "%"),
              sl("mediaChange", -50, 100, 5, "שינוי בתקציבי מדיה", v => (v > 0 ? "+" : "") + v + "%"),
              sl("usd", 3.2, 4.2, 0.05, "שער דולר", v => "₪" + Number(v).toFixed(2)),
              sl("delay", 0, 30, 5, "דחיית תנאי תשלום לספקים (ימים)", v => v + " ימים"),
              sl("months", 3, 12, 1, "טווח תכנון", v => v + " חודשים")
            ],
            bars: sd.rows.map((r, i) => ({
              x1: (sbw * i + sbw * 0.18).toFixed(1), x2: (sbw * i + sbw * 0.52).toFixed(1), w: (sbw * 0.3).toFixed(1),
              yi: (170 - (r.inflow / smax) * 150).toFixed(1), hi: ((r.inflow / smax) * 150).toFixed(1),
              yc: (170 - (r.cost / smax) * 150).toFixed(1), hc: ((r.cost / smax) * 150).toFixed(1),
              lx: (sbw * i + sbw / 2).toFixed(1), label: r.label
            })),
            rows: sd.rows.map(r => ({ label: r.label, inflow: NIS(r.inflow), cost: NIS(r.cost), cash: NIS(r.cash), cum: NIS(r.cum), pct: r.pct + "%", cashStyle: r.cash < 0 ? "color:var(--bad-ink)" : "color:var(--ink)", pctStyle: this.pill(r.pct < 0 ? "bad" : r.pct < 25 ? "warn" : "ok") })),
            totIn: NIS(tot.inflow), totCost: NIS(tot.cost), totCash: NIS(tot.cash),
            totCashStyle: "font-family:'Barlow Condensed',sans-serif;font-size:27px;direction:ltr;text-align:right;color:" + (tot.cash < 0 ? "var(--bad-ink)" : "var(--ok-ink)"),
            worst: worst.label + " · " + NIS(worst.cash),
            base: "בסיס: " + NIS(sd.baseIn) + " הכנסה ו־" + NIS(sd.baseCost) + " עלות ספקים בחודש, מלקוחות פעילים",
            reset: () => this.setState({ sim: { newClients: 2, retainer: 15000, churn: 4, supGrowth: 2, mediaChange: 0, usd: 3.67, delay: 0, months: 6 } }),
            save: () => { this.setState({ simSaved: [{ name: "תרחיש " + (this.state.simSaved.length + 1), cash: NIS(tot.cash), when: "עכשיו", p: { ...sp } }].concat(this.state.simSaved).slice(0, 4) }); this.showToast("התרחיש נשמר", "אפשר להשוות ולטעון אותו מחדש"); },
            saved: this.state.simSaved.map(x => ({ name: x.name, cash: x.cash, when: x.when, load: () => this.setState({ sim: { ...x.p } }) })),
            hasSaved: this.state.simSaved.length > 0
          }
        };
      })(),

      adCl: (() => {
        const cl = s.clients.find(c => c.id === s.clientId) || s.clients[0];
        const a = this.adSpend(cl.id), bud = this.mediaBudget(cl);
        return {
          has: a.n > 0, none: a.n === 0, total: NIS(a.spend), budget: NIS(bud), plats: a.plats,
          pct: bud ? Math.round(a.spend / bud * 100) + "%" : "—", over: bud > 0 && a.spend > bud,
          barStyle: "display:block;height:100%;border-radius:3px;background:" + (a.spend > bud ? "var(--bad)" : "var(--brand)") + ";width:" + (bud ? Math.min(100, Math.round(a.spend / bud * 100)) : 0) + "%",
          list: a.list.map(x => ({ name: x.name, spend: NIS(x.spend), letter: x.plat === "meta" ? "M" : "G", style: "display:inline-grid;place-items:center;width:20px;height:20px;border-radius:5px;font-size:10px;font-weight:700;flex:none;background:" + (x.plat === "meta" ? "var(--brand-100)" : "var(--ok-bg)") + ";color:" + (x.plat === "meta" ? "var(--brand-800)" : "var(--ok-ink)") })),
          go: this.go("ads")
        };
      })(),
      metaCl: (() => {
        const cl = s.clients.find(c => c.id === s.clientId) || s.clients[0];
        const m = s.meta[cl.id];
        const bud = this.mediaBudget(cl);
        return {
          on: !!m, off: !m,
          name: m ? m.name : "", acct: m ? m.acct : "", synced: m ? m.synced : "",
          spend: m ? NIS(m.spend) : "", budget: NIS(bud),
          pct: m && bud ? Math.round((m.spend / bud) * 100) + "%" : "—",
          barStyle: "display:block;height:100%;border-radius:3px;background:" + (m && m.spend > bud ? "var(--bad)" : "var(--brand)") + ";width:" + (m && bud ? Math.min(100, Math.round((m.spend / bud) * 100)) : 0) + "%",
          over: !!m && m.spend > bud,
          open: () => this.setState({ metaModal: true }),
          sync: () => { this.setState({ meta: { ...s.meta, [cl.id]: { ...m, synced: "עכשיו", spend: m.spend + 1240 } } }); this.showToast("סנכרון Meta", m.name + " · ההוצאה עודכנה"); },
          disconnect: () => { const x = { ...s.meta }; delete x[cl.id]; this.setState({ meta: x }); this.showToast("החשבון נותק", "הניצול יחזור להזנה ידנית"); }
        };
      })(),
      metaModal: {
        shown: s.metaModal,
        close: () => this.setState({ metaModal: false }),
        accts: [
          { id: "act_331200917", name: "Magen Digital · Leads", bm: "Nordia Digital BM", spend: "₪38,900 החודש" },
          { id: "act_441009921", name: "Taam Habait · Stores", bm: "Nordia Digital BM", spend: "₪51,200 החודש" },
          { id: "act_550019002", name: "Campus Learning · Always-on", bm: "Nordia Digital BM", spend: "₪22,400 החודש" }
        ].map(a => ({ ...a, pick: () => this.setState({ metaPick: a.id }), style: "display:flex;align-items:center;gap:11px;width:100%;text-align:right;padding:11px 12px;border-radius:var(--r-s);cursor:pointer;background:var(--surface);border:1.5px solid " + (s.metaPick === a.id ? "var(--brand-solid)" : "var(--line)"), dot: "width:16px;height:16px;border-radius:50%;flex:none;border:1.5px solid " + (s.metaPick === a.id ? "var(--brand-solid)" : "var(--line-2)") + ";box-shadow:inset 0 0 0 3px var(--surface);background:" + (s.metaPick === a.id ? "var(--brand-solid)" : "var(--surface)") })),
        connect: () => this.connectMeta(s.clientId)
      },

      actRows: [
        { key: "approve", label: "אישור דרישות תשלום" }, { key: "pay", label: "סימון כשולם / מרוכז" },
        { key: "editBank", label: "אימות ושינוי פרטי בנק" }, { key: "invite", label: "הזמנת ספקים" },
        { key: "export", label: "ייצוא נתונים" }, { key: "editBudget", label: "עריכת תקציבים" },
        { key: "manageUsers", label: "ניהול משתמשים" }, { key: "useAi", label: "שימוש בצ׳אט AI" }
      ].map(row => ({
        label: row.label,
        cells: this.roleDefs().map(r => {
          const on = this.can(row.key, r.id);
          return {
            style: "cursor:pointer;border:0;width:38px;height:22px;border-radius:999px;position:relative;background:" + (on ? "var(--brand-solid)" : "var(--fill-2)"),
            knobStyle: "position:absolute;top:3px;" + (on ? "left:3px" : "right:3px") + ";width:16px;height:16px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
            toggle: () => this.setState({ actPerms: { ...s.actPerms, [r.id]: { ...s.actPerms[r.id], [row.key]: !on } } })
          };
        })
      })),
      setTabUsers: s.settingsTab === "users",
      userRows: s.users.map((u, i) => {
        const rd = this.roleDefs().find(r => r.id === u.role) || {};
        const nOver = Object.keys(u.over).length;
        return {
          name: u.name, email: u.email, role: u.role, roleHe: rd.he, last: u.last, initials: this.initials(u.name),
          avatarBg: this.avatarTone(i)[0], avatarInk: this.avatarTone(i)[1],
          mfaLabel: u.mfa ? "MFA פעיל" : "ללא MFA", mfaStyle: this.pill(u.mfa ? "ok" : "warn"),
          stLabel: u.status === "active" ? "פעיל" : "הוזמן", stStyle: this.pill(u.status === "active" ? "ok" : "neutral"),
          overLabel: nOver ? nOver + " חריגות מהתפקיד" : "לפי התפקיד",
          rowStyle: s.userSel === u.id ? "background:var(--brand-50)" : "",
          sel: () => this.setState({ userSel: u.id }),
          setRole: e => { this.setState({ users: s.users.map(x => x.id !== u.id ? x : { ...x, role: e.target.value }) }); this.showToast("התפקיד עודכן", u.name + " → " + (this.roleDefs().find(r => r.id === e.target.value) || {}).he + " · נרשם ב־Audit Log"); },
          viewAs: () => this.setState({ viewAs: u.role, settingsTab: "perms" })
        };
      }),
      roleOptions: this.roleDefs().map(r => ({ value: r.id, label: r.he })),
      userSelected: (() => {
        const u = s.users.find(x => x.id === s.userSel) || s.users[0];
        const rd = this.roleDefs().find(r => r.id === u.role) || {};
        const acts = [["approve", "אישור דרישות"], ["pay", "ביצוע תשלום"], ["editBank", "פרטי בנק"], ["invite", "הזמנת ספקים"], ["export", "ייצוא"], ["editBudget", "עריכת תקציבים"], ["useAi", "צ׳אט AI"]];
        return {
          name: u.name, roleHe: rd.he,
          screens: this.screenDefs().map(sc => { const v = this.lvl(sc.id, u.role); return { label: sc.label, v: v === "full" ? "מלא" : v === "read" ? "צפייה" : "מוסתר", style: this.pill(v === "full" ? "ok" : v === "read" ? "info" : "neutral") }; }),
          acts: acts.map(a => {
            const base = this.can(a[0], u.role);
            const ov = u.over[a[0]];
            const eff = ov === undefined ? base : ov;
            return {
              label: a[1], note: ov === undefined ? "לפי התפקיד" : "חריגה אישית",
              noteStyle: "display:block;font-size:11px;color:" + (ov === undefined ? "var(--ink-3)" : "var(--warn-ink)"),
              style: "cursor:pointer;border:0;width:38px;height:22px;border-radius:999px;position:relative;flex:none;background:" + (eff ? "var(--brand-solid)" : "var(--fill-2)"),
              knobStyle: "position:absolute;top:3px;" + (eff ? "left:3px" : "right:3px") + ";width:16px;height:16px;border-radius:50%;background:var(--surface);box-shadow:var(--sh-1)",
              toggle: () => {
                const over = { ...u.over };
                if (!eff === base) delete over[a[0]]; else over[a[0]] = !eff;
                this.setState({ users: s.users.map(x => x.id !== u.id ? x : { ...x, over }) });
              }
            };
          }),
          reset: () => this.setState({ users: s.users.map(x => x.id !== u.id ? x : { ...x, over: {} }) })
        };
      })(),
      inviteUser: () => { this.setState({ users: s.users.concat([{ id: "U" + (s.users.length + 1), name: "משתמש חדש", email: "new@nordia.co.il", role: "viewer", mfa: false, last: "—", status: "invited", over: {} }]) }); this.showToast("הזמנה נשלחה", "המשתמש יתבקש להגדיר MFA בכניסה הראשונה"); },

      counts: {
        requests: reqs.length, myApprovals: pendingMine.length, finance: ready.length, exceptions: exList.length,
        suppliers: sups.length,
        activeSuppliers: sups.filter(x => x.status === "active").length,
        onboarding: sups.filter(x => ["invited", "onboarding", "missing", "review", "signature"].indexOf(x.status) >= 0).length,
        hold: sups.filter(x => ["hold", "blocked"].indexOf(x.status) >= 0).length,
        docsAttention: docsAll.filter(d => d.state === "bad" || d.state === "warn").length
      },
      pill: { ok: this.pill("ok"), warn: this.pill("warn"), danger: this.pill("bad"), info: this.pill("info"), neutral: this.pill("neutral") },
      kpis, chart, donut, cashflow, sla, activity, expiringDocs, myQueue,
      exHigh: exList.filter(e => e.sev === "bad").length,
      todayEmpty: false,
      todayTasks: (() => {
        const ic = { ok: ["var(--ok-bg)", "var(--ok-ink)"], warn: ["var(--warn-bg)", "var(--warn-ink)"], bad: ["var(--bad-bg)", "var(--bad-ink)"], info: ["var(--brand-100)", "var(--brand-800)"] };
        const unassigned = s.campaigns.filter(x => !x.client && s.adConns[x.plat].on).length;
        return [
          { n: pendingMine.length, label: "דרישות ממתינות לאישורך", scr: "approvals", tone: "warn", go: this.go("approvals") },
          { n: s.suppliers.filter(x => x.status === "review").length, label: "ספקים חדשים ממתינים לאישור", scr: "suppliers", tone: "info", go: () => this.setState({ screen: "suppliers", view: "pending", page: 1 }) },
          { n: ready.length, label: "תשלומים מוכנים לביצוע", scr: "finance", tone: "info", go: this.go("finance") },
          { n: exList.filter(e => e.sev === "bad").length, label: "חריגות בחומרה גבוהה", scr: "exceptions", tone: "bad", go: this.go("exceptions") },
          { n: s.receipts.filter(x => x.status === "missing").length, label: "קבלות חסרות אחרי תשלום", scr: "receipts", tone: "warn", go: this.go("receipts") },
          { n: docsAll.filter(d => d.state === "bad" || d.state === "warn").length, label: "אישורים שפגו או עומדים לפוג", scr: "documents", tone: "warn", go: this.go("documents") },
          { n: unassigned, label: "קמפיינים לא משויכים ללקוח", scr: "ads", tone: "warn", go: this.go("ads") }
        ].filter(t => t.n > 0 && this.lvl(t.scr) !== "none").map(t => ({ ...t, n: String(t.n), numStyle: "min-width:30px;height:30px;padding:0 7px;border-radius:8px;display:grid;place-items:center;font-family:'Barlow Condensed',sans-serif;font-size:18px;flex:none;background:" + ic[t.tone][0] + ";color:" + ic[t.tone][1] }));
      })(),
      exceptionsTop: exList.slice(0, 4).map(e => ({ title: e.title, meta: e.entity, age: e.age, iconBg: e.iconBg, iconInk: e.iconInk, open: this.go("exceptions") })),
      queueEmpty: myQueue.length === 0 && !s.loading,
      queueReady: myQueue.length > 0 && !s.loading,
      loading: s.loading,
      skeletons: [{ w1: "42%", w2: "58%" }, { w1: "36%", w2: "48%" }, { w1: "52%", w2: "40%" }, { w1: "30%", w2: "56%" }],
      approvedToday: 12 + s.handled.length,
      refresh: () => { this.setState({ loading: true }); clearTimeout(this._r); this._r = setTimeout(() => this.setState({ loading: false }), 1100); },

      query: s.query, onQuery: e => this.setState({ query: e.target.value }),
      hasQuery: q.length > 0, searchResults: hits, searchSummary: hits.length + " תוצאות · Enter לחיפוש מלא",

      userMenuOpen: s.userMenu,
      toggleUserMenu: () => this.setState({ userMenu: !s.userMenu }),
      userMenu: [
        { label: "הפרופיל שלי", hint: "", act: () => this.showToast("פרופיל", "עריכת פרטי משתמש והתראות") },
        { label: "הגדרת ממלא מקום", hint: "כבוי", act: () => this.showToast("ממלא מקום", "אישורים יועברו לאורי כהן בזמן היעדרות") },
        { label: "החלפת ארגון", hint: "2", act: () => this.showToast("החלפת ארגון", "נורדיה דיגיטל · נורדיה תפעול") },
        { label: "הגדרות מערכת", hint: "", act: this.go("settings") },
        { label: "יציאה", hint: "", act: () => this.showToast("יציאה", "התנתקת מהחשבון") }
      ],

      rangeMonth: s.range === "month", rangeQuarter: s.range === "quarter", rangeYear: s.range === "year",
      setRangeMonth: () => this.setState({ range: "month" }), setRangeQuarter: () => this.setState({ range: "quarter" }), setRangeYear: () => this.setState({ range: "year" }),

      toast: { shown: !!s.toast, title: s.toast ? s.toast.title : "", body: s.toast ? s.toast.body : "" },
      hideToast: () => this.setState({ toast: null }),

      isDark: s.theme === "dark",
      chatLight: s.theme !== "dark",
      themeLabel: s.theme === "dark" ? "מצב בהיר" : "מצב כהה",
      toggleTheme: () => this.setState({ theme: s.theme === "dark" ? "light" : "dark", userMenu: false }, () => this.applyTheme()),

      chatOpen: s.chatOpen,
      chatClosed: !s.chatOpen,
      openChat: () => this.setState({ chatOpen: true }),
      closeChat: () => this.setState({ chatOpen: false }),
      chatInput: s.chatInput,
      onChatInput: e => this.setState({ chatInput: e.target.value }),
      onChatKey: e => { if (e.key === "Enter") this.chatSend(); },
      chatSend: () => this.chatSend(),
      chatMsgs: s.chatMsgs.map(m => ({
        text: m.text, isUser: m.role === "user", isAi: m.role === "ai",
        bullets: m.bullets || [],
        hasLink: !!m.link, linkLabel: m.link ? m.link.label : "",
        linkAct: m.link ? () => this.setState({ screen: m.link.screen, supId: m.link.supId || s.supId, query: "" }) : () => {},
        rowStyle: m.role === "user" ? "display:flex;justify-content:flex-start;gap:9px" : "display:flex;gap:9px",
        bubbleStyle: m.role === "user"
          ? "max-width:86%;background:var(--brand-solid);color:var(--on-brand);border-radius:12px 12px 4px 12px;padding:9px 12px;font-size:12.5px;line-height:1.65"
          : "max-width:92%;background:var(--fill);color:var(--ink);border-radius:12px 12px 12px 4px;padding:11px 13px;font-size:12.5px;line-height:1.7"
      })),
      chatSuggestions: [
        "מה מחכה לאישור שלי?",
        "מי הספק ששולם לו הכי הרבה?",
        "מתי היה התשלום האחרון לטכנופלו?",
        "איפה נמצאים החוזים?",
        "איך יוצרים מרוכז תשלומים?"
      ].map(t => ({ label: t, act: () => this.chatSend(t) }))
    };
  }
}
