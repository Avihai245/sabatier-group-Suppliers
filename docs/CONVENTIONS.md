# Payrail — engineering conventions (read before writing a screen)

Stack: Next.js 15 App Router · React 19 · TypeScript · Prisma (SQLite in dev, Postgres-ready) · Tailwind v4 + CSS tokens.
Product spec: `docs/spec/spec.txt` (Hebrew, 13 chapters) and `docs/spec/design.txt` (all copy/fields of the hi-fi design).
Demo users (password `Payrail2026!`): admin@ · dana@ (finmgr) · uri@ / noam@ (dept) · rotem@ (finteam) · alon@ (vendor) · michal@ (clientmgr) · ronit@ (cfo) — all `@sabatier.demo`.

## Layout of the code
- `src/app/(app)/…` internal screens (sidebar shell, `requireUser()` already enforced by the layout).
- `src/app/(public)/…` supplier-facing pages (onboard, portal, sign, upload, approve) — no sidebar.
- `src/app/(auth)/…` login, MFA, setup.  `src/app/api/…` route handlers.
- Each screen keeps its server actions next to it: `src/app/(app)/<module>/actions.ts` (`"use server"`).
- Client components: `*.tsx` with `"use client"` next to the page that uses them.

## Must-use foundation (do NOT rewrite; you may ADD new files)
- `@/lib/db` → `db` (Prisma), `j(jsonString, fallback)` to parse JSON string columns. JSON columns are `String`: always `JSON.stringify` on write.
- `@/lib/auth` → `requireUser()` (pages), `requireAction(action|null, screen?)` (server actions — throws), `canView/canEdit/can/sees(ctx, …)`, `recentlyAuthed(ctx)`, `token()`, `sha256()`, `clientIp()`.
  Every query MUST filter by `organizationId: ctx.org.id` (tenant isolation).
  Pages: `const ctx = await requireUser(); if (!canView(ctx, "suppliers")) return <Denied screen=… locale=… />`.
  Hide edit controls when `!canEdit(ctx, screen)`; the server action must ALSO check (enforcement is server-side).
  Sensitive data: bank details only if `sees(ctx,"bank")` (else last 4 digits), profit only if `sees(ctx,"profit")`.
- `@/lib/perms` → roles, screens, actions.  `@/lib/status` → all status/label maps (SUPPLIER_STATUS, REQUEST_STATUS, CONTRACT_STATUS, DOC_STATUS, BANK_STATUS, EXCEPTION_TYPES, SEVERITY, DOC_TYPES, ENTITY_TYPES, CATEGORIES, DEPARTMENTS, catLabel, deptLabel, label, pair) and the state machines (SUPPLIER_TRANSITIONS, REQUEST_TRANSITIONS). Validate transitions against them.
- `@/lib/audit` → `audit(ctx, {action, entityType, entityId, entityLabel, before, after})` on EVERY mutation; `diff(before, after)`. Add new action labels to `@/lib/auditLabels`.
- `@/lib/notify` → `notify(userIds, {kind, title, body, link})` (in-app + email per prefs). `@/lib/mail` → `sendMail(orgId,to,subject,html,kind)`, `appUrl(path)`, `btn(href,label)`. Without SMTP, mail lands in the `EmailOutbox` table (Settings → Email outbox) — that is how OTP codes and links are tested.
- `@/lib/numbering` → `nextNumber(orgId, "SUP"|"PAY"|"CON"|"BAT"|"EXC"|"TRN"|"DOC"|"BNK"|"INV"|"FRM"|"CTT"|"RUL"|"CL"|"PT"|"USR")`.
- `@/lib/files` → `saveUpload(file, folder)`, `saveBuffer`, `readStored`, `fileFrom(fd,key)`. Files are served ONLY via `/api/files/<documentId>` (create a `Document` row for every stored file). Never put uploads in `public/`.
- `@/lib/pdf` → `newPdf()`, `loadPdf()`, `drawLine()` (Hebrew-aware), `visual()` (bidi), `wrap()`, `simpleDoc()`; font DejaVu (Hebrew glyphs) in `assets/fonts`.
- `@/lib/engine/validation` → `validateRequest`, `paymentBlockers`, `parseFlags`, `hasBlock`, `Flag`.
- `@/lib/engine/approval` → `buildChain`, `decide(ctx, requestId, "approved"|"rejected"|"changes", comment, {override})`, `currentStep`, `tellSupplier`, `assertSeparation(requestId,userId)`, `dueDateFor`, `withholdingFor`, `consumeBudget/releaseBudget`.
- `@/lib/engine/requests` → `submitPaymentRequest(input, ctx)`, `resubmitRequest`, `openException({...})`.
- `@/lib/portal` → supplier portal session (`getPortalSupplier`, `requirePortalSupplier`, `createPortalSession`, `destroyPortalSession`). `@/lib/otp` → `sendOtp`, `checkOtp`.
- Cross-module interfaces (one module implements, others call): `@/lib/contracts`, `@/lib/webhooks`, `@/lib/extract`, `@/lib/jobs`.
- `@/lib/format` → `money(n,cur)`, `num`, `pct`, `date`, `dateTime`, `ago(d,locale)`, `monthLabel("YYYY-MM",locale)`, `ym()`, `addMonths`, `daysBetween`, `initials`, `termsLabel`.
- `@/lib/action` → server actions return `ActionResult` `{ok, message?, error?, fieldErrors?, redirect?, data?}`; wrap bodies in `run(async () => …)`; form helpers `str/numv/bool/dateOrNull`.

## UI kit (use it; keep the look consistent)
- Server: `@/components/ui` → `PageHeader, Card, Pill, StatusPill, ButtonLink, Kpi, Empty, Avatar, Tabs (?tab= links), Notice, Field, KV, Bar, Denied, FlagList, clsx`.
- Client: `@/components/ui/client` → `ActionForm` (server action + toast + redirect/refresh; children can be a render fn receiving state), `SubmitButton`, `Modal`, `ModalButton` (children may be `(close) => …`), `ActionButton` (one-click action with hidden fields + optional confirm), `FileDrop`, `useToast`, `useSelection`.
- Charts: `@/components/charts` → `Bars`, `Share`, `Ranked`, `Legend`, `fmt`, `compact`. Props must be serializable (use `unit="ils"|"usd"|"num"|"pct"|"ils-compact"|"days"`, never pass functions from server to client components).
- CSS classes (globals.css): `card card-pad card-raised btn btn-primary btn-ghost btn-danger btn-ok btn-sm btn-lg btn-icon inp sel txt chk lbl hint err tbl pill pill-ok|warn|bad|info|neutral dot dot-solid|hollow|half|cross tabs tab chip seg kicker muted subtle kv avatar bar notice notice-* drop skeleton num ltr`. Tailwind colour tokens: `bg-canvas bg-surface bg-raised bg-fill bg-fill-2 border-line border-line-2 text-ink text-ink-2 text-ink-3 text-accent bg-accent-50/100/200 text-ok-ink bg-ok-bg text-warn-ink bg-warn-bg text-bad-ink bg-bad-bg`.
- Icons: `lucide-react`, `strokeWidth={1.6}`, size 15–17.
- Tables: `<div className="card"><div className="scroll-x"><table className="tbl">…` rows 44px; clickable rows link the first cell; numbers in `<span className="num">`.
- Status = shape + colour (StatusPill does it). One accent. No decorative colour. No emoji in UI. Dark theme is the default; never hard-code hex colours — use tokens.
- Screen states (spec §10): initial-empty (short title + one action), filtered-empty (show active filters + clear), positive empty queue, blocked action with reason NEXT to the button (not a tooltip), validation errors next to the field, success = short toast with the created id + next step.

## Bilingual (Hebrew RTL default, English LTR)
- Server: `const { L, locale } = await getI18n()` from `@/i18n`; client: `const { L, locale } = useI18n()` from `@/i18n/client`.
- Write every user-visible string as `L("עברית", "English")`. Status labels come from `@/lib/status` maps with `locale`.
- Use logical CSS (`ms-/me-/ps-/pe-/start-/end-/text-start`), never left/right. Ids, amounts, emails, IBANs: wrap with `ltr`/`num`.
- Server action error/success messages: bilingual too — read locale with `getI18n()` inside the action.

## Rules
- Do NOT edit `prisma/schema.prisma` (shared, single generated client). Use existing fields + JSON string columns. If something is truly impossible, say so in your report.
- Do NOT edit foundation files listed above except to fix a real bug (keep it minimal and mention it). Prefer adding helpers in your module.
- Do NOT run `db:seed`, `db:reset`, `prisma db push`, `next build`, or git commands. A dev server runs on http://localhost:3000 — use it (hot reload). If it's down, start your own with `npx next dev -p <31xx>`.
- Typecheck with `npx tsc --noEmit` and fix every error in YOUR files (others may be mid-edit).
- Verify in the browser with Playwright (`require('playwright')` works globally; `chromium.launch()`), log in via `/login`, click through every flow you built end-to-end, check `pageerror`/console errors, and look at screenshots (dark theme, Hebrew RTL and English LTR).
