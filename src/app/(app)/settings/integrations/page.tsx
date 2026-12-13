import { headers } from "next/headers";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { dateTime, ago } from "@/lib/format";
import { plural } from "@/lib/plural";
import { PageHeader, Card, Pill, Empty, Denied, Notice, clsx } from "@/components/ui";
import { getApiSettings, BUILTIN_TARGETS } from "@/lib/integrations";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { CodeBlock, CopyButton, NewKeyButton, RevokeKey, MappingForm, WebhookButton, WebhookOps, RetryButton, TestRequestButton, RevealSecret } from "./ui";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  const ctx = await requireUser();
  const { L, locale } = await getI18n();
  if (!canView(ctx, "settings")) return <Denied screen={L("אינטגרציות", "Integrations")} locale={locale} />;
  const edit = canEdit(ctx, "settings");
  const O = ctx.org.id;
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") || "http"}://${h.get("host")}`;

  const since = new Date(Date.now() - 30 * 86400000);
  const CRM = { OR: [{ source: { startsWith: "CRM" } }, { source: { startsWith: "API" } }] };
  const CC = { source: { startsWith: "Cardcom" } };
  const [keys, hooks, logs, defs, settings, crmLast, crmBad, ccLast, ccBad] = await Promise.all([
    db.apiKey.findMany({ where: { organizationId: O }, orderBy: [{ revoked: "asc" }, { createdAt: "desc" }] }),
    db.webhook.findMany({ where: { organizationId: O }, orderBy: { createdAt: "asc" } }),
    db.integrationLog.findMany({ where: { organizationId: O }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.clientField.findMany({ where: { organizationId: O }, orderBy: { order: "asc" } }),
    getApiSettings(O),
    db.integrationLog.findFirst({ where: { organizationId: O, ...CRM }, orderBy: { createdAt: "desc" } }),
    db.integrationLog.count({ where: { organizationId: O, ...CRM, tone: "bad", createdAt: { gte: since } } }),
    db.integrationLog.findFirst({ where: { organizationId: O, ...CC }, orderBy: { createdAt: "desc" } }),
    db.integrationLog.count({ where: { organizationId: O, ...CC, tone: "bad", createdAt: { gte: since } } }),
  ]);
  const deliveries = hooks.length ? await db.webhookDelivery.findMany({ where: { webhookId: { in: hooks.map((x) => x.id) } }, orderBy: { createdAt: "desc" }, take: 25 }) : [];
  const targets: [string, string][] = [
    ...Object.entries(BUILTIN_TARGETS).map(([k, v]) => [k, locale === "en" ? v[1] : v[0]] as [string, string]),
    ...defs.map((d) => [d.key, locale === "en" ? d.labelEn || d.label : d.label] as [string, string]),
  ];
  const tName = (k: string) => targets.find((t) => t[0] === k)?.[1] ?? k;
  const sample: Record<string, unknown> = {};
  for (const m of settings.map) sample[m.ext] = m.sys === "name" ? "ליבנה אנרגיה בע״מ" : m.sys === "legal" ? "514882231" : m.sys === "retainer" ? 14000 : m.sys === "media" ? 85000 : m.sys === "email" ? "ap@livne.co.il" : m.sys === "dealPct" ? 10 : "…";
  const curl = `curl -X POST ${base}/api/v1/clients \\\n  -H "Authorization: Bearer <API_KEY>" \\\n  -H "Content-Type: application/json" \\\n  -H "Idempotency-Key: crm-deal-88123" \\\n  -d '${JSON.stringify(sample)}'`;
  const cardcomUrl = `${base}/api/webhooks/cardcom?org=${ctx.org.code}${process.env.CARDCOM_WEBHOOK_SECRET ? "&secret=<CARDCOM_WEBHOOK_SECRET>" : ""}`;
  const cardcomApi = !!(process.env.CARDCOM_TERMINAL && process.env.CARDCOM_API_NAME);
  const hookUrl = (id: string) => hooks.find((x) => x.id === id)?.url ?? "—";
  const liveKeys = keys.filter((k) => !k.revoked);
  const liveHooks = hooks.filter((w) => w.active);
  const hookLast = liveHooks.reduce<Date | null>((m, w) => (w.lastAt && (!m || w.lastAt > m) ? w.lastAt : m), null);
  const hookFailed = deliveries.filter((d) => d.status === "failed").length;
  const lastSeen = (d: Date | null | undefined) => (d ? `${L("פעילות אחרונה", "last activity")} ${ago(d, locale)}` : L("עוד לא הייתה פעילות", "no activity yet"));
  const rejected = (n: number) => (n ? L(...plural(n, "קריאה אחת נדחתה ב־30 הימים האחרונים", "{n} קריאות נדחו ב־30 הימים האחרונים", "1 call rejected in the last 30 days", "{n} calls rejected in the last 30 days")) : L("אין דחיות ב־30 הימים האחרונים", "no rejections in the last 30 days"));
  const status: { id: string; title: string; on: boolean; onText: string; offText: string; parts: string[]; bad: number }[] = [
    { id: "crm", title: L("קליטת לקוחות מה־CRM", "Client intake from the CRM"), on: liveKeys.length > 0, onText: L("מחובר", "Connected"), offText: L("לא מחובר", "Not connected"), parts: [lastSeen(crmLast?.createdAt), rejected(crmBad)], bad: crmBad },
    { id: "cardcom", title: L("תשלומי לקוחות מקארדקום", "Client payments from Cardcom"), on: !!ccLast, onText: L("מקבל עסקאות", "Receiving transactions"), offText: L("עוד לא התקבלה עסקה", "No transaction received yet"), parts: [lastSeen(ccLast?.createdAt), rejected(ccBad)], bad: ccBad },
    { id: "webhooks", title: L("עדכונים יוצאים למערכות אחרות", "Outbound updates to other systems"), on: liveHooks.length > 0, onText: L(...plural(liveHooks.length, "כתובת פעילה אחת", "{n} כתובות פעילות", "1 active endpoint", "{n} active endpoints")), offText: L("לא מוגדר", "Not set up"), parts: [lastSeen(hookLast), hookFailed ? L(...plural(hookFailed, "משלוח אחד נכשל", "{n} משלוחים נכשלו", "1 delivery failed", "{n} deliveries failed")) : L("אין משלוחים שנכשלו", "no failed deliveries")], bad: hookFailed },
  ];

  return (
    <div className="space-y-6">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("אינטגרציות", "Integrations")} subtitle={L("איך מידע נכנס למערכת אוטומטית ויוצא ממנה", "How data flows into and out of the system automatically")} />
      {!edit && <Notice tone="info">{L("צפייה בלבד — שינוי אינטגרציות שמור למנהלי מערכת.", "Read only — changing integrations is limited to admins.")}</Notice>}

      <Card title={L("מצב החיבורים", "Connection status")} pad={false}>
        <ul className="divide-y divide-[var(--line)]" data-testid="integration-status">
          {status.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
              <span className={clsx("dot", x.on ? (x.bad ? "dot-half text-warn" : "dot-solid text-ok") : "dot-hollow text-ink-3")} />
              <a href={`#${x.id}`} className="font-medium hover:text-accent">{x.title}</a>
              <span className={clsx("text-[13px]", x.on ? "text-ink" : "text-ink-3")}>· {x.on ? x.onText : x.offText}</span>
              <span className="basis-full ps-5 text-[12.5px] text-ink-3 sm:basis-auto sm:ps-0">· {x.parts.join(" · ")}</span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card id="crm" title={L("קליטת לקוחות מה־CRM", "Client intake from the CRM")} subtitle={L("כל לקוח חדש שנפתח ב־CRM נכנס למערכת כתיק לקוח, בלי הקלדה ידנית.", "Every new CRM client becomes a client file — no typing.")} actions={edit ? <TestRequestButton /> : undefined}>
          <div className="space-y-3">
            <p className="text-[13px] text-ink-2">{L("שדות חובה בכל לקוח שנשלח: שם וח.פ. לקוח שנשלח שוב מתעדכן לפי הח.פ ולא נוצר פעמיים. כל קריאה מופיעה ב״לוג קליטה״ למטה, כולל מה נדחה ולמה.", "Every client sent must have a name and company id. A client sent again is updated by company id, never duplicated. Every call appears in the intake log below, including what was rejected and why.")}</p>
            <Dev L={L}>
              <CodeBlock code={curl} />
              <ul className="space-y-1 text-[12.5px] text-ink-2">
                <li>· <span className="ltr">POST /api/v1/clients</span> — {L("יצירה / עדכון לפי ח.פ. שדות חובה", "create / update by company id. Required")}: <span className="ltr">{settings.map.find((m) => m.sys === "name")?.ext}, {settings.map.find((m) => m.sys === "legal")?.ext}</span> {L("(אחרת 422)", "(otherwise 422)")}</li>
                <li>· <span className="ltr">Idempotency-Key</span> — {L("אותה בקשה פעמיים מחזירה את אותה תשובה ולא יוצרת כפילות", "the same request twice returns the same response and never duplicates")}</li>
                <li>· <span className="ltr">GET /api/v1/clients · /api/v1/suppliers · /api/v1/payment-requests?status=approved,paid</span> — {L("קריאה בלבד", "read-only")}</li>
                <li>· {L("מפתח חסר / שגוי / מבוטל", "Missing / wrong / revoked key")} → <span className="ltr">401</span></li>
              </ul>
            </Dev>
          </div>
        </Card>

        <Card title={L("מפתחות גישה", "API keys")} subtitle={L("המפתח המלא מוצג פעם אחת בלבד, ביצירה. אחר כך המערכת מזהה אותו בלי לשמור אותו.", "The full key is shown once, on creation. After that the system recognises it without storing it.")} actions={edit ? <NewKeyButton /> : undefined} pad={keys.length === 0}>
          {keys.length === 0 ? <p className="text-[13px] text-ink-3">{L("אין מפתחות. צרו מפתח כדי לחבר CRM.", "No keys. Create one to connect a CRM.")}</p> : (
            <ul className="divide-y divide-[var(--line)]">
              {keys.map((k) => (
                <li key={k.id} className={clsx("flex flex-wrap items-center gap-3 px-5 py-3", k.revoked && "opacity-60")}>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{k.name}</div>
                    <div className="text-[12px] text-ink-3"><span className="ltr">{k.prefix}…</span> · {L("נוצר", "Created")} {dateTime(k.createdAt)} · {k.lastUsedAt ? `${L("שימוש אחרון", "last used")} ${ago(k.lastUsedAt, locale)}` : L("לא נעשה שימוש", "never used")}</div>
                  </div>
                  {k.revoked ? <Pill shape="cross">{L("בוטל", "Revoked")}</Pill> : <Pill tone="ok" shape="solid">{L("פעיל", "Active")}</Pill>}
                  {edit && !k.revoked && <RevokeKey id={k.id} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={L("מיפוי שדות", "Field mapping")} subtitle={L("שדה במערכת החוץ ← שדה בתיק הלקוח. שדות שהוספתם לתיק הלקוח זמינים כאן אוטומטית.", "External field → client file field. Custom fields you add appear here automatically.")}>
          <MappingForm map={settings.map} targets={targets} options={settings.options} cardcomField={settings.cardcomField ?? ""} fields={defs.map((d) => [d.key, locale === "en" ? d.labelEn || d.label : d.label])} disabled={!edit} />
          <p className="mt-3 text-[12px] text-ink-3">{settings.map.map((m) => `${m.ext} ← ${tName(m.sys)}`).join(" · ")}</p>
        </Card>

        <Card id="cardcom" title={L("קארדקום", "Cardcom")} subtitle={L("כל עסקה נקלטת לתיק הלקוח לפי מזהה קארדקום / מספר לקוח / שדה מותאם", "Every transaction lands in the client file by Cardcom id / client number / custom field")}>
          <div className="space-y-3 text-[13px]">
            <div><div className="lbl">{L("כתובת להדבקה בהגדרות קארדקום", "Address to paste in Cardcom's settings")}</div>
              <div className="flex items-center gap-2"><code className="ltr min-w-0 flex-1 break-all rounded-lg bg-fill p-2.5 text-[12.5px]">{cardcomUrl}</code><CopyButton text={cardcomUrl} /></div>
            </div>
            <ul className="space-y-1 text-[12.5px] text-ink-2">
              <li>· {L("הודעה כפולה מקארדקום לא נקלטת פעמיים.", "A duplicate notice from Cardcom is never recorded twice.")}</li>
              <li>· {L("חיוב שנדחה פותח חריגה ומתריע למנהל הלקוח.", "A declined charge opens an exception and alerts the client owner.")}</li>
              <li>· {L("סוד משותף לאימות ההודעות", "Shared secret that verifies notices")}: {process.env.CARDCOM_WEBHOOK_SECRET ? <Pill tone="ok" shape="solid">{L("מוגדר", "Set")}</Pill> : <Pill tone="warn">{L("לא מוגדר — מומלץ להגדיר", "Not set — recommended")}</Pill>}</li>
              <li>· {L("משיכת דוח עסקאות יזומה", "Pulling the transactions report")}: {cardcomApi ? <Pill tone="ok" shape="solid">{L("מוגדר", "Configured")}</Pill> : <Pill>{L("לא מוגדר", "Not configured")}</Pill>}</li>
            </ul>
            <Dev L={L}>
              <ul className="space-y-1 text-[12.5px] text-ink-2">
                <li>· {L("קארדקום: IndicatorUrl / Webhook. מקבל JSON, form-encoded או query string. תוצאה לפי event (charge.succeeded / charge.failed) או ResponseCode / Status של קארדקום.", "Cardcom: IndicatorUrl / webhook. Accepts JSON, form-encoded or query string. Outcome from event (charge.succeeded / charge.failed) or Cardcom's ResponseCode / Status.")}</li>
                <li>· {L("אסמכתא ייחודית", "Unique reference")}: <span className="ltr">ref / TranzactionId / InternalDealNumber</span></li>
                <li>· {L("סוד משותף", "Shared secret")}: <span className="ltr">CARDCOM_WEBHOOK_SECRET</span></li>
                <li>· {L("משיכה יזומה", "Pull sync")}: <span className="ltr">CARDCOM_TERMINAL, CARDCOM_API_NAME, CARDCOM_API_PASSWORD</span></li>
              </ul>
              <CodeBlock code={`curl -X POST "${cardcomUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"event":"charge.succeeded","ref":"CC-4471182","amount":21060,"client_id":"CC-88412","method":"standing_order","doc":"4471"}'`} />
            </Dev>
          </div>
        </Card>
      </div>

      {/* ── SLACK-SLOT (chair: mount W2's Slack notifications settings component here at merge) ──
          Section "התראות ל-Slack" / "Slack notifications", moved off the personal notifications page.
          Suggested wrapper: <Card id="slack" title={L("התראות ל-Slack", "Slack notifications")}>…</Card> */}

      <Card id="webhooks" title={L("עדכונים יוצאים למערכות אחרות", "Outbound updates (webhooks)")} subtitle={L("כשמשהו קורה כאן (תשלום בוצע, לקוח נפתח…) המערכת שולחת עדכון לכתובת שהגדרתם, ומנסה שוב אוטומטית עד 24 שעות אם נכשל.", "When something happens here (a payment is made, a client is opened…) the system sends an update to your endpoint, retrying automatically for up to 24 hours on failure.")}
        actions={edit ? <><RetryButton /><WebhookButton events={["*", ...WEBHOOK_EVENTS]} /></> : undefined} pad={false}>
        {hooks.length === 0 ? <Empty title={L("אין כתובות מוגדרות", "No endpoints set up")} body={L("הוסיפו כתובת שתקבל עדכונים, למשל כשתשלום בוצע או כשלקוח נפתח.", "Add an endpoint to receive updates, for example when a payment is made or a client is opened.")} /> : (
          <ul className="divide-y divide-[var(--line)]">
            {hooks.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="ltr rounded bg-fill px-2 py-0.5 font-mono text-[12px]">{w.event}</span>
                <div className="min-w-0 flex-1">
                  <div className="ltr truncate text-[13.5px]">{w.url}</div>
                  <div className="text-[12px] text-ink-3">{w.lastAt ? `${L("אחרון", "Last")}: ${w.lastStatus} · ${ago(w.lastAt, locale)}` : L("עוד לא נשלח", "Not sent yet")}{edit && <> · <RevealSecret secret={w.secret} /></>}</div>
                </div>
                {!w.active ? <Pill>{L("מושבת", "Disabled")}</Pill> : w.lastStatus && /^2\d\d$/.test(w.lastStatus) ? <Pill tone="ok" shape="solid">{L("תקין", "OK")}</Pill> : w.lastStatus ? <Pill tone="bad" shape="cross">{L("נכשל", "Failing")}</Pill> : <Pill tone="info">{L("פעיל", "Active")}</Pill>}
                {edit && <><WebhookButton events={["*", ...WEBHOOK_EVENTS]} h={{ id: w.id, event: w.event, url: w.url, active: w.active }} /><WebhookOps id={w.id} /></>}
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-line px-5 py-3">
          <Dev L={L}>
            <p className="text-[12.5px] text-ink-2">{L("כל קריאה נושאת idempotency key, חתומה ב־HMAC-SHA256 בכותרת", "Every call carries an idempotency key and an HMAC-SHA256 signature in")} <span className="ltr">X-Payrail-Signature: t=…,v1=…</span>{L(", וניסיונות חוזרים: 1, 5, 15 דקות, שעה, 3, 6, 12 שעות.", "; retries at 1, 5, 15 minutes, 1, 3, 6, 12 hours.")}</p>
            {deliveries.length > 0 && (
              <div className="scroll-x rounded-lg border border-line">
                <table className="tbl">
                  <thead><tr><th>{L("זמן", "Time")}</th><th>{L("אירוע", "Event")}</th><th>URL</th><th>{L("ניסיונות", "Attempts")}</th><th>{L("סטטוס", "Status")}</th><th>{L("ניסיון הבא / שגיאה", "Next retry / error")}</th></tr></thead>
                  <tbody>
                    {deliveries.map((d) => (
                      <tr key={d.id}>
                        <td><span className="num">{dateTime(d.createdAt)}</span></td>
                        <td className="ltr">{d.event}</td>
                        <td className="ltr max-w-[260px] truncate text-ink-2">{hookUrl(d.webhookId)}</td>
                        <td><span className="num">{d.attempts}</span></td>
                        <td>{d.status === "delivered" ? <Pill tone="ok" shape="solid">{L("נמסר", "Delivered")}</Pill> : d.status === "failed" ? <Pill tone="bad" shape="cross">{L("נכשל", "Failed")}</Pill> : <Pill tone="warn">{L("ממתין לניסיון חוזר", "Retry pending")}</Pill>}</td>
                        <td className="max-w-[320px] text-[12px] text-ink-3"><span className="ltr">{d.nextAt ? dateTime(d.nextAt) : ""}{d.lastError ? ` · ${d.lastError}` : ""}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Dev>
        </div>
      </Card>

      <Card title={L("לוג קליטה", "Intake log")} subtitle={L("כל קריאה נכנסת, מה היא עשתה ומה נדחה", "Every inbound call, what it did and what was rejected")} pad={false}>
        {logs.length === 0 ? <Empty title={L("עוד אין קריאות", "No calls yet")} /> : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>{L("זמן", "Time")}</th><th>{L("מקור", "Source")}</th><th>{L("תוכן", "Content")}</th><th>{L("תוצאה", "Result")}</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap"><span className="num">{dateTime(l.createdAt)}</span></td>
                    <td className="whitespace-nowrap">{l.source}</td>
                    <td className="max-w-[420px] truncate text-ink-2" title={l.body}>{l.body}</td>
                    <td><Pill tone={l.tone === "ok" ? "ok" : l.tone === "bad" ? "bad" : "warn"} shape={l.tone === "ok" ? "solid" : l.tone === "bad" ? "cross" : "hollow"}>{l.result}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Technical details (requests, signatures, environment names), collapsed by default. */
function Dev({ L, children }: { L: (he: string, en: string) => string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-line">
      <summary className="cursor-pointer select-none px-3 py-2 text-[13px] font-medium text-ink-2">{L("למפתחים", "For developers")}</summary>
      <div className="space-y-3 border-t border-line p-3">{children}</div>
    </details>
  );
}
