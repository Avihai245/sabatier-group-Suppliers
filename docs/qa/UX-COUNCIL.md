# Payrail — usability council (UI/UX, daily simplicity, supplier side) and supplier-side security

The owner asked for a council dedicated to one question: **is the system simple for daily use — inside the company and for
suppliers — and is the supplier side safe from a back door?** The council's rulings were binding: the chair decided every
finding, the changes were implemented, and the members re-tested the result.

## Members

| Member | Scope | Personas |
|---|---|---|
| U1 | Daily money work: requests, approvals, finance desk, batches, exceptions | finance team, finance manager, department manager |
| U2 | Suppliers, onboarding, documents, contracts and e-signature | vendor manager, legal |
| U3 | Visual consistency, RTL / English, phone and desktop layouts, accessibility, copy | all screens |
| U4 | Day one without training: menus, dashboards, help, users and permissions, management views | admin, CEO, CFO, client manager |
| P1 | Supplier experience on phone and desktop: sign-in, invoice submission, tracking, receipts, documents, bank change, onboarding, signing | supplier |
| P2 | Penetration test of everything a supplier can reach (authorized, isolated instance) | attacker with a supplier account / a link |

Each member worked on its own production build with its own freshly seeded database, through the real browser
(Playwright, Hebrew and English, 1440×900 / 1280×800 / 390×844), and checked results in the database.

## Round 1 — verdicts

| Member | Verdict | Most important findings |
|---|---|---|
| U1 | APPROVE WITH CONDITIONS | a staff-entered request returned for changes went to the supplier, not the clerk; one-click and bulk approve on stale warnings; exception screen pre-selected "approve anyway"; contradictory signals |
| U2 | APPROVE WITH CONDITIONS | sending a one-off PDF needed a template detour (~13 actions); home page hid the user's own signatures and approvals; contradicting bank / payment / agreement messages; false "bank imported" banner |
| U3 | APPROVE WITH CONDITIONS | phone layout of approver screens broken (sideways scroll, decision 2,400px down); no 404 / error / loading screens; 20-item menu; English jargon breaking RTL text order |
| U4 | APPROVE WITH CONDITIONS | every role got the same 13–20-item finance menu; user edit dialog could silently revert a role; organisation-wide activity feed (incl. permission changes) on every dashboard |
| P1 | APPROVE WITH CONDITIONS | internal status words for suppliers; invoice auto-fill failed on common Hebrew layouts; login could silently stop sending codes; onboarding asked for the withholding rate and listed only 5 banks |
| P2 | APPROVE WITH CONDITIONS | **no back door**: portal ↔ internal isolation, per-supplier scoping, token strength, upload handling all held. Medium: file downloads ignored revoked portal access. Low: unverified contact e-mails, `unsafe-inline` scripts, login-timing enumeration |

## What changed (all chair rulings implemented)

**Supplier-side security** — portal file downloads honour revoked access and revocation signs the supplier out; equal-time
login-code answers plus a per-address limiter applied identically to unknown addresses; the supplier's main address is alerted
when a sign-in contact is added; per-request nonce Content-Security-Policy (no inline scripts); `?next=` after login limited to
the portal; staff-entered requests cannot be "fixed" from the portal.

**Daily work inside the company**
- Role-based menus: admin 20 → 13 (+ collapsed "ניהול"), CEO 13 → 6, CFO 17 → 7, client manager 15 → 5; view-only screens under
  "עוד"; badges only where the user can act; reports / analytics / forecast / calendar merged into "דוחות ותובנות", ads and media
  budgets into "מדיה", partnerships into a Clients tab.
- Every dashboard starts with **"ממתין לך"** — the user's own approvals, signatures, supplier reviews, documents, exceptions —
  each row opening its action; one tile row per role; "סה״כ פתוח לספקים" for CEO / CFO; "אין משימות שלך היום" when clear.
- Approving is risk-aware: live warnings and open exceptions on every queue row, a confirmation for flagged or bulk approvals
  ("לאשר 3 דרישות · ₪101,962? (2 עם אזהרות)"), no pre-selected exception decision, side-by-side duplicate comparison.
- A staff-entered request returned for changes goes back to the person who entered it, with "עריכה והגשה מחדש".
- New request: supplier blockers shown the moment a supplier is picked; budgets with ₪ and owner.
- Batches: readable bank-file preview, status updates after export with the next step.
- Contracts: **"העלאת PDF" inside "חוזה חדש"** (supplier → PDF → place fields → send, ~8 actions), "send from this template"
  on the template page, guided field placement, unsaved-changes guard, recipient and preview before sending, 4-column board.
- Suppliers: one consistent bank / payment / agreement message, sign-for-the-company from the supplier page, status changes
  behind a confirmed menu, document requests shown as sent, "ממתין לבדיקה" tab with approve / reject per row.
- Users and roles: the edit dialog always reflects the saved role and confirms role changes; row actions always visible;
  one role at a time with a single save; plain integration status first, technical detail under "למפתחים".
- Hebrew 404 / error / loading screens; per-role help page and first-day welcome card; skip link, dialog focus handling,
  labelled header buttons, AA contrast; phone layouts with cards and a sticky decision bar; jargon removed (SLA, Owner,
  Audit Log, MFA, Batch, workflow) and singular / plural forms.

**Supplier side**
- Statuses in the supplier's words ("בבדיקת החברה · שלב 1 מתוך 2 · אצל נועם", "אושרה · צפוי להיות משולם עד 31.12"), an
  expected payment date on the success screen and list, a "צפוי להיכנס" figure on the home page.
- Invoice reading handles Hebrew layouts in both visual orders (11 / 11 fixtures vs 4 / 11 before), honest wording for photos,
  "זוהו … · יש להשלים …"; the submission form scrolls to the first problem and states the real reason; projects filtered by month.
- Login: clear "too many codes" message, resend timer, auto-submit, branded code e-mail naming the company.
- Onboarding: no tax-rate questions, all Israeli banks + "בנק אחר", required-document tags, upload on pick, review before signing.
- Receipts: invoice / withheld / transferred breakdown, gross amount by default, prefilled from the file.
- E-mails: "קיבלנו את דרישה …" on submit, bilingual notices linking to the request, bank-change alerts to all contacts.

## Round 2 — re-verification on the merged build

| Member | Verdict | Round-1 findings | New issues |
|---|---|---|---|
| U1 | **APPROVE** | 4 / 4 High fixed; 11 fixed, 5 partly, 2 not (Low) | 3 Medium, 3 Low (all addressed in the polish round) |
| U2 | **APPROVE** | 21 / 23 fixed, 2 partly | 2 Medium, 5 Low (polish round) |
| U3 | **APPROVE WITH CONDITIONS** — none before go-live | all 7 High fixed or mostly fixed | 3 Medium, 7 Low (polish round) |
| U4 | **APPROVE** — "a new admin, CEO, CFO or client manager can manage on day one without training" | 4 / 4 High fixed | 1 Medium, 5 Low (fixed) |
| P1 | **APPROVE** | 19 / 22 fixed, 2 partly, 1 solved by ruling | 7 Low (polish round) |
| P2 | **APPROVE** — no back door, nothing before go-live | P2-1, P2-3, P2-4 fixed; P2-2 mitigated (accepted) | none |

Speed (round 2): pages 0.6–1.0 s in the browser, server render 17–97 ms; supplier screens 63–200 ms; invoice reading ~0.9 s.

Accepted by the chair (not changed): a newly added supplier contact can request a login code without separate approval — only a
signed-in supplier user can add one, the code still goes to that address, and the supplier's main address is alerted. A missing
record inside the app shows the Hebrew "not found" page with HTTP status 200 (streaming with a loading screen); internal app, no
effect on users.

## Polish round and final suites

The chair then ruled that every remaining Medium and Low item is done now rather than after go-live (three polish batches):
- **Internal app** — live warnings everywhere (dashboard and payments list too); VAT follows the amount when a request is
  edited and resubmitted, and the page refreshes at once; overdue and approval-deadline exceptions close automatically when the
  request is paid, cancelled, rejected or credited; USD amounts in bulk confirmation; "תשלומים לביצוע" first for the finance team;
  bank-change fields that differ are highlighted; supplier list as cards on phones; remaining jargon, plural and ₪ fixes;
  "מיידי" for immediate payment terms everywhere.
- **Suppliers & contracts** — the onboarding review shows its outcome at once; agreement status, stored note and welcome e-mail
  follow the real contract status; the PDF flow's step 3 is labelled and focused; template variables shown as Hebrew tokens;
  "חסום לתשלום" whenever no verified bank account; English document names.
- **Supplier side** — "1:00" resend timer; one error toast per form; the public receipt link reads the file like the portal;
  duplicate explanation always names the supplier's own earlier invoice; warning when a receipt amount differs from the invoice;
  bank-change e-mail wording.

P2 re-tested the polish build (new public receipt-reading action, receipt changes, duplicate explanation, e-mail escaping,
back-door regression): **APPROVE — no back door, nothing before go-live.**

Final automated suites on the final build (production build, fresh seed before each):

| Suite | Result |
|---|---|
| `qa:smoke` — every screen × every role | 28 / 28 · navigation median 661 ms, p95 910 ms |
| `qa:perms` — users and per-user screen access | 25 / 25 |
| `qa:esign` — e-signature incl. "upload PDF and send" | 41 / 41 |
| `qa:portal` — supplier journey on a phone | 29 / 29 |
| `qa:extract` — invoice reading, Hebrew and English layouts | 11 / 11 |
| `tsc`, `eslint`, `next build` | clean, 0 errors, succeeds |

## Sign-off

| Member | Final verdict |
|---|---|
| U1 Daily money work | **APPROVE** |
| U2 Suppliers & contracts | **APPROVE** |
| U3 Visual, accessibility, phone | **APPROVE** (its conditions were all post-go-live and are now done) |
| U4 Day one / management | **APPROVE** |
| P1 Supplier experience | **APPROVE** |
| P2 Supplier-side security | **APPROVE** (rounds 1, 2 and the polish build) |

**The usability council signs off: the system is simple for daily use inside the company and for suppliers, and the supplier
side has no back door.** Go-live remains subject to the deployment and business conditions G1–G9 in
[PRODUCTION-SIGNOFF.md](PRODUCTION-SIGNOFF.md).
