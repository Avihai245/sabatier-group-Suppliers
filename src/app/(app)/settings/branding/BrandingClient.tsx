"use client";
import { useEffect, useState } from "react";
import { ActionForm, SubmitButton, FileDrop, ActionButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { saveBrandingAction, removeLogoAction } from "./actions";

type B = { orgName: string; orgNameEn: string; brandColor: string; welcomeText: string; welcomeTextEn: string; logo: string | null };

export function BrandingEditor({ initial, editable }: { initial: B; editable: boolean }) {
  const { L } = useI18n();
  const [color, setColor] = useState(initial.brandColor);
  const [he, setHe] = useState(initial.welcomeText);
  const [en, setEn] = useState(initial.welcomeTextEn);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(initial.logo);
  const [lang, setLang] = useState<"he" | "en">("he");
  useEffect(() => {
    if (!file) { setPreview(initial.logo); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file, initial.logo]);
  const valid = /^#[0-9a-fA-F]{6}$/.test(color);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <ActionForm action={saveBrandingAction} className="card card-pad space-y-4">
        {(s) => (
          <>
            <div>
              <span className="lbl">{L("לוגו", "Logo")}</span>
              {editable ? <FileDrop name="logo" accept="image/png,image/jpeg,image/webp" hint={L("PNG, JPG או WEBP · עד 2MB · רקע שקוף מומלץ", "PNG, JPG or WEBP · up to 2MB · transparent background recommended")} onFile={setFile} /> : <div className="hint">{initial.logo ? L("הועלה לוגו", "A logo is uploaded") : L("אין לוגו", "No logo")}</div>}
              {s.fieldErrors?.logo && <div className="err">{s.fieldErrors.logo}</div>}
            </div>
            <label className="block">
              <span className="lbl">{L("צבע מותג", "Brand colour")}</span>
              <div className="flex items-center gap-2">
                <input type="color" value={valid ? color : "#7aa6d0"} onChange={(e) => setColor(e.target.value)} disabled={!editable} className="h-9 w-12 cursor-pointer rounded-md border border-line bg-transparent" aria-label={L("בחירת צבע", "Pick colour")} />
                <input name="brandColor" value={color} onChange={(e) => setColor(e.target.value)} disabled={!editable} className="inp ltr w-32" />
              </div>
              {s.fieldErrors?.brandColor ? <div className="err">{s.fieldErrors.brandColor}</div> : <div className="hint">{L("משמש לכפתורים ולפס העליון בחוויית הספק", "Used for buttons and the top bar in the supplier experience")}</div>}
            </label>
            <label className="block">
              <span className="lbl">{L("הודעת פתיחה (עברית)", "Welcome text (Hebrew)")}</span>
              <textarea name="welcomeText" dir="rtl" rows={3} maxLength={500} value={he} onChange={(e) => setHe(e.target.value)} disabled={!editable} className="txt" />
            </label>
            <label className="block">
              <span className="lbl">{L("הודעת פתיחה (אנגלית)", "Welcome text (English)")}</span>
              <textarea name="welcomeTextEn" dir="ltr" rows={3} maxLength={500} value={en} onChange={(e) => setEn(e.target.value)} disabled={!editable} className="txt" />
            </label>
            {editable && <div className="flex justify-end"><SubmitButton disabled={!valid}>{L("שמירת מיתוג", "Save branding")}</SubmitButton></div>}
          </>
        )}
      </ActionForm>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="kicker flex-1">{L("תצוגה מקדימה · חוויית הספק", "Preview · supplier experience")}</div>
          <div className="seg">
            <button type="button" aria-pressed={lang === "he"} onClick={() => setLang("he")}>עברית</button>
            <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
          </div>
          {editable && initial.logo && <ActionButton action={removeLogoAction} size="sm" variant="ghost" confirm={L("להסיר את הלוגו?", "Remove the logo?")}>{L("הסרת לוגו", "Remove logo")}</ActionButton>}
        </div>
        <div className="card overflow-hidden" dir={lang === "en" ? "ltr" : "rtl"}>
          <div className="h-1.5" style={{ background: valid ? color : undefined }} />
          <div className="flex items-center gap-3 border-b border-line px-5 py-4">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="logo" className="h-9 max-w-[140px] object-contain" />
            ) : (
              <span className="grid h-9 w-9 place-items-center rounded-lg text-[15px] font-semibold text-canvas" style={{ background: valid ? color : undefined }}>{(lang === "en" ? initial.orgNameEn || initial.orgName : initial.orgName).slice(0, 1)}</span>
            )}
            <div className="min-w-0 flex-1">
              <div className="font-medium">{lang === "en" ? initial.orgNameEn || initial.orgName : initial.orgName}</div>
              <div className="text-[12px] text-ink-3">{lang === "en" ? "Supplier onboarding" : "קליטת ספק חדש"}</div>
            </div>
            <span className="text-[12px] text-ink-3">{lang === "en" ? "Saved 12 seconds ago" : "נשמר לפני 12 שניות"}</span>
          </div>
          <div className="space-y-4 px-5 py-5">
            <p className="text-[14px] leading-relaxed text-ink-2">{(lang === "en" ? en : he) || (lang === "en" ? "Welcome text appears here." : "כאן תופיע הודעת הפתיחה.")}</p>
            <ol className="flex flex-wrap gap-2 text-[12px]">
              {(lang === "en" ? ["Business", "Contact", "Tax", "Bank", "Documents", "Agreement", "Review"] : ["פרטי העסק", "איש קשר", "מס", "בנק", "מסמכים", "הסכם", "סקירה"]).map((t, i) => (
                <li key={t} className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1" style={i === 0 && valid ? { borderColor: color, color } : undefined}>
                  <span className="num">{i + 1}</span>{t}
                </li>
              ))}
            </ol>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><div className="lbl">{lang === "en" ? "Registered business name" : "שם העסק הרשום"}</div><div className="inp" /></div>
              <div><div className="lbl">{lang === "en" ? "Company / dealer ID" : "ח.פ / ע.מ"}</div><div className="inp" /></div>
            </div>
            <div className="flex justify-end">
              <span className="btn text-canvas" style={valid ? { background: color, borderColor: color } : undefined}>{lang === "en" ? "Continue" : "המשך"}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
