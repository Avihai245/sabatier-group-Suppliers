"use client";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { setupOrgAction } from "../actions";

type O = { name: string; nameEn: string; legalId: string; vatRate: number; defaultTerms: number; usdRate: number; brandColor: string; welcomeText: string; currency: string };
export function SetupForm({ org }: { org: O }) {
  const { L } = useI18n();
  return (
    <ActionForm action={setupOrgAction} className="card card-pad mt-8 grid gap-4 sm:grid-cols-2">
      <label><span className="lbl">{L("שם החברה", "Company name")}</span><input className="inp" name="name" defaultValue={org.name} required /></label>
      <label><span className="lbl">{L("שם באנגלית", "English name")}</span><input className="inp ltr" name="nameEn" defaultValue={org.nameEn} /></label>
      <label><span className="lbl">{L("ח.פ", "Company ID")}</span><input className="inp ltr" name="legalId" defaultValue={org.legalId} /></label>
      <label><span className="lbl">{L("מטבע ברירת מחדל", "Default currency")}</span><select className="sel" name="currency" defaultValue={org.currency}><option>ILS</option><option>USD</option></select></label>
      <label><span className="lbl">{L("מע״מ %", "VAT %")}</span><input className="inp ltr" name="vatRate" type="number" step="0.1" defaultValue={org.vatRate} /></label>
      <label><span className="lbl">{L("תנאי תשלום ברירת מחדל (ימים)", "Default payment terms (days)")}</span><input className="inp ltr" name="defaultTerms" type="number" defaultValue={org.defaultTerms} /></label>
      <label><span className="lbl">{L("שער דולר", "USD rate")}</span><input className="inp ltr" name="usdRate" type="number" step="0.01" defaultValue={org.usdRate} /></label>
      <label><span className="lbl">{L("צבע מותג", "Brand colour")}</span><input className="inp h-10 p-1" name="brandColor" type="color" defaultValue={org.brandColor} /></label>
      <label className="sm:col-span-2"><span className="lbl">{L("הודעת פתיחה לספקים", "Welcome message for suppliers")}</span><textarea className="txt" name="welcomeText" defaultValue={org.welcomeText} /></label>
      <div className="sm:col-span-2 flex justify-end"><SubmitButton>{L("סיום והמשך", "Finish")}</SubmitButton></div>
    </ActionForm>
  );
}
