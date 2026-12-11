import { db } from "@/lib/db";
import { PageHeader, Card, KV } from "@/components/ui";
import { ENTITY_TYPES } from "@/lib/status";
import { termsLabel } from "@/lib/format";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { portalCtx, ownerOf } from "../../_lib/ctx";
import { ProfileForm, ContactRow, AddContact } from "./ProfileForms";

export default async function PortalProfile() {
  const { sup, L, locale, contact } = await portalCtx();
  const [contacts, owner] = await Promise.all([db.supplierContact.findMany({ where: { supplierId: sup.id }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }), ownerOf(sup)]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader kicker={L("פורטל ספקים", "Supplier portal")} title={L("פרופיל", "Profile")} subtitle={L("פרטי קשר ואנשי קשר. שינוי שם משפטי או מספר עוסק — דרך איש הקשר בחברה.", "Contact details and people. Legal name or company ID changes go through your company contact.")} />
      <Card title={L("פרטי הספק", "Supplier details")}>
        <KV rows={[
          [L("שם משפטי", "Legal name"), sup.name],
          [L("ח.פ / ע.מ", "Company ID"), <span key="l" className="ltr num">{sup.legalId ?? "—"}</span>],
          [L("סוג ישות", "Entity type"), sup.entityType ? ENTITY_TYPES[sup.entityType]?.[locale === "en" ? 1 : 0] ?? sup.entityType : "—"],
          [L("מספר ספק", "Supplier no."), <span key="n" className="ltr">{sup.number}</span>],
          [L("אימייל לחיובים", "Billing email"), <span key="e" className="ltr">{sup.email ?? "—"}</span>],
          [L("תנאי תשלום", "Payment terms"), termsLabel(sup.paymentTerms, locale)],
          [L("איש קשר בחברה", "Company contact"), owner ? `${owner.name} · ${owner.email}` : "—"],
        ]} />
      </Card>
      <Card title={L("פרטי קשר", "Contact details")}>
        <ProfileForm initial={{ contactName: sup.contactName ?? "", phone: sup.phone ?? "", address: sup.address ?? "" }} />
      </Card>
      <Card title={L("אנשי קשר", "Contacts")} subtitle={L("אנשי קשר עם אימייל יכולים להיכנס לפורטל בקוד חד־פעמי", "Contacts with an email can sign in to the portal with a one-time code")} actions={<AddContact />} pad={false}>
        <ul className="divide-y divide-[var(--line)]">
          {contacts.map((c) => <ContactRow key={c.id} c={{ id: c.id, name: c.name, role: c.role ?? "", email: c.email ?? "", phone: c.phone ?? "", isPrimary: c.isPrimary, notify: c.notify, me: contact?.id === c.id }} />)}
        </ul>
      </Card>
      <Card title={L("שפה", "Language")}><LangSwitch /></Card>
    </div>
  );
}
