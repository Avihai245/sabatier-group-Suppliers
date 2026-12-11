import { headers } from "next/headers";
import { requireUser, canView, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { dateTime, ago } from "@/lib/format";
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

  const [keys, hooks, logs, defs, settings] = await Promise.all([
    db.apiKey.findMany({ where: { organizationId: O }, orderBy: [{ revoked: "asc" }, { createdAt: "desc" }] }),
    db.webhook.findMany({ where: { organizationId: O }, orderBy: { createdAt: "asc" } }),
    db.integrationLog.findMany({ where: { organizationId: O }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.clientField.findMany({ where: { organizationId: O }, orderBy: { order: "asc" } }),
    getApiSettings(O),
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

  return (
    <div className="space-y-6">
      <PageHeader kicker={L("הגדרות מערכת", "Settings")} title={L("אינטגרציות ו־API", "Integrations & API")} subtitle={L("איך מידע נכנס למערכת אוטומטית ויוצא ממנה", "How data flows into and out of the system automatically")} />
      {!edit && <Notice tone="info">{L("צפייה בלבד — שינוי אינטגרציות שמור למנהלי מערכת.", "Read only — changing integrations is limited to admins.")}</Notice>}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={L("קליטת לקוחות אוטומטית", "Automatic client intake")} subtitle={L("כל לקוח חדש שנפתח ב־CRM נכנס למערכת כתיק לקוח, בלי הקלדה ידנית.", "Every new CRM client becomes a client file — no typing.")} actions={edit ? <TestRequestButton /> : undefined}>
          <div className="space-y-3">
            <CodeBlock code={curl} />
            <ul className="space-y-1 text-[12.5px] text-ink-2">
              <li>· <span className="ltr">POST /api/v1/clients</span> — {L("יצירה / עדכון לפי ח.פ. שדות חובה", "create / update by company id. Required")}: <span className="ltr">{settings.map.find((m) => m.sys === "name")?.ext}, {settings.map.find((m) => m.sys === "legal")?.ext}</span> {L("(אחרת 422)", "(otherwise 422)")}</li>
              <li>· <span className="ltr">Idempotency-Key</span> — {L("אותה בקשה פעמיים מחזירה את אותה תשובה ולא יוצרת כפילות", "the same request twice returns the same response and never duplicates")}</li>
              <li>· <span className="ltr">GET /api/v1/clients · /api/v1/suppliers · /api/v1/payment-requests?status=approved,paid</span> — {L("קריאה בלבד", "read-only")}</li>
              <li>· {L("מפתח חסר / שגוי / מבוטל", "Missing / wrong / revoked key")} → <span className="ltr">401</span></li>
            </ul>
          </div>
        </Card>

        <Card title={L("מפתחות API", "API keys")} subtitle={L("נשמר רק hash (SHA-256) ותחילית — המפתח המלא מוצג פעם אחת", "Only a SHA-256 hash and prefix are stored — the full key is shown once")} actions={edit ? <NewKeyButton /> : undefined} pad={keys.length === 0}>
          {keys.length === 0 ? <p className="text-[13px] text-ink-3">{L("אין מפתחות. צרו מפתח כדי לחבר CRM.", "No keys. Create one to connect a CRM.")}</p> : (
            <ul className="divide-y divide-[var(--line)]">
              {keys.map((k) => (
                <li key={k.id} className={clsx("flex items-center gap-3 px-5 py-3", k.revoked && "opacity-60")}>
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
        <Card title={L("מיפוי שדות", "Field mapping")} subtitle={L("שדה במערכת החוץ ← שדה בתיק הלקוח. שדות דינמיים שהוספת זמינים כאן אוטומטית.", "External field → client file field. Custom fields you add appear here automatically.")}>
          <MappingForm map={settings.map} targets={targets} options={settings.options} cardcomField={settings.cardcomField ?? ""} fields={defs.map((d) => [d.key, locale === "en" ? d.labelEn || d.label : d.label])} disabled={!edit} />
          <p className="mt-3 text-[12px] text-ink-3">{L("נשמר לארגון (SavedView · screen=api-map).", "Stored per organization (SavedView · screen=api-map).")} {settings.map.map((m) => `${m.ext}→${tName(m.sys)}`).join(" · ")}</p>
        </Card>

        <Card title={L("קארדקום", "Cardcom")} subtitle={L("כל עסקה נקלטת לתיק הלקוח לפי מזהה קארדקום / מספר לקוח / שדה מותאם", "Every transaction lands in the client file by Cardcom id / client number / custom field")}>
          <div className="space-y-3 text-[13px]">
            <div><div className="lbl">{L("כתובת Webhook להדבקה בקארדקום (IndicatorUrl / Webhook)", "Webhook URL to paste in Cardcom (IndicatorUrl / webhook)")}</div>
              <div className="flex items-center gap-2"><code className="ltr min-w-0 flex-1 break-all rounded-lg bg-fill p-2.5 text-[12.5px]">{cardcomUrl}</code><CopyButton text={cardcomUrl} /></div>
            </div>
            <ul className="space-y-1 text-[12.5px] text-ink-2">
              <li>· {L("מקבל JSON, form-encoded או query string. תוצאה לפי event (charge.succeeded / charge.failed) או ResponseCode / Status של קארדקום.", "Accepts JSON, form-encoded or query string. Outcome from event (charge.succeeded / charge.failed) or Cardcom's ResponseCode / Status.")}</li>
              <li>· {L("אסמכתא (ref / TranzactionId / InternalDealNumber) ייחודית — הודעה כפולה לא נקלטת פעמיים.", "The reference (ref / TranzactionId / InternalDealNumber) is unique — a duplicate notice is never recorded twice.")}</li>
              <li>· {L("חיוב שנדחה פותח חריגה ומתריע למנהל הלקוח.", "A declined charge opens an exception and alerts the client owner.")}</li>
              <li>· {L("סוד משותף", "Shared secret")}: {process.env.CARDCOM_WEBHOOK_SECRET ? <Pill tone="ok" shape="solid">CARDCOM_WEBHOOK_SECRET</Pill> : <Pill tone="warn">{L("לא מוגדר — מומלץ להגדיר CARDCOM_WEBHOOK_SECRET", "Not set — set CARDCOM_WEBHOOK_SECRET")}</Pill>}</li>
              <li>· {L("סנכרון יזום (דוח עסקאות)", "Pull sync (transactions report)")}: {cardcomApi ? <Pill tone="ok" shape="solid">{L("מוגדר", "Configured")}</Pill> : <Pill>{L("לא מוגדר (CARDCOM_TERMINAL, CARDCOM_API_NAME, CARDCOM_API_PASSWORD)", "Not configured (CARDCOM_TERMINAL, CARDCOM_API_NAME, CARDCOM_API_PASSWORD)")}</Pill>}</li>
            </ul>
            <CodeBlock code={`curl -X POST "${cardcomUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"event":"charge.succeeded","ref":"CC-4471182","amount":21060,"client_id":"CC-88412","method":"standing_order","doc":"4471"}'`} />
          </div>
        </Card>
      </div>

      <Card title={L("Webhooks יוצאים", "Outbound webhooks")} subtitle={L("כל קריאה נשמרת עם idempotency key, חתומה ב־HMAC-SHA256 (X-Payrail-Signature: t=…,v1=…) וניסיון חוזר אוטומטי עד 24 שעות.", "Every call carries an idempotency key, an HMAC-SHA256 signature (X-Payrail-Signature: t=…,v1=…) and automatic retries for up to 24 hours.")}
        actions={edit ? <><RetryButton /><WebhookButton events={["*", ...WEBHOOK_EVENTS]} /></> : undefined} pad={false}>
        {hooks.length === 0 ? <Empty title={L("אין Webhooks", "No webhooks")} body={L("הוסיפו כתובת שתקבל אירועים כמו payment.paid או client.created.", "Add an endpoint to receive events such as payment.paid or client.created.")} /> : (
          <ul className="divide-y divide-[var(--line)]">
            {hooks.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="ltr rounded bg-fill px-2 py-0.5 font-mono text-[12px]">{w.event}</span>
                <div className="min-w-0 flex-1">
                  <div className="ltr truncate text-[13.5px]">{w.url}</div>
                  <div className="text-[12px] text-ink-3">{w.lastAt ? `${L("אחרון", "Last")}: ${w.lastStatus} · ${ago(w.lastAt, locale)}` : L("עוד לא נשלח", "Not sent yet")}{edit && <> · <RevealSecret secret={w.secret} /></>}</div>
                </div>
                {!w.active ? <Pill>{L("מושבת", "Disabled")}</Pill> : w.lastStatus && /^2\d\d$/.test(w.lastStatus) ? <Pill tone="ok" shape="solid">{w.lastStatus}</Pill> : w.lastStatus ? <Pill tone="bad" shape="cross">{w.lastStatus}</Pill> : <Pill tone="info">{L("פעיל", "Active")}</Pill>}
                {edit && <><WebhookButton events={["*", ...WEBHOOK_EVENTS]} h={{ id: w.id, event: w.event, url: w.url, active: w.active }} /><WebhookOps id={w.id} /></>}
              </li>
            ))}
          </ul>
        )}
        {deliveries.length > 0 && (
          <div className="scroll-x border-t border-line">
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
