import type { Metadata } from "next";
import { getI18n } from "@/i18n";
import { dateTime, date } from "@/lib/format";
import { signatureByToken, signBlocker, currentSigner, signerFields, markViewed, SIGNER_ROLES, type SignerRole } from "@/lib/contracts";
import { db } from "@/lib/db";
import { clientIp } from "@/lib/auth";
import { isSignVerified, maskEmail } from "@/lib/signing";
import { SignFlow, LangSwitch } from "./SignFlow";

export const metadata: Metadata = { title: "חתימה דיגיטלית · Digital signature", robots: { index: false } };

export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { L, locale } = await getI18n();
  const sig = await signatureByToken(token);

  if (!sig) {
    return (
      <Frame org={null} brand={null}>
        <State tone="bad" title={L("הקישור אינו תקין", "This link is not valid")} body={L("ייתכן שהקישור הוחלף בקישור חדש. בקשו מהשולח לשלוח את החוזה מחדש.", "It may have been replaced by a newer link. Ask the sender to resend the contract.")} />
      </Frame>
    );
  }
  const c = sig.contract;
  const org = c.supplier.organization;
  const orgName = locale === "en" ? org.nameEn || org.name : org.name;
  const block = signBlocker(sig);
  const completed = !!c.finalPdfPath && ["active", "renew", "expired"].includes(c.status);
  const verified = await isSignVerified(sig);
  const sigs = [...c.signatures].sort((a, b) => a.order - b.order);
  const cur = currentSigner(sigs);
  const roleLabel = (r: string) => (locale === "en" ? SIGNER_ROLES[r as SignerRole]?.[1] : SIGNER_ROLES[r as SignerRole]?.[0]) ?? r;

  const header = (
    <div className="mb-5">
      <div className="kicker mb-1.5"><span className="ltr">{c.number}</span> · {L("חתימה דיגיטלית", "Digital signature")}</div>
      <h1 className="text-[22px] leading-tight sm:text-[26px]">{c.title}</h1>
      <div className="mt-1.5 text-[13.5px] text-ink-2">{orgName} ↔ {c.supplier.name} · {L("תוקף", "Valid")} <span className="num">{date(c.validFrom)} — {date(c.validTo)}</span></div>
      <ol className="mt-4 flex flex-wrap gap-2">
        {sigs.map((s) => (
          <li key={s.id} className={`pill ${s.status === "signed" ? "pill-ok" : s.status === "declined" ? "pill-bad" : cur?.id === s.id ? "pill-warn" : "pill-neutral"}`}>
            <i className={`dot ${s.status === "signed" ? "dot-solid" : s.status === "declined" ? "dot-cross" : "dot-hollow"}`} />
            {s.order}. {s.id === sig.id ? L("את/ה", "You") : s.name} · {roleLabel(s.signerRole)}
          </li>
        ))}
      </ol>
    </div>
  );

  let body: React.ReactNode;
  if (block === "declined") {
    const d = sigs.find((s) => s.status === "declined");
    body = <State tone="bad" title={L("החוזה נדחה לחתימה", "This contract was declined")} body={d?.declineReason ? `${d.name}: ${d.declineReason}` : L("לא ניתן לחתום על המסמך.", "The document can no longer be signed.")} />;
  } else if (completed) {
    body = <SignFlow token={token} mode="completed" verified={verified} signerName={sig.name} maskedEmail={maskEmail(sig.email)} finalHash={c.sha256 ?? ""} signedAt={sig.signedAt ? dateTime(sig.signedAt) : ""} />;
  } else if (block === "signed") {
    body = <State tone="ok" title={L("חתמת על המסמך · תודה", "You signed · thank you")} body={`${L("נחתם", "Signed")} ${dateTime(sig.signedAt)}. ${cur ? L(`ממתין כעת לחתימת ${cur.name}. עותק חתום יישלח אליך במייל כשכל הצדדים יחתמו.`, `Now waiting for ${cur.name}. You'll receive the signed copy by email once everyone has signed.`) : ""}`} />;
  } else if (block === "not_your_turn") {
    body = <State tone="info" title={L("עדיין לא תורך לחתום", "Not your turn yet")} body={L(`המסמך ממתין לחתימת ${cur?.name ?? "חותם קודם"}. נשלח אליך מייל ברגע שיגיע תורך.`, `The document is waiting for ${cur?.name ?? "a previous signer"}. We'll email you as soon as it's your turn.`)} />;
  } else if (block === "closed") {
    body = <State tone="info" title={L("המסמך אינו פתוח לחתימה", "This document is not open for signing")} body={L("פנו לשולח לקבלת עותק עדכני.", "Contact the sender for an up-to-date copy.")} />;
  } else {
    let fields: ReturnType<typeof signerFields> = [];
    if (verified) {
      const tpl = c.templateId ? await db.contractTemplate.findFirst({ where: { id: c.templateId, organizationId: c.organizationId }, select: { fields: true } }) : null;
      fields = signerFields(c, tpl, sig.signerRole);
      await markViewed(sig, await clientIp());
    }
    body = <SignFlow token={token} mode="sign" verified={verified} fields={fields} signerName={sig.typedName || sig.name} maskedEmail={maskEmail(sig.email)} finalHash="" signedAt="" roleLabel={roleLabel(sig.signerRole)} orgName={orgName} />;
  }

  return (
    <Frame org={orgName} brand={org.brandColor}>
      {header}
      {body}
    </Frame>
  );
}

function Frame({ org, brand, children }: { org: string | null; brand: string | null; children: React.ReactNode }) {
  const initials = (org ?? "P").replace(/["׳'״]/g, "").split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-surface/70">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg text-[13px] font-semibold text-[var(--on-accent)]" style={{ background: brand ?? "var(--accent-solid)" }}>{initials}</span>
          <div className="min-w-0 flex-1"><div className="truncate font-medium">{org ?? "Payrail"}</div><div className="text-[11.5px] text-ink-3">Payrail e-signature</div></div>
          <LangSwitch />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">{children}</main>
    </div>
  );
}

function State({ tone, title, body }: { tone: "ok" | "bad" | "info"; title: string; body?: string }) {
  return (
    <div className="card card-pad text-center">
      <div className={`mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full ${tone === "ok" ? "bg-ok-bg text-ok-ink" : tone === "bad" ? "bg-bad-bg text-bad-ink" : "bg-accent-100 text-accent"}`}>{tone === "ok" ? "✓" : tone === "bad" ? "✕" : "…"}</div>
      <h2 className="text-[18px]">{title}</h2>
      {body && <p className="mx-auto mt-2 max-w-[52ch] text-[14px] text-ink-2">{body}</p>}
    </div>
  );
}
