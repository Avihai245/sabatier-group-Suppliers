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

## What's inside

| Area | Routes |
|---|---|
| Dashboard, approvals queue, exceptions | `/`, `/approvals`, `/exceptions` |
| Suppliers: list, manual create, invite wizard, CSV import, profile, onboarding review | `/suppliers…` |
| Public onboarding wizard (7 steps, autosave, documents, in-form signature) | `/onboard/[token]` |
| Contracts, templates, PDF signature-field editor, e-signature with OTP and audit page | `/contracts…`, `/sign/[token]` |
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

### Integrations

- **Inbound client API:** `POST /api/v1/clients` (Bearer API key from Settings → Integrations, `Idempotency-Key` supported). Read-only: `GET /api/v1/clients`, `/api/v1/suppliers`, `/api/v1/payment-requests`.
- **Cardcom webhook:** `POST /api/webhooks/cardcom` (optional `?secret=` matching `CARDCOM_WEBHOOK_SECRET`).
- **Outbound webhooks:** HMAC-SHA256 signed (`X-Payrail-Signature`), retried for up to 24 hours.
- **Meta and Google Ads sync:** call the real APIs once credentials are saved on `/ads`. A CSV import works offline.
- **Daily jobs:** SLA escalation, document expiry, receipt reminders, invitation expiry, recurring gaps, overdue payments, contract renewals, digests and webhook retries. Run them from Settings → Jobs, or from a scheduler with `POST /api/cron` and header `x-cron-secret: $CRON_SECRET`.
- **AI assistant:** set `ANTHROPIC_API_KEY` to answer with Claude. Without it, a built-in rules engine answers from the same permission-scoped data.

### Environment

See `.env.example`:

- **Required:** `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`.
- **Optional:** `SMTP_*`, `ANTHROPIC_API_KEY`, `CRON_SECRET`, `UPLOAD_DIR`, `CARDCOM_*`.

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

Specs from the original design package are in `docs/spec/`. Module conventions are in `docs/CONVENTIONS.md`.
