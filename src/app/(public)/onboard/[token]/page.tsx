import { Check } from "lucide-react";
import { db, j } from "@/lib/db";
import { getI18n } from "@/i18n";
import { audit } from "@/lib/audit";
import { initials, date, termsLabel, addMonths, ym, monthLabel } from "@/lib/format";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { loadInvitation, invitationState, formContext } from "./load";
import { OnboardWizard } from "./OnboardWizard";

export const dynamic = "force-dynamic";

export default async function OnboardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { L, locale } = await getI18n();
  const x = await loadInvitation(token);

  const Shell = ({ org, children }: { org?: { name: string; brand: string }; children: React.ReactNode }) => (
    <div className="min-h-screen bg-canvas">
      <div className="h-1" style={{ background: org?.brand ?? "var(--accent)" }} />
      <header className="mx-auto flex max-w-2xl items-center gap-3 px-4 pb-2 pt-5">
        {org && <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[14px] font-semibold text-canvas" style={{ background: org.brand }}>{initials(org.name)}</span>}
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{org?.name ?? "Payrail"} · {L("קליטת ספק", "Supplier onboarding")}</div>
          <div className="truncate text-[12px] text-ink-3">{L("הפרטים נשמרים אוטומטית · אפשר לצאת ולחזור מאותו קישור", "Details save automatically · you can leave and return from the same link")}</div>
        </div>
        <LangSwitch />
      </header>
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-3">{children}</main>
    </div>
  );

  if (!x) {
    return <Shell><div className="card card-pad text-center"><h1 className="text-[20px]">{L("הקישור אינו תקין", "This link is not valid")}</h1><p className="mt-2 text-ink-2">{L("ייתכן שהקישור הועתק באופן חלקי. פתחו אותו שוב מהמייל, או פנו לאיש הקשר שלכם בחברה.", "The link may have been copied partially. Open it again from the email or contact your company representative.")}</p></div></Shell>;
  }
  const { inv, org } = x;
  const orgV = { name: locale === "en" ? org.nameEn || org.name : org.name, brand: org.brandColor };
  const state = invitationState(inv);
  const sender = inv.sentById ? await db.user.findUnique({ where: { id: inv.sentById }, select: { name: true, email: true } }) : null;

  if (state === "expired") {
    if (inv.status !== "expired") {
      await db.invitation.update({ where: { id: inv.id }, data: { status: "expired" } });
      if (inv.supplier && ["invited"].includes(inv.supplier.status)) await db.supplier.update({ where: { id: inv.supplier.id }, data: { status: "expired" } });
      await audit(null, { orgId: org.id, actorName: "system", action: "invitation.expired", entityType: "Supplier", entityId: inv.supplierId, entityLabel: inv.supplier?.number ?? inv.code, source: "system" });
    }
    return (
      <Shell org={orgV}>
        <div className="card card-pad">
          <div className="kicker mb-2">{L("תוקף הקישור פג", "Link expired")}</div>
          <h1 className="text-[22px]">{L("הקישור לשאלון כבר לא בתוקף", "This onboarding link is no longer valid")}</h1>
          <p className="mt-2 text-ink-2">{L(`הקישור היה בתוקף עד ${date(inv.expiresAt)}. הפרטים שמילאתם נשמרו — בקשו מ־${orgV.name} לשלוח את ההזמנה שוב ותוכלו להמשיך מאותה נקודה.`, `The link was valid until ${date(inv.expiresAt)}. Your answers are saved — ask ${orgV.name} to resend the invitation and continue where you left off.`)}</p>
          {sender && <p className="mt-3 text-[13.5px]">{L("איש קשר", "Contact")}: {sender.name} · <a className="ltr text-accent" href={`mailto:${sender.email}`}>{sender.email}</a></p>}
        </div>
      </Shell>
    );
  }
  if (state === "closed") {
    return <Shell org={orgV}><div className="card card-pad"><h1 className="text-[22px]">{L("ההזמנה אינה פעילה", "This invitation is no longer active")}</h1><p className="mt-2 text-ink-2">{L(`לפרטים פנו ל־${orgV.name}.`, `Please contact ${orgV.name}.`)}</p></div></Shell>;
  }
  if (state === "submitted") {
    return (
      <Shell org={orgV}>
        <div className="card card-pad">
          <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-ok-bg text-ok-ink"><Check size={20} strokeWidth={2} /></div>
          <h1 className="text-[22px]">{L("הפרטים נשלחו לאישור", "Your details were submitted")}</h1>
          <p className="mt-2 text-ink-2">{inv.status === "approved" ? L(`החשבון אושר. הכניסה לאזור האישי בכתובת ${"/portal/login"}.`, "Your account was approved. Sign in to the supplier portal.") : L(`${orgV.name} תבדוק את הפרטים. כשהחשבון יאושר תקבלו מייל עם כניסה לאזור האישי, שם תראו את הפרויקטים, הסכומים והתשלומים שלכם.`, `${orgV.name} will review your details. Once approved you'll get an email with access to your personal area, where you'll see your projects, amounts and payments.`)}</p>
          {inv.status === "approved" && <a href="/portal/login" className="btn btn-primary mt-4">{L("כניסה לפורטל", "Open portal")}</a>}
        </div>
      </Shell>
    );
  }

  // first open → invitation opened, supplier onboarding (state machine: invited → onboarding)
  if (inv.status === "sent") await db.invitation.update({ where: { id: inv.id }, data: { status: "opened" } });
  if (inv.supplier?.status === "invited") {
    await db.supplier.update({ where: { id: inv.supplier.id }, data: { status: "onboarding" } });
    await audit(null, { orgId: org.id, actorName: inv.name || inv.email, action: "supplier.onboarding_started", entityType: "Supplier", entityId: inv.supplier.id, entityLabel: inv.supplier.number, before: { status: "invited" }, after: { status: "onboarding" }, source: "portal" });
  }

  const fc = await formContext(inv);
  const raw = j<Record<string, unknown>>(inv.answers, {});
  const answers: Record<string, string> = Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, String(v ?? "")]));
  if (!answers.email) answers.email = inv.email;
  if (!answers.legalName && inv.name && inv.supplier?.status !== "missing") answers.legalName = inv.name;
  if (!answers.phone && inv.phone) answers.phone = inv.phone;
  const sig = raw._sig as { name?: string; at?: string } | undefined;
  const allDocTypes = [...new Set([...fc.docs, ...(fc.foreign?.docs ?? []), ...(fc.domestic?.docs ?? [])])];
  const docs = inv.supplierId ? await db.document.findMany({ where: { supplierId: inv.supplierId, type: { in: allDocTypes }, status: { not: "rejected" } }, orderBy: { createdAt: "desc" } }) : [];
  const ctt = inv.contractTemplateId ? await db.contractTemplate.findUnique({ where: { id: inv.contractTemplateId } }) : null;
  const now = ym();
  const vars: Record<string, string> = { org: org.name, terms: String(inv.paymentTerms), from: monthLabel(now, locale), to: monthLabel(addMonths(now, ctt?.validityMonths ?? 12), locale) };

  return (
    <Shell org={orgV}>
      <OnboardWizard
        token={inv.token}
        org={{ name: orgV.name, brand: org.brandColor, welcome: (locale === "en" ? org.welcomeTextEn : org.welcomeText) || "" }}
        fc={fc}
        initial={{ answers, step: inv.step, updatedAt: inv.updatedAt.toISOString() }}
        returned={inv.supplier?.status === "missing" ? inv.supplier.statusNote ?? "" : ""}
        docs={Object.fromEntries(docs.map((d) => [d.type, { id: d.id, name: d.name, validUntil: d.validUntil?.toISOString().slice(0, 10) ?? null, version: d.version }]).reverse())}
        agreement={ctt ? { title: locale === "en" ? ctt.nameEn || ctt.name : ctt.name, body: ctt.body ?? "", vars, terms: termsLabel(inv.paymentTerms, locale) } : null}
        signed={sig?.name ? { name: sig.name, at: sig.at ?? "" } : null}
      />
    </Shell>
  );
}
