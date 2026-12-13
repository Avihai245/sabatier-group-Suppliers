# Payrail — capability inventory and verification

Every capability of the system, how it was verified, and the result. Evidence sources:

- **smoke**: `npm run qa:smoke` (47 screens × 9 roles, public pages, unauthenticated access, API refusals).
- **esign**: `npm run qa:esign` (41 end-to-end checks of the e-signature feature, including "upload a PDF and send").
- **perms**: `npm run qa:perms` (25 end-to-end checks of users and per-user screen access).
- **portal**: `npm run qa:portal` (29 checks of the supplier journey on a phone). **extract**: `npm run qa:extract` (11 invoice-reading fixtures).
- **U1–U4, P1, P2**: the usability council and the supplier-side penetration test — see [UX-COUNCIL.md](UX-COUNCIL.md).
- **C1–C5**: council members (C1 suppliers & portal, C2 payments & finance, C3 clients / insight / settings / integrations / users, C4 security, C5 performance & stability). Their round-1 and round-2 findings and verdicts are in [PRODUCTION-SIGNOFF.md](PRODUCTION-SIGNOFF.md).

All automated suites run against a production build (`next build` + `next start`) on freshly seeded demo data.

Status key: **PASS** = verified working end to end. **PASS\*** = works, with a known limitation listed under "Open conditions" in the sign-off. **N/T** = not testable in this environment (stated why).

## 1. E-signature (digital contract signing)

| # | Capability | Evidence | Status |
|---|---|---|---|
| 1.1 | Upload a PDF as a contract template (or write the text) | esign | PASS |
| 1.2 | Field editor on the PDF pages: place fields by drag or click, move, resize, delete, multi-page | esign, screenshots | PASS |
| 1.3 | Field types: signature, full name, date, company ID, text to fill in, checkbox, fixed text | esign | PASS |
| 1.4 | Per field: who fills it — **the sender** (filled before sending, stamped on the document) or a signer (supplier / company / third party) | esign | PASS |
| 1.5 | Required / optional fields; field label shown to the signer | esign | PASS |
| 1.6 | Template saved and reloaded with all fields; editing the template later does not move fields of contracts already sent (snapshot) | esign | PASS |
| 1.7 | New contract: choose supplier + template, sender fills own fields (required ones enforced) | esign | PASS |
| 1.8 | Sending a contract from the supplier profile or from "suppliers without a contract" | esign | PASS |
| 1.9 | Signer receives a personal link; identity check by e-mail one-time code; wrong code refused; PDF refused before verification | esign | PASS |
| 1.10 | Signer sees only their own fields on the document, fills them, draws or types a signature; signing blocked until required fields are filled; the server also refuses a missing required field | esign | PASS |
| 1.11 | Sequential signing: supplier → company; later signers see earlier values; internal signer signs from `/contracts/[id]/sign` | esign | PASS |
| 1.12 | Final PDF: every party's values and signatures, audit page (who, when, IP, browser, verification method, document hash), SHA-256 stored and matching | esign | PASS |
| 1.13 | Signer receives the signed copy and can download it | esign | PASS |
| 1.14 | Decline with a reason → contract closed, sender notified, resend offered | esign | PASS |
| 1.15 | Reminders (counted, shown in tracking); resend rotates the link (old link stops working) | esign | PASS |
| 1.16 | **Tracking board (kanban)**: columns sent → opened → awaiting company → signed / declined, card per contract | esign | PASS |
| 1.17 | **Recipients list**: every recipient with sent / opened / signed / reminders; contract e-mail log; **suppliers who never received a contract** | esign | PASS |
| 1.18 | Permissions: roles without contracts access cannot read contracts or their PDFs | esign, smoke | PASS |
| 1.19 | Mobile signing (390 px) without horizontal overflow | esign | PASS |
| 1.20 | Legal status | — | PASS\* (ordinary electronic signature with audit trail and OTP; not a certificate-based "certified" signature under the Israeli Electronic Signature Law) |

## 2. Users and permissions

| # | Capability | Evidence | Status |
|---|---|---|---|
| 2.1 | Users screen: list, filter by status, search | perms, smoke | PASS |
| 2.2 | Invite a user (name, e-mail, role, language, approval limit, departments); validation | perms | PASS |
| 2.3 | **Choose specific screens per user** (Full / Read / Hidden per screen, wins over the role), at invite and on edit | perms, C3 | PASS |
| 2.4 | Hidden screens: removed from the menu; pages, exports, search results and file downloads refused by the server; dashboard hidden → user lands on the first visible screen | perms | PASS |
| 2.5 | Read access: no create/edit buttons, write pages refused | perms | PASS |
| 2.6 | Changes apply immediately to the user's open session | perms | PASS |
| 2.7 | Forged form values cannot store unknown screens or levels | perms | PASS |
| 2.8 | Reset to role; promoting to admin clears personal screens; admins always see everything | perms | PASS |
| 2.9 | Only an administrator can open Settings / Audit to someone else; nobody can change their own screens or role | perms (own row), code | PASS |
| 2.10 | Invitation e-mail → set password → signed in; used link stops working; invitations expire after 14 days; resend rotates the link | perms, C4 | PASS |
| 2.11 | Disable a user: all sessions signed out at once, sign-in refused, pending e-mail approval links revoked | perms, C4 | PASS |
| 2.12 | Roles matrix (screens / sensitive data / actions per role), personal action overrides, approval limits, delegate and away dates | smoke, C3 | PASS |
| 2.13 | Permission changes need password re-auth and are written to the audit log | perms | PASS |
| 2.14 | "View as" a role (admin) | smoke, C3 | PASS |
| 2.15 | MFA (TOTP) enrol, sign-in, disable; cannot be re-enrolled from a half-signed-in session; attempt limits | C3, C4 (rounds 1–3) | PASS |

## 3. Suppliers and supplier portal

| # | Capability | Evidence | Status |
|---|---|---|---|
| 3.1 | Supplier list: search (Hebrew/English, number, company ID, e-mail), views, filters, sorts, saved views, bulk actions | C1, smoke | PASS |
| 3.2 | CSV export (filtered / selected, bank masked without permission, formula-injection guard) | C1 | PASS\* (CSV only, no Excel) |
| 3.3 | Manual create with check-digit and duplicate checks; bank account → pending + dual control | C1 | PASS |
| 3.4 | Invite wizard and CSV import (validation, duplicates, invite mode) | C1 | PASS |
| 3.5 | Public onboarding wizard: 7 steps, autosave, resume on another device, documents, signature, Hebrew/English, mobile | C1 | PASS |
| 3.6 | Onboarding with "documents later": link stays open; supplier moves to review when documents arrive | C1 (rounds 2–3) | PASS |
| 3.7 | Internal review: return for completion, approve, reject | C1 | PASS |
| 3.8 | Supplier profile: 9 tabs, edit, contacts, notes, documents, budgets, recurring commitments, send contract | C1, smoke | PASS |
| 3.9 | Bank-account change with dual control (enterer ≠ verifier, re-auth, checklist; verifier who changed the supplier's contacts is refused) | C1, C2, C4 | PASS |
| 3.10 | Certificates (`/documents`): validity, expiry scan, requests, notify; new versions | C1 | PASS |
| 3.11 | Portal certificate uploads wait for internal approve / reject | C1 (round 3: approved version takes over "required") | PASS |
| 3.12 | Upload content check (magic bytes) on every upload path | C1, C4 | PASS |
| 3.13 | Supplier portal: e-mail OTP login, dashboard, requests with invoice extraction, receipts, messages, profile, bank change, mobile; no access to other suppliers' data | C1 | PASS |

## 4. Payments and finance

| # | Capability | Evidence | Status |
|---|---|---|---|
| 4.1 | Payment requests: list, views, filters, export | C2, smoke | PASS |
| 4.2 | New request: upload, numbering, VAT, withholding, due date; validation (duplicates, holds, expired documents, budgets, locked month, currency ILS/USD, total mismatch) | C2 | PASS |
| 4.3 | Approval chain from workflow rules (fast lane, CFO > 50k, CEO > 100k, legal, USD conversion), limits, segregation of duties | C2 | PASS |
| 4.4 | Approve / reject / return, bulk approve, approve from e-mail link (single use, expiry, token rotated on escalation) | C2 | PASS |
| 4.5 | SLA reminders and escalation (daily jobs) | C2 | PASS\* (escalated approver gets an in-app notice, not a new e-mail link) |
| 4.6 | Finance desk: pay, partial pay, hold / release, failed / retry; **concurrent submissions record one payment** | C2 (rounds 1–4b: races and 22 concurrent payments) | PASS |
| 4.7 | Batches: create, MASAV / SWIFT files, mark batch paid | C2 | PASS\* (MASAV institute codes must be configured) |
| 4.8 | Credit notes: offset partial and full; a fully credited invoice owes nothing | C2 (rounds 1–4b: races and 22 concurrent payments) | PASS |
| 4.9 | Receipts after payment: reminders, escalation, public upload link | C2 | PASS |
| 4.10 | Exceptions: list, resolve, return to supplier, cancel, approve as exception | C2 | PASS |

## 5. Clients, planning and insight

| # | Capability | Evidence | Status |
|---|---|---|---|
| 5.1 | Dashboard KPIs (department-scoped for department managers) | C3, smoke | PASS |
| 5.2 | Clients: create, edit, status log, custom fields, reminders, linked suppliers, profitability | C3 | PASS |
| 5.3 | Partners | C3 | PASS |
| 5.4 | Ads: CSV import, campaign assignment, rules | C3 | PASS |
| 5.5 | Media budgets: named-user secured area (screen, client file, dashboard, report) | C3 (round 3; client-page media cards gated) | PASS |
| 5.6 | Analytics, calendar, forecast with saved scenarios | C3 | PASS |
| 5.7 | Report builder: 8 report types × CSV / Excel / PDF, role-scoped, formula guard | C3 | PASS |
| 5.8 | Notifications and preferences; AI assistant (permission-scoped, audited) | C3 | PASS |
| 5.9 | Global search, language switch (Hebrew / English), theme | C3, smoke | PASS |

## 6. Settings, integrations and operations

| # | Capability | Evidence | Status |
|---|---|---|---|
| 6.1 | Organization, branding (logo content-checked) | C3 | PASS |
| 6.2 | Workflow rules with 90-day simulation | C3 | PASS |
| 6.3 | Form builder for onboarding (versioned per invitation) | C3 | PASS |
| 6.4 | Public API (Bearer key, idempotency safe under concurrency), outbound webhooks (HMAC, retries), integration log | C3, C4 | PASS\* (webhook targets: condition G6) |
| 6.5 | Cardcom webhook (secret mandatory in production, positive amounts only) | C3, C4 | PASS\* (`?secret=` accepted for Cardcom) |
| 6.6 | Outbox (administrators only; redacted copies when SMTP is configured) | C3, C4 | PASS |
| 6.7 | Daily jobs (UI and `POST /api/cron` with secret), idempotent | C3, C5 | PASS |
| 6.8 | Audit log with filters and CSV export | C3 | PASS |
| 6.9 | Real e-mail delivery (SMTP) | — | N/T (no SMTP server in the test environment; every message was verified in the outbox) |
| 6.10 | Real Cardcom / Meta / Google calls | — | N/T (no credentials; offline paths verified) |

## 7. Security baseline

Session cookies (HttpOnly, SameSite, Secure over HTTPS), MFA gate on every page / action / route handler, login and MFA attempt limits, password re-auth for sensitive actions, CSP / HSTS / frame / referrer headers, e-mail HTML sanitizer, deny-by-default file downloads, upload content checks, CSV formula guards, audit trail. Detailed results: C4 in [PRODUCTION-SIGNOFF.md](PRODUCTION-SIGNOFF.md).


## 8. Performance and stability

| # | Capability | Evidence | Status |
|---|---|---|---|
| 8.1 | Every screen fast at demo size (browser full load p95 ≤ 353 ms; smoke median ≈ 600 ms incl. network idle) | C5, smoke | PASS |
| 8.2 | Heavy screens paged at multi-year volume (receipts 0.19 s, documents 0.26 s, contracts ≤ 0.25 s TTFB, clients 0.22 s) | C5 round 4 | PASS |
| 8.3 | Concurrent writes: 30 writers, all succeed, rows = acknowledgements, no duplicate numbers | C5 round 4, local check | PASS |
| 8.4 | Concurrent payments: 22 at once all succeed, no overpayment | C2 round 4b | PASS |
| 8.5 | Daily jobs never run twice at once; planner statistics refreshed daily | C5 round 4 | PASS |
| 8.6 | Capacity of one instance ≈ 10 page loads / s (≈ 100 active users) | C5 round 4 | PASS\* (single instance on SQLite — condition G8) |

## 9. Ease of daily use and the supplier side (usability council)

| # | Capability | Evidence | Status |
|---|---|---|---|
| 9.1 | Role-based menu (admin 13 + ניהול, CEO 6, CFO 7, client manager 5) with badges only where the user can act | U4, U3, perms | PASS |
| 9.2 | Every dashboard starts with "ממתין לך": the user's own approvals, signatures, reviews, documents, exceptions, payments to execute — each row opens its action | U1, U2, U4 | PASS |
| 9.3 | Risk-aware approving: live warnings and open exceptions on every row, confirmation for flagged and bulk approvals, no pre-selected exception decision, duplicate side-by-side | U1 | PASS |
| 9.4 | Staff-entered request returned for changes goes back to its creator with edit & resubmit | U1, portal | PASS |
| 9.5 | Contract in one flow: upload PDF → place fields → send (≈ 8 actions); send from a template page | U2, esign | PASS |
| 9.6 | Phone use: approve from a phone (decision first, sticky bar), payments / suppliers / approvals as cards, no sideways scroll | U3, P1 | PASS |
| 9.7 | Hebrew 404 / error / loading screens, per-role help page, first-day welcome card | U3, U4, smoke | PASS |
| 9.8 | Accessibility: skip link, dialog focus trap and return, labelled header controls, AA contrast in both themes | U3 | PASS |
| 9.9 | Plain Hebrew (no SLA / Owner / Audit Log / MFA / Batch jargon), singular / plural forms, ₪ amounts, "מיידי" for immediate terms | U1–U4 | PASS |
| 9.10 | Supplier statuses in the supplier's words, expected payment date, "צפוי להיכנס" figure | P1, portal | PASS |
| 9.11 | Invoice reading on Hebrew layouts in both visual orders; honest wording for photos; receipt prefill in the portal and the upload link | P1, extract, portal | PASS |
| 9.12 | Supplier login: clear limit message, resend timer, auto-submit, branded code e-mail, safe return to the requested page | P1, P2, portal | PASS |
| 9.13 | Onboarding: no tax-rate questions, all Israeli banks, required-document tags, upload on pick, review before signing | P1 | PASS |
| 9.14 | No back door from the supplier side: portal ↔ internal isolation, per-supplier scoping, revocation enforced on file downloads, equal-time code answers, nonce CSP | P2 rounds 1–2 | PASS |
