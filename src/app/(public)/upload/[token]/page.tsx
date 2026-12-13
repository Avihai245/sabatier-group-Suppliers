import { redirect } from "next/navigation";
import { getI18n } from "@/i18n";
import { getPortalSupplier, portalOpen } from "@/lib/portal";
import { logoUrl } from "@/lib/branding";
import { money, date, monthLabel } from "@/lib/format";
import { DOC_TYPES, pair } from "@/lib/status";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { resolveUpload } from "./lib";
import { UploadForm } from "./UploadForm";

export const metadata = { title: "Payrail · העלאת מסמך" };

export default async function SupplierUpload({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { L, locale } = await getI18n();
  const u = await resolveUpload(token);
  if (!u) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <div className="mb-4 flex justify-end"><LangSwitch /></div>
        <div className="card card-pad text-center"><h1 className="text-[20px]">{L("הקישור אינו תקף", "This link is not valid")}</h1><p className="mt-2 text-ink-2">{L("ייתכן שהבקשה בוטלה. פנו לאיש הקשר שלכם בחברה לקבלת קישור חדש.", "The request may have been cancelled. Ask your company contact for a new link.")}</p></div>
      </div>
    );
  }
  const { dr, org, pays, missing } = u;
  // requested from the request screen before any payment: no payment to pick, and no "you were paid" wording
  const beforePay = dr.type === "tax_invoice" && !dr.paymentId;
  // a supplier already signed in to the portal uploads receipts through the portal's payment form
  const me = await getPortalSupplier();
  if (me && me.id === dr.supplierId && portalOpen(me) && !beforePay && u.open) {
    const target = (dr.paymentId ? pays.find((p) => p.id === dr.paymentId && p.receiptStatus === "missing") : null) ?? missing[0];
    redirect(target ? `/portal/payments#p-${target.id}` : "/portal/payments");
  }
  const logo = logoUrl(org);
  const orgName = locale === "en" ? org.nameEn || org.name : org.name;
  const [py, pm] = (dr.period ?? new Date().toISOString().slice(0, 7)).split("-");
  const linked = dr.paymentId ? pays.find((p) => p.id === dr.paymentId) : null;
  const preselect = (linked && linked.receiptStatus === "missing" ? linked : missing.find((p) => p.request.billingMonth === dr.period) ?? missing[0])?.id ?? "";
  const docType = pair(DOC_TYPES, dr.type, locale);
  return (
    <div className="mx-auto min-h-screen max-w-md px-4 pb-12 pt-6">
      <header className="mb-5 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} alt="" className="h-10 w-10 rounded-[10px] object-cover" /> : <div className="grid h-10 w-10 place-items-center rounded-[10px] font-[family-name:var(--font-display)] text-[15px] font-semibold text-white" style={{ background: org.brandColor }}>{orgName.slice(0, 2)}</div>}
        <div className="min-w-0 flex-1"><div className="truncate font-medium">{orgName}</div><div className="text-[12px] text-ink-3">{L("פורטל ספקים", "Supplier portal")}</div></div>
        <LangSwitch />
      </header>
      <UploadForm
        token={token} open={u.open} supplierName={dr.supplier.name} orgName={orgName} docType={docType}
        intro={beforePay
          ? L(`${orgName} מבקשת ${docType} עבור דרישת התשלום ${dr.note ?? ""} (חודש חיוב ${monthLabel(dr.period ?? "", "he")}). המסמך נדרש לפני ביצוע התשלום.`, `${orgName} asks for a ${docType.toLowerCase()} for payment request ${dr.note ?? ""} (billing month ${monthLabel(dr.period ?? "", "en")}). It is needed before the payment is made.`)
          : L(`קיבלת תשלום מ${orgName}. להשלמת הרישום בהנהלת החשבונות נדרשת ${docType} עבור התשלום ועבור חודש החיוב.`, `You received a payment from ${orgName}. To complete the accounting record we need a ${docType.toLowerCase()} for the payment and billing month.`)}
        payments={(beforePay ? [] : pays).map((p) => ({ id: p.id, label: `${p.number} · ${date(p.paidAt)} · ${money(p.amount, p.currency)} · ${monthLabel(p.request.billingMonth, locale)}${p.receiptStatus === "received" ? ` · ${L("התקבל", "received")}` : ""}`, received: p.receiptStatus === "received", amount: Math.round((p.request.netAmount > 0 && p.request.total > 0 ? (p.amount * p.request.total) / p.request.netAmount : p.amount) * 100) / 100, month: p.request.billingMonth, currency: p.currency }))}
        preselect={preselect} month={pm} year={py}
      />
      <div className="mt-6 text-center text-[12px] text-ink-3">{L("המסמך נשמר בתיק הספק ומקושר אוטומטית לתשלום ולחודש החיוב", "The document is filed with the supplier and linked automatically to the payment and billing month")}</div>
    </div>
  );
}
