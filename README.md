# Payrail · ניהול ספקים, חוזים ותשלומים

Vendor, contract and payment operations for Sabatier Group. Bilingual (Hebrew RTL / English LTR), dark by default.

## Quick start

```bash
cp .env.example .env
npm install
npm run setup        # creates the SQLite database and loads demo data
npm run dev          # http://localhost:3000
```

`npm run db:reset` wipes the database and the `storage/` folder and reloads the demo data.

### Demo sign-ins (password `Payrail2026!`)

| Email | Role |
|---|---|
| admin@sabatier.demo | Admin (can "view as" any role) |
| dana@sabatier.demo | Finance manager |
| noam@ / uri@sabatier.demo | Department managers |
| rotem@sabatier.demo | Finance team (executes payments) |
| alon@sabatier.demo | Vendor manager |
| michal@ / tomer@sabatier.demo | Client managers |
| ronit@sabatier.demo · yoav@sabatier.demo · hadar@sabatier.demo | CFO · CEO · Legal |

Without SMTP settings every email (one-time codes, invitations, signing links) lands in **Settings → Email outbox**.

- Supplier portal: `/portal/login` with `billing@urbanmedia.co.il`. Read the code from the outbox.
- Demo onboarding link: `/onboard/demo-invite-microcopy`
- Demo receipt upload: `/upload/demo-receipt-technoflow`
- Scroll-driven landing page: `/welcome`

## Running in production

Read `docs/qa/PRODUCTION-SIGNOFF.md` first: it lists the conditions for go-live (G1–G9). In short:

- **One instance.** The database is SQLite, and the app queues every database write in-process so that concurrent payments
  never wait on each other inside the database engine. Run exactly one `next start` process; to scale out, move to
  PostgreSQL first.
- Production starts with an **empty database** (`npx prisma db push`, never the demo seed) and strong `SESSION_SECRET`,
  `CRON_SECRET` and `CARDCOM_WEBHOOK_SECRET` values.
- Serve over **HTTPS** behind one known reverse proxy (`TRUSTED_PROXY_HOPS`).
- Schedule `POST /api/cron` (header `x-cron-secret`) **once a day**; overlapping runs are skipped automatically.
- Back up the database file **and** its `-wal` file nightly.
- QA suites against a running build: `npm run qa:smoke`, `npm run qa:esign`, `npm run qa:perms`, `npm run qa:portal`; `npm run qa:extract` needs no server.

## What's inside

| Area | Routes |
|---|---|
| Dashboard, approvals queue, exceptions | `/`, `/approvals`, `/exceptions` |
| Suppliers: list, manual create, invite wizard, CSV import, profile, onboarding review | `/suppliers…` |
| Public onboarding wizard (7 steps, autosave, documents, in-form signature) | `/onboard/[token]` |
| Contracts, templates, PDF field editor, e-signature with OTP and audit page, signature board, recipients & emails tracking | `/contracts…`, `/sign/[token]` |
| Certificates and validity | `/documents` |
| Payment requests and decision screen, approve from email | `/payments…`, `/approve/[token]` |
| Finance desk, batches with MASAV / SWIFT files, receipts after payment | `/finance…`, `/receipts`, `/upload/[token]` |
| Bank change dual control (enterer ≠ verifier, re-auth) | `/exceptions/[id]` |
| Supplier portal (mobile-first) | `/portal…` |
| Clients, partners, ad connections, media budgets (named-user secured area) | `/clients…`, `/partners`, `/ads`, `/media-budgets` |
| Analytics, calendar, report builder (CSV / Excel / PDF), forecast and simulation | `/analytics`, `/calendar`, `/reports`, `/forecast` |
| Notifications, AI assistant (drawer in every screen) | `/notifications`, `/api/ai` |
| Settings: organization, branding, users, roles matrix, workflow rules with 90-day simulation, form builder, integrations, outbox, jobs, profile + MFA | `/settings…` |
| Audit log | `/audit` |

### E-signature

1. **Template** — upload a PDF (or write the text) at `/contracts/templates/new`.
2. **Fields** — in the editor, choose who fills a field, then drag (or click) a field type onto the page:
   signature, full name, date, company ID, text to fill in, checkbox, fixed text.
   A field belongs to one party: any signer (fills it on their turn), or **the sender** (fills it in the "new contract" form; the value is stamped on the document before it goes out).
3. **Send** — "New contract" picks supplier + template, asks for the sender's fields, and emails the first signer a personal link.
4. **Sign** — the signer verifies by email one-time code, fills their own fields on the document itself and signs (draw or type). Later signers see what earlier ones entered. Internal signers use `/contracts/[id]/sign`.
5. **Final PDF** — all values and signatures in place, plus an audit page (who, when, IP, browser, verification method, document hash); SHA-256 stored on the contract.
6. **Tracking** — `/contracts?tab=board` (kanban by signing stage) and `/contracts?tab=tracking` (every recipient: sent / opened / signed / reminders, the contract email log, and suppliers that were never sent a contract).

This is an electronic signature with an audit trail (email OTP identity check). It is not a certificate-based "certified electronic signature" under the Israeli Electronic Signature Law; use it where an ordinary electronic signature is accepted.

### Users and screen access

Settings → Users: invite a user (name, e-mail, role, language, approval limit, departments), resend or revoke the invitation, disable or re-enable, change role, delegate and away dates, and personal action permissions.

**Screens per user.** When inviting or editing a user you can choose, screen by screen, *Full*, *Read* or *Hidden*. A personal choice wins over the role, so a viewer can be limited to, say, Payments and Contracts only. A hidden screen disappears from the menu, and its pages, exports, search results and file downloads are refused by the server. Changes apply immediately to the user's open session, need a password re-auth and are written to the audit log. Administrators always see every screen, only an administrator can open Settings or the Audit log to someone else, and nobody can change their own screens or role.

### Integrations

- **Inbound client API:** `POST /api/v1/clients` (Bearer API key from Settings → Integrations, `Idempotency-Key` supported). Read-only: `GET /api/v1/clients`, `/api/v1/suppliers`, `/api/v1/payment-requests`.
- **Cardcom webhook:** `POST /api/webhooks/cardcom` with header `x-webhook-secret` (or `?secret=`) matching `CARDCOM_WEBHOOK_SECRET`. In production the secret is mandatory (503 without it); non-positive amounts are rejected.
- **Outbound webhooks:** HMAC-SHA256 signed (`X-Payrail-Signature`), retried for up to 24 hours.
- **Meta and Google Ads sync:** call the real APIs once credentials are saved on `/ads`. A CSV import works offline.
- **Daily jobs:** SLA escalation, document expiry, receipt reminders, invitation expiry, recurring gaps, overdue payments, contract renewals, digests and webhook retries. Run them from Settings → Jobs, or from a scheduler with `POST /api/cron` and header `x-cron-secret: $CRON_SECRET`.
- **AI assistant:** set `ANTHROPIC_API_KEY` to answer with Claude. Without it, a built-in rules engine answers from the same permission-scoped data.

### Environment

See `.env.example`:

- **Required:** `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`.
- **Required in production:** a strong `SESSION_SECRET` (24+ characters), `CARDCOM_WEBHOOK_SECRET` if the Cardcom webhook is used, `MASAV_INSTITUTE_CODE` / `MASAV_SENDING_INSTITUTE` before sending MASAV files to a bank.
- **Optional:** `SMTP_*`, `ANTHROPIC_API_KEY`, `CRON_SECRET`, `UPLOAD_DIR`, `TRUSTED_PROXY_HOPS`, `CARDCOM_TERMINAL` / `CARDCOM_API_*`.

## Design

The UI is built on the [scroll-craft](https://github.com/nateherkai/scroll-craft) taste floor:

- off-black canvas and tinted secondary ink;
- one steel-blue accent, three elevations, edge light and grain;
- Rubik for display and Heebo for text;
- status shown by shape and colour.

The skill is installed at `.claude/skills/scroll-craft`, its engine is in `public/scrollcraft/`, and the `/welcome` page is a scroll-craft "split stage" build. Its brief and fingerprint are in `docs/scrollcraft/`.

## Development

```bash
npm run typecheck
npm run lint
```

Browser checks (need a running server with freshly seeded demo data, and Playwright available to Node):

```bash
npm run build && npm run db:seed && npm run start &
npm run qa:smoke     # every screen × every role
npm run qa:esign     # e-signature end to end (run on a fresh seed)
npm run qa:perms     # users: invite, per-user screen access, re-auth, disable
npm run qa:portal    # supplier journey on a phone: code sign-in, submit, statuses, fix & resubmit, receipts, bank change
npm run qa:extract   # invoice reading on Hebrew and English layouts (no server needed)
```

Specs from the original design package are in `docs/spec/`. Module conventions are in `docs/CONVENTIONS.md`.
