"use client";
import { SignWorkspace, type WField } from "@/components/signature/SignWorkspace";
import { useI18n } from "@/i18n/client";
import { signInternal } from "../../actions";

export function InternalSign({ contractId, name, fields, third }: { contractId: string; name: string; fields: WField[]; third: boolean }) {
  const { L } = useI18n();
  return (
    <SignWorkspace
      pdfUrl={`/api/contracts/${contractId}/pdf`} fields={fields} signerName={name} action={signInternal} hidden={{ contractId }}
      title={third ? L("מילוי וחתימה · יועץ משפטי", "Fill in & sign · legal counsel") : L("מילוי וחתימה · בשם החברה", "Fill in & sign · on behalf of the company")}
      consentText={L("קראתי את המסמך ואני מוסמך/ת לחתום עליו בשם החברה. חתימה אלקטרונית זו מחייבת כחתימה בכתב יד.", "I have read the document and am authorised to sign it on behalf of the company. This electronic signature is binding like a handwritten one.")}
      recordedHint={L("יתועדו ביומן הביקורת: שם, זמן, כתובת הרשת, הדפדפן, זהות המשתמש המחובר, השדות שמולאו והגרסה המדויקת של המסמך", "Recorded in the audit trail: name, time, network address, browser, signed-in identity, the fields you filled and the exact version of the document")}
      submitLabel={L("חתימה", "Sign")}
    />
  );
}
