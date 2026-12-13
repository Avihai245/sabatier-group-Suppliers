import Link from "next/link";
import { getI18n } from "@/i18n";
import { BackButton } from "@/components/states/BackButton";

// Inside the app (with its menu): a record that doesn't exist, was deleted, or isn't open to this user.
export default async function RecordNotFound() {
  const { L } = await getI18n();
  return (
    <div className="card mx-auto mt-10 max-w-lg card-pad text-center" role="alert">
      <div className="kicker mb-2">{L("לא נמצא", "Not found")}</div>
      <h1 className="text-[20px]">{L("הרשומה לא נמצאה — ייתכן שנמחקה או שאין לך גישה", "Record not found: it may have been deleted, or you don't have access")}</h1>
      <p className="mt-2 text-ink-2">{L("אם קיבלת קישור ממישהו, בקשו ממנו לבדוק אותו או פנו למנהל המערכת.", "If someone sent you this link, ask them to check it, or contact your system administrator.")}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <BackButton />
        <Link href="/" className="btn">{L("ללוח הבקרה", "To the dashboard")}</Link>
      </div>
    </div>
  );
}
