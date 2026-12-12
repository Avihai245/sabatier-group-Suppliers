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

Automated suites (production build of the final code, fresh seed before each suite), final run:

| Suite | Result |
|---|---|
| `qa:esign` — e-signature end to end | 38 / 38 |
| `qa:smoke` — 47 screens × 9 roles, public pages, unauthenticated access | 28 / 28 · navigation median 599 ms, p95 664 ms, max 794 ms (423 loads) |
| `qa:perms` — users, per-user screen access, non-admin escalation | 25 / 25 |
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

## Round 2 — re-verification of the round-1 fixes

| Member | Verdict | What remained |
|---|---|---|
| C1 Suppliers & portal | REJECT | **N1** — approving a portal certificate cleared the "required" flag of every version, so an expired renewed certificate stopped blocking payments. Fixed: the approved version takes the flag over from the version it replaces. Also: HTML accepted as `text/csv` (fixed), demo budget for the resubmission story (fixed), resubmission block shown without its reason (fixed). |
| C2 Payments | REJECT | N1 parallel credits, N2/N3 credit on a batched request, N4 side effects lost under contention, N5 zero-net requests, N6 net-to-pay display. All fixed: guarded credit transaction, credit refused while in a batch, the payment audit inside the payment transaction plus retried follow-ups, fully credited requests settle at final approval, net shown. |
| C3 Clients, settings, users | APPROVE WITH CONDITIONS | Non-admin user manager could escalate (fixed); media hidden by a personal override still visible in places (fixed); admin role not locked in the matrix, outbox tab visible, invite page not showing "expired" (all fixed). |
| C4 Security | REJECT | Bank dual control bypassed by create / status / portal paths; user-manager escalation. Fixed: anyone who created, imported, edited, invited, onboarded, opened the portal for or changed the contacts of a supplier can never verify its bank change; non-admins cannot grant, edit or create privileged users. Also: re-auth and bank-change passwords throttled, approval limit 0 = no approval, plain-text token links masked, CSS escapes dropped. |
| C5 Performance | REJECT (report arrived with round 3) | See round 3. |

## Round 3 — final verdicts on the fixed build

Every member re-tested on a fresh copy of the build that contained all round-2 fixes.

| Member | Verdict | Blockers re-verified | New findings |
|---|---|---|---|
| C1 Suppliers & portal | **APPROVE WITH CONDITIONS** | N1 fixed (approve and reject paths, cron, payment block); `text/csv` markup refused, stored and downloaded as `.csv` | none blocking. Second pending bank change allowed (now refused); portal uploads accepted spreadsheets (now PDF / images only); staff upload did not take over "required" (now does) |
| C3 Clients, settings, users | **APPROVE WITH CONDITIONS** | escalation 27/27 refused; admin role locked; close-not-open settings/audit; invite expiry; outbox admin-only; per-user screens end to end 64/66 (2 script errors) | media cards on the client page ignored media access (fixed); user managers could grant CEO / Legal / Finance Team (fixed — every role with a financial power or unlimited approval is privileged, also by personal override); self-delegation (refused) |
| C4 Security | **APPROVE WITH CONDITIONS** | all five round-2 blockers fixed | **N1 High** one person could decide two steps of a request through a delegation (fixed: one person decides one step); N2 CEO / Legal grants (fixed); **N3** password change was an unthrottled password oracle (fixed: rules checked first, shared throttle, audited); N4 MFA-disable guesses (throttled); N6 verifier barred after their own bank decision (fixed) |
| C2 Payments | **REJECT** → fixed, re-verification in round 4 | N1, N5, N6, limit 0, amount gap, MASAV warning fixed; end-to-end passes | **B1** credit and payment at the same moment overpaid; **B2** credit during batch creation left a stale bank-file amount; **B3** two batches created at once took the same request. Fixed: the payment is guarded on the credit state; each request joins a batch in one transaction only from "approved, in no batch, no planned transfer, same amounts"; a credit is refused once a transfer is planned; open batches export only lines still planned for them |
| C5 Performance | **REJECT** → fixed, re-verification in round 4 | demo size: every screen p95 ≤ 353 ms in the browser, 0 errors, 78 req/s at 50 users | **Blocker 1** five or more concurrent writes stalled the app (number allocation was an interactive SQLite transaction) — now one atomic `UPDATE … RETURNING`; **Blocker 2** at 1–3 years of data receipts, documents, contracts and clients rendered every row (up to 72 MB, GBs of memory) — now paged 50 per page with SQL counts, board columns capped, finance blockers loaded once per supplier, dashboard queries trimmed; cron could run twice at once — now a lease per organization; three missing indexes added; database errors are logged and shown as "system busy" |

## Round 4 — payments, performance, users and security re-verification

### C5 Performance & stability — **APPROVE WITH CONDITIONS**

Same volume dataset as round 3 (3k suppliers, 30k requests, 27.5k payments, 39k documents, 3k contracts, 100k audit rows,
50k outbox mails, 50k notifications), production build, 4-vCPU host shared with another reviewer.

| Measure | Round 3 | Round 4 |
|---|---|---|
| Concurrent server-action writes (demo) | 5 writers: 1 of 14 succeeded, p50 5 s; 30 mixed: HTTP 500s, readers p50 45 s | 5 / 10 / 30 writers: 1063/1063, 1958/1958, 3775/3775 succeeded, p95 102–141 ms; 30 mixed + 10 readers: 2850/2850, readers p95 251 ms |
| Concurrent writes (volume) | 5 writers: 3 of 16, socket timeouts | 5 / 10 / 30 writers: all succeeded, p95 320–444 ms |
| Rows = acknowledgements, duplicate numbers, lock errors | no | yes, 0, 0 |
| Receipts at volume (TTFB / full load / transfer / DOM nodes) | 9.6 s / 27.6 s / 17.6 MB / 581k | 65 ms / 0.19 s / 295 KB / 1.4k |
| Documents | 2.5 s / 9.4 s / 8.8 MB / 296k | 147 ms / 0.26 s / 293 KB / 2.0k |
| Contracts list / board / tracking (TTFB) | 0.65 / 0.54 / 1.15 s | 0.24 / 0.25 / 0.25 s |
| Clients / finance / dashboard (TTFB) | 0.41 / 1.76 / 1.52 s | 0.07 / 0.31 / 0.27 s |
| Memory, 6 simultaneous opens of the heaviest screen | 5.56 GB (receipts) | 306 MB (receipts); 1.15 GB peak (analytics, now the heaviest) |
| Mixed reads, 50 users, no think time | 6.8 req/s, p95 11.6 s, 1 error, 2.9 GB | 10.6 req/s, p95 9.6 s, 0 errors, 1.4 GB |
| Three overlapping cron runs | all three ran (duplicate e-mails) | one runs, two return "already running — skipped"; 0 duplicates |

Condition before go-live — query-planner statistics (`ANALYZE`): **done** (`PRAGMA optimize` at start-up and in the daily
jobs). After go-live: cache analytics / dashboard figures; a second instance (on PostgreSQL) before ~8 req/s sustained —
about 100 active users; paginate the finance queue; index the client tax ID used by the API duplicate check; move document /
contract / client filtering into SQL.

Independent check in this environment (production build, 30 concurrent writers creating suppliers for 15 s): 5,054 / 5,054
and, after the write queue below, 3,465 / 3,465 succeeded, p95 ≈ 100 ms, no duplicate numbers.

### C2 Payments — **APPROVE WITH CONDITIONS** (round 4a)

| Item | Result | Evidence |
|---|---|---|
| B1 credit vs payment | **Fixed** | 5 runs, both orders: exactly one side wins; paid + credit never exceeds the total |
| B2 credit vs batch creation | **Fixed** | 5 runs: credit wins and the batch skips the request, or the batch wins and the credit is refused; planned amount = net owed every time |
| B3 parallel batch creation | **Fixed** | 5 runs × 5 overlapping creates: never two planned transfers for one request; MASAV lines = planned transfers; paying batches twice in parallel paid nothing twice |
| Money invariants over 103 test requests | **Hold** | no overpayment, no request in two batches, one `request.paid` audit per payment |
| End-to-end regression | **Pass** | 6/6 |
| Concurrent payments (≥ 5 at once) | **Not fixed in 4a** | interactive transactions on SQLite starved the query engine (money-safe, but most requests failed after 20–60 s) |
| Remove-from-batch racing batch pay | **New, medium** | 1 of 5 runs left a paid request back in "approved" |

Fixed after round 4a: every write statement and transaction goes through one in-process queue (re-entrant inside a
transaction; reads are never queued); remove-from-batch is one guarded transaction and a batch is cancelled only if none of
its transfers was paid meanwhile; infrastructure errors are logged and shown as "system busy" everywhere, including
per-request loops.

### C2 Payments — round 4b: **APPROVE**

| Item | Result | Evidence |
|---|---|---|
| 22 concurrent payments | **Fixed** | 18/18 payable requests paid (4 were budget-blocked at submission), 232–260 ms each — round 4a: 3/22 after 20–60 s |
| 6 batches paid in parallel | **Fixed** | 12/12 transfers, all 6 batches paid, ~120 ms — was 2/6 |
| 12 requests each paid twice at once | **Fixed** | each paid exactly once (1 payment, 1 audit, 1 receipt request, 1 supplier notice); the duplicates refused "already recorded" |
| Remove-from-batch vs batch pay | **Fixed** | 17 runs, both orders won; no paid request ever returned to "approved" |
| Error text under load | **Fixed** | no raw database text in any reply; zero infrastructure errors in the server log |
| B1–B3 re-run, money invariants (101 requests) | **Hold** | no overpayment, no request with two planned transfers, audits = payments |

After go-live: BAT / TRN numbering gaps, duplicate `batch.paid` audits when one batch is paid from two tabs, empty draft
batches stay listed after their last request is removed.

### C3 + C4 Clients, settings, users and security — round 4: **APPROVE WITH CONDITIONS**

Re-verification of the round-3 findings on a fresh production build.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Segregation of duties | **Fixed** | a delegate who holds two steps of one request may decide only one: the second is refused in the UI, bulk approve and e-mail link, in both orders; a user manager cannot make themselves a delegate |
| 2 | Privileged roles | **Fixed** | user managers can grant only vendor, department, client manager and viewer; changing or disabling a privileged user (also one privileged by personal override) is refused and the database is unchanged |
| 3 | Password change / MFA throttle | **Fixed** | rules are checked before the password; after 8 failures the correct password / code is refused; every failure is audited |
| 4 | Verifier after their own bank decision | **Fixed** | the barring applies only after editing the supplier, not after a bank decision |
| 5 | Client media figures | **Fixed** | users outside the named media list see "—", and no figures appear in the HTML or RSC payload |
| 6 | Roles matrix | **Fixed** | admin cells disabled; a forged save cannot reduce the admin role; a non-admin save is refused |
| 7 | Uploads / one pending bank change | **Partial → fixed** | every portal, public and onboarding upload refused CSV / xlsx, **except** the portal resubmission of a returned request; and three parallel bank-change posts could open three pending accounts |
| Reg. | Regression | **Pass** | login, MFA, bank dual control, personal screens of an invited user, approve by e-mail link |

Fixed after round 4 (the one pre-go-live condition, plus one post-go-live item brought forward):
- The resubmission upload accepts only PDF / JPG / PNG — re-tested: a CSV is refused ("file type not allowed", nothing stored), a PDF passes to the business checks.
- The "one pending bank change" check runs inside a transaction serialized by the write queue, internally and in the portal — re-tested with the council's own script: three parallel posts leave exactly one pending account and one open exception on both paths.
- Suites re-run on this build: e-sign 38/38, perms 25/25, smoke 28/28 (navigation median 599 ms, p95 664 ms).

After go-live: ad spend on `/ads` is gated by role, not by the named media list; when a delegate is also the next step's
approver the chain gives both steps to one person (safe — the second is refused — but needs an admin to reassign).

## Open conditions before go-live

These are not code defects the council could fix; they are deployment steps and business decisions. Go-live is approved
on condition that each is done or explicitly accepted by its owner.

| # | Condition | Owner | Raised by |
|---|---|---|---|
| G1 | Real MASAV codes: set `MASAV_INSTITUTE_CODE` and `MASAV_SENDING_INSTITUTE` (the batch page warns while they are missing) | Finance | C2 |
| G2 | Finance ruling on withholding tax when a credit note is offset (today the credit reduces the net at full value and withholding is not recomputed), and rounding of foreign withholding | Finance / accountant | C2 |
| G3 | Policy decision: may an administrator record payments (today `admin` can pay) | Management | C2 |
| G4 | HTTPS deployment behind one known reverse proxy (`TRUSTED_PROXY_HOPS`), so Secure cookies and per-IP throttling work | IT | C4 |
| G5 | Production database starts empty: do not run the demo seed; rotate every API key and token created during testing | IT | C4 |
| G6 | Outgoing webhooks only to public HTTPS addresses (no private / internal hosts), or keep webhooks off | IT | C4 |
| G7 | `npm audit`: clear high and critical advisories before deploying | IT | C4 |
| G8 | Single instance with SQLite, at least 2 GB RAM, nightly backup of the database *and* its WAL file; the daily jobs scheduled once a day. Move to PostgreSQL before running a second instance or before about 20 concurrently active users / month-end portal rushes | IT | C5 |
| G9 | `SESSION_SECRET`, `CRON_SECRET`, `CARDCOM_WEBHOOK_SECRET` set to strong random values | IT | C4 |

## Accepted after go-live (tracked, not blocking)

- CSP still allows `'unsafe-inline'` (Next.js inline scripts); move to nonces.
- Cardcom webhook secret is also accepted as `?secret=` because Cardcom's notification URL cannot send a header.
- The pre-OTP signing page shows the party names; lockout can be triggered by someone who knows an e-mail address (rate limits are per account).
- "Ready to pay" on the dashboard and payment list uses gross totals; finance desk shows net.
- Escalated approver gets an in-app notice but no new e-mail link; failure exception is not closed automatically after a successful re-pay; TRN numbers can have gaps when a transfer is not created (numbers are never reused).
- Report PDFs at multi-year volume take 6–10 s and are generated in the request.
- Minor UI: `/notifications` reachable when the dashboard is hidden; the media restricted page lists the names of authorised users; final-approval message on a request settled by credit.
- Approvals: when building the chain, skip an approver who already holds another step (today the request waits for an admin to reassign).
- `/ads`: apply the named media list to campaign ad spend.
- Payments: BAT / TRN numbering gaps; duplicate `batch.paid` audits when one batch is paid from two tabs; empty draft batches stay listed.
- Performance (C5): cache analytics / dashboard figures; paginate the finance queue; index the client tax ID; move document / contract / client filtering into SQL; PostgreSQL and a second instance before ~8 req/s sustained.
- Hydration warning #418 seen once in development, not reproducible in a full development-mode loop nor in the production build.

## Sign-off

| Member | Final verdict | Round | Open code blockers |
|---|---|---|---|
| C1 Suppliers, onboarding, documents, portal | **APPROVE WITH CONDITIONS** | 3 (its follow-ups re-verified in round 4) | none |
| C2 Payments, approvals, finance, batches | **APPROVE** | 4b | none |
| C3 Clients, settings, users and screen access | **APPROVE WITH CONDITIONS** | 4 | none — the pre-go-live condition is fixed and re-tested |
| C4 Security | **APPROVE WITH CONDITIONS** | 4 | none — the pre-go-live condition is fixed and re-tested |
| C5 Performance and stability | **APPROVE WITH CONDITIONS** | 4 | none — `ANALYZE` / `PRAGMA optimize` done |

**The council signs off the build on branch `claude/exciting-pasteur-wh7adi` for production.** Every blocker and
high-severity finding from rounds 1–4 is fixed and re-tested; no code condition remains open before go-live. Go-live is
conditional on the deployment and business conditions G1–G9 above being done or accepted by their owners, and the
post-go-live items above are accepted and tracked.
