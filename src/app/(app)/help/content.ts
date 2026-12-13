// "What you do here on a normal day", per role (Hebrew + English). Each bullet may point at the screen it is about.
import type { Role } from "@/lib/perms";

/** Text in [brackets] is a keyboard shortcut (shown as a key); a keyboard-only bullet is hidden on touch screens. */
export type HelpBullet = { he: string; en: string; href?: string; keyboard?: boolean };
export const HELP: Record<Role, HelpBullet[]> = {
  admin: [
    { he: "בודקים ב״ממתין לך״ בלוח הבקרה מה מחכה להחלטה שלך — אישורים, חריגות, חתימות.", en: "Check “Waiting for you” on the dashboard: approvals, exceptions and signatures that need you.", href: "/" },
    { he: "מזמינים משתמשים, קובעים תפקיד ומסכים לכל אחד, ומגדירים ממלא מקום בחופשה.", en: "Invite users, set each one's role and screens, and set a stand-in for vacations.", href: "/settings/users" },
    { he: "בונים את שרשרת האישורים: מי מאשר, מאיזה סכום, ומה קורה בחריגה.", en: "Build the approval chain: who approves, from which amount, and what happens on an exception.", href: "/settings/workflow" },
    { he: "עוקבים אחרי חיבורים חיצוניים (קארדקום, פרסום, Slack) ובודקים שאין דחיות.", en: "Watch outside connections (Cardcom, ad platforms, Slack) and check nothing is being rejected.", href: "/settings/integrations" },
    { he: "בודקים ביומן הביקורת שינויים רגישים — פרטי בנק, הרשאות, ייצוא.", en: "Review sensitive changes in the audit log: bank details, permissions, exports.", href: "/audit" },
  ],
  vendor: [
    { he: "פותחים את ״ממתין לך״: ספקים שסיימו קליטה ומחכים לאישורך, מסמכים לבדיקה וחוזים לחתימה.", en: "Open “Waiting for you”: suppliers who finished onboarding, documents to review and contracts to sign.", href: "/" },
    { he: "מזמינים ספק חדש — הוא ממלא את הפרטים, הבנק והמסמכים בעצמו בפורטל.", en: "Invite a new supplier: they fill in their details, bank and documents themselves in the portal.", href: "/suppliers/invite" },
    { he: "שולחים חוזה לחתימה (מתבנית או מ־PDF קיים) ועוקבים אחרי מי שעוד לא חתם.", en: "Send a contract for signature (from a template or an existing PDF) and follow up on who hasn't signed.", href: "/contracts" },
    { he: "מטפלים במסמכי ספקים חסרים או שפג תוקפם — בקשה לספק נשלחת בלחיצה.", en: "Handle missing or expired supplier documents: a request to the supplier is one click.", href: "/documents" },
  ],
  dept: [
    { he: "מאשרים, מחזירים לתיקון או דוחים דרישות תשלום שממתינות לך — כל החלטה עם נימוק.", en: "Approve, return for correction or reject the payment requests waiting for you, each with a reason.", href: "/approvals" },
    { he: "שימו לב לאזהרות האדומות לפני אישור: כפילות, סכום חריג או מסמך חסר.", en: "Mind the red warnings before approving: duplicates, unusual amounts or a missing document.", href: "/approvals" },
    { he: "בודקים את מצב הדרישות של המחלקה שלך ומתי ישולמו.", en: "Check where your department's requests stand and when they'll be paid.", href: "/payments" },
    { he: "יוצאים לחופשה? בקשו ממנהל המערכת להגדיר ממלא מקום כדי שהאישורים לא ייתקעו.", en: "Going on vacation? Ask the admin to set a stand-in so approvals don't get stuck." },
  ],
  finmgr: [
    { he: "מאשרים את הדרישות שהגיעו לשלב שלך ומחליטים בחריגות פתוחות.", en: "Approve the requests that reached your step and decide open exceptions.", href: "/approvals" },
    { he: "מאמתים שינויי פרטי בנק — תמיד בטלפון לספק, מול המספר שבתיק.", en: "Verify bank detail changes: always by phone to the supplier, using the number on file.", href: "/exceptions" },
    { he: "בונים אצוות תשלום מהדרישות המוכנות, מייצאים קובץ לבנק ומסמנים כשולם.", en: "Build payment batches from ready requests, export the bank file and mark them paid.", href: "/finance" },
    { he: "עוקבים אחרי קבלות חסרות אחרי תשלום ותזרים 14 הימים הקרובים.", en: "Follow missing receipts after payment and the next 14 days of outflow.", href: "/receipts" },
  ],
  finteam: [
    { he: "פותחים את ״ביצוע תשלומים״ ורואים מה מוכן לתשלום היום.", en: "Open “Payment execution” and see what's ready to pay today.", href: "/finance" },
    { he: "בונים אצוות תשלום, מייצאים קובץ לבנק ומסמנים כשולם אחרי ההעברה.", en: "Build a payment batch, export the bank file and mark it paid after the transfer.", href: "/finance/batches" },
    { he: "מטפלים בחריגות: כפילויות, תשלומים שנכשלו ומסמכים חסרים.", en: "Handle exceptions: duplicates, failed payments and missing documents.", href: "/exceptions" },
    { he: "דואגים שלכל תשלום תגיע קבלה או חשבונית מס — תזכורת לספק נשלחת בלחיצה.", en: "Make sure every payment gets a receipt or tax invoice: a reminder to the supplier is one click.", href: "/receipts" },
  ],
  clientmgr: [
    { he: "משייכים קמפיינים חדשים ללקוח כדי שההוצאה תיספר בתקציב המדיה שלו.", en: "Assign new campaigns to a client so their spend counts in that client's media budget.", href: "/ads" },
    { he: "בודקים לקוחות בהפסד או קרובים להפסד, וחיובים שנכשלו בקארדקום.", en: "Check clients at or near a loss, and Cardcom charges that failed.", href: "/clients" },
    { he: "עוקבים אחרי ניצול תקציבי המדיה של החודש (למורשים בלבד).", en: "Follow this month's media budget use (authorized users only).", href: "/media-budgets" },
    { he: "מוציאים דוח רווחיות לקוחות לישיבה או ללקוח.", en: "Export a client profitability report for a meeting or a client.", href: "/reports" },
  ],
  viewer: [
    { he: "צופים במצב הספקים, הדרישות והחוזים — בלי אפשרות לשנות.", en: "View suppliers, requests and contracts, without changing anything.", href: "/suppliers" },
    { he: "מוציאים דוחות ותובנות על ההוצאה.", en: "Pull reports and insights on spend.", href: "/reports" },
    { he: "צריכים לפעול? פנו למנהל המערכת להרחבת ההרשאות.", en: "Need to act? Ask the admin to extend your access." },
  ],
  cfo: [
    { he: "מאשרים דרישות גדולות שהגיעו לשלב שלך — הסכום והאזהרות מופיעים לפני ההחלטה.", en: "Approve large requests that reached your step: amount and warnings are shown before you decide.", href: "/approvals" },
    { he: "מסתכלים על ״סה״כ פתוח לספקים״ ועל מה שבאיחור.", en: "Look at “Total open to suppliers” and what's overdue.", href: "/" },
    { he: "בודקים תחזית וסימולציה לחודשים הקרובים.", en: "Check the forecast and simulation for the coming months.", href: "/forecast" },
    { he: "עוברים על חריגות בחומרה גבוהה ומחליטים או מעבירים לאחראי.", en: "Go over high-severity exceptions and decide or hand them to the person in charge.", href: "/exceptions" },
  ],
  ceo: [
    { he: "מאשרים את מה שממתין לחתימתך — דרישות וחוזים — ישירות מ״ממתין לך״.", en: "Approve what waits for you, requests and contracts, straight from “Waiting for you”.", href: "/" },
    { he: "רואים בלוח הבקרה כמה פתוח לספקים וכמה מזה באיחור.", en: "See on the dashboard how much is open to suppliers and how much of it is overdue.", href: "/" },
    { he: "עוקבים אחרי רווחיות לקוחות ותחזית התזרים.", en: "Follow client profitability and the cash-flow forecast.", href: "/analytics" },
  ],
  legal: [
    { he: "חותמים על חוזים שממתינים לחתימתך — מופיעים ראשונים ב״ממתין לך״.", en: "Sign contracts waiting for your signature: they're first in “Waiting for you”.", href: "/" },
    { he: "בודקים חוזים שאצל הספק זמן רב ושולחים תזכורת.", en: "Check contracts that have been with the supplier a long time and send a reminder.", href: "/contracts" },
    { he: "בודקים ספקים עם מסמכי חובה חסרים או שפג תוקפם.", en: "Check suppliers with missing or expired required documents.", href: "/documents" },
    { he: "מאשרים דרישות שנשלחו אליך לבדיקה משפטית.", en: "Approve requests sent to you for legal review.", href: "/approvals" },
  ],
};

/** Shared tips for everyone. */
export const TIPS: HelpBullet[] = [
  { he: "חיפוש מהיר: [Ctrl K], ובמק [⌘K]. מחפשים ספק, דרישה, מספר חשבונית, לקוח או חוזה.", en: "Quick search: [Ctrl K], or [⌘K] on a Mac. Find a supplier, request, invoice number, client or contract.", keyboard: true },
  { he: "הפעמון למעלה מראה התראות שלא טופלו; התראה על משימה שכבר בוצעה מסומנת כנקראה אוטומטית.", en: "The bell shows notifications you haven't handled; one about a task already done is marked read automatically.", href: "/notifications" },
  { he: "מסכים שאתם רק צופים בהם נמצאים בתפריט תחת ״עוד״.", en: "Screens you can only view sit under “More” in the menu." },
  { he: "החלפת שפה ומצב תצוגה (בהיר / כהה) — בכפתורים בפס העליון.", en: "Language and display mode (light / dark): the buttons in the top bar." },
];
