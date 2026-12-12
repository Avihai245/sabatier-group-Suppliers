# Payrail — production-readiness council: findings and sign-off

The council is five independent reviewers. Each worked on its own isolated copy of the application (production build, own database, freshly seeded demo data) through the real UI with Playwright, and checked every result against the database:

| Member | Scope |
|---|---|
| C1 | Suppliers, onboarding, documents, supplier portal |
| C2 | Payments, approvals, finance desk, batches and bank files, credits, receipts, exceptions |
| C3 | Clients, partners, ads, media budgets, analytics, reports, settings, users and screen access, integrations, API |
| C4 | Security (authentication, MFA, sessions, authorization, e-mail, files, webhooks, headers) |
| C5 | Performance, load, data volume, stability |

Round 1 tested the system as it stood after the e-signature work. Every finding was fixed or explicitly accepted as a condition, and round 2 re-tested the fixed build.

Automated suites (production build, fresh seed), latest run:

| Suite | Result |
|---|---|
| `qa:esign` — e-signature end to end | 38 / 38 |
| `qa:smoke` — 47 screens × 9 roles, public pages, unauthenticated access | 28 / 28 · navigation median 624 ms, p95 722 ms, max 800 ms |
| `qa:perms` — users, per-user screen access | 24 / 24 |
| `tsc --noEmit`, `eslint` | clean (0 errors) |
| `next build` | succeeds; first-load JS shared 103 kB |

## Round 1 — findings and what was done

### C4 Security — round-1 verdict: REJECT

| ID | Finding | Fix |
|---|---|---|
| F1 | MFA could be re-enrolled from a password-only session (bypass) | enrol refused when MFA is on; requires a full session |
| F2 | MFA-pending sessions could read data through route handlers | `getCtx()` treats MFA-pending sessions as signed out everywhere |
| F3 | Outbox showed OTP codes and personal links to settings-read roles | outbox admin-only; stored copies redacted when SMTP is configured |
| F4 | Bank dual control could be defeated by adding one's own contact | verifier refused if they changed the supplier's contacts in 30 days or their e-mail is on the supplier; new contacts notify the address on file |
| F5 | Supplier-typed HTML reached e-mails | central allow-list sanitizer in `sendMail`; escaping in notifications |
| F6 | Revoked or old invitations could still be accepted | status and 14-day expiry enforced |
| F7 | Disabled user's approve-by-mail link worked; no role limit | actor must be active, same organization, permitted, within limit; links revoked on disable |
| F8 | No brute-force limits | login and MFA attempt limits |
| F9 | File download ignored screen and sensitive-data permissions | deny by default per document type |
| F10 | Spoofable client IP; onboarding signature recorded as OTP-verified; typed name replaced signer name | trusted proxy hop; recorded as "personal onboarding link"; both names printed |
| F11 | Cardcom webhook open when its secret was unset | fails closed in production; header secret; positive amounts only |
| F12 | No security headers; cookies not always Secure | CSP, HSTS, frame, nosniff, referrer policy; Secure cookies over HTTPS |
| F13 | Weak secret fallback, MIME trust, CSV injection, viewer notes, untyped action | strong secret required in production; magic-byte checks; formula guards; fixed |

### C2 Payments & finance — round-1 verdict: REJECT

| ID | Finding | Fix |
|---|---|---|
| F1 | Concurrent "mark paid" recorded the same payment several times (single and batch) | guarded transaction: exactly one submission records the payment |
| F2 | A fully credited invoice was still payable in full | credit tracked; fully offset invoice owes nothing and is settled |
| F3 | After SLA escalation the old approver's link approved in the new approver's name | token rotated on escalation |
| F4 | Requests above a manager's limit dead-ended | manager signs off when a CFO / CEO step follows |
| F5 | Unsupported currency (EUR) accepted and mixed into ILS totals | ILS / USD only |
| F6 | MASAV institute codes derived from the company ID | configurable (`MASAV_INSTITUTE_CODE`, `MASAV_SENDING_INSTITUTE`); payee name keeps its beginning |
| F7 | Batch edge states | **open condition** |
| F8 | Receipt amount not compared with the payment | receipt outside the payment's range opens an "amount gap" exception |
| F9 | Withholding not recomputed when a credit is applied | **open condition** — needs a finance ruling |
| F10 | Total ≠ amount + VAT only warned; "ready to pay" sums gross | mismatch now blocks; gross figure **open condition** |

### C1 Suppliers & portal — round-1 verdict: APPROVE WITH CONDITIONS

| ID | Finding | Fix |
|---|---|---|
| F1 | "Documents later" left the supplier stuck | link stays open; supplier moves to review when documents arrive |
| F2 | Uploads trusted the browser file type | content (magic bytes) checked on every upload |
| F3 | Portal certificates went live without review | pending until an internal approve / reject |
| F4–F6 | Paused commitment reactivated on edit; stale contact name; document request left pending | fixed |
| F7 | Bank details could be entered without bank permission at create / import | bank fields require the bank-edit permission |
| F8 | Demo budget blocked the portal "fix" flow | seed corrected |
| F9 | Read-only roles could add notes | viewer refused |
| F10 | Cosmetic items; CSV formula guard | guard added; cosmetics **open** |

### C3 Clients, settings, integrations — round-1 verdict: REJECT

| ID | Finding | Fix |
|---|---|---|
| B1 | MFA bypass by replaying the enable action | see C4 F1 |
| B2 | Outbox let a settings-read role take over an admin invitation | see C4 F3, F6 |
| M1 | MFA-pending session read exports; no MFA attempt limit | see C4 F2, F8 |
| M2 | Media "named users" area enforced only on its own screen | enforced on dashboard, client file, budget edits and media report |
| M3 | API idempotency and VAT de-duplication not safe under concurrency | key reserved first; inbound upserts serialised per organization |
| M4 | Cardcom webhook unauthenticated, negative amounts | see C4 F11 |
| M5 | Imported media spend reset to 0 by campaign re-sync | imports kept as manual figures |
| M6 | Department manager's dashboard showed organization-wide totals | department-scoped |
| m1–m4, m8 | Exceptions KPI capped at 5; bad report month 500; calendar month; report CSV injection; logo MIME | fixed |
| m5–m7, m9, m10 | Locked-rate YTD difference, English invite page, AI exception wording, integration test creates a client, loss exception lifecycle | **open (minor)** |

### C5 Performance & stability — round 1

The first performance review was cut off by a service rate limit before it reported; it was re-run in full in round 2.

## Round 2 — re-verification and final verdicts

_Filled in from the round-2 reports._

## Open conditions before go-live

_Filled in from the round-2 reports._

## Sign-off

_Filled in from the round-2 reports._
