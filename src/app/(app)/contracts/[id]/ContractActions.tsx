"use client";
import { useRef, useState } from "react";
import { ActionForm, ActionButton, ModalButton, SubmitButton } from "@/components/ui/client";
import { SignaturePad, type SignaturePadHandle } from "@/components/signature/SignaturePad";
import { useI18n } from "@/i18n/client";
import { signInternal, remindSigner, resend, renew, cancelContract } from "../actions";

export function SignAsCompany({ contractId, name, label, docHashShort }: { contractId: string; name: string; label: string; docHashShort: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={label} title={L("חתימה בשם החברה", "Sign on behalf of the company")} variant="primary" wide>
      {(close) => <SignForm contractId={contractId} name={name} docHashShort={docHashShort} onDone={close} />}
    </ModalButton>
  );
}

function SignForm({ contractId, name, docHashShort, onDone }: { contractId: string; name: string; docHashShort: string; onDone: () => void }) {
  const { L } = useI18n();
  const pad = useRef<SignaturePadHandle>(null);
  const [empty, setEmpty] = useState(true);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [typed, setTyped] = useState(name);
  const [consent, setConsent] = useState(false);
  const [img, setImg] = useState("");
  return (
    <ActionForm action={signInternal} onDone={onDone}>
      {(s) => (
        <div className="space-y-4">
          <input type="hidden" name="contractId" value={contractId} />
          <input type="hidden" name="imageData" value={img} />
          <div className="seg" role="tablist">
            <button type="button" aria-pressed={mode === "draw"} onClick={() => setMode("draw")}>{L("ציור חתימה", "Draw")}</button>
            <button type="button" aria-pressed={mode === "type"} onClick={() => setMode("type")}>{L("חתימה מוקלדת", "Type")}</button>
          </div>
          {mode === "draw" ? (
            <SignaturePad ref={pad} height={170} onChange={(e) => { setEmpty(e); setImg(e ? "" : pad.current?.toDataURL() ?? ""); }} />
          ) : (
            <TypedSignature text={typed} onImage={(d) => { setImg(d); setEmpty(!d); }} />
          )}
          <label className="block">
            <span className="lbl">{L("שם מלא", "Full name")}</span>
            <input name="typedName" className="inp" value={typed} onChange={(e) => setTyped(e.target.value)} required maxLength={120} />
          </label>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" name="consent" value="1" className="chk mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{L("קראתי את המסמך ואני מוסמך/ת לחתום עליו בשם החברה. חתימה אלקטרונית זו מחייבת כחתימה בכתב יד.", "I have read the document and am authorised to sign it on behalf of the company. This electronic signature is binding like a handwritten one.")}</span>
          </label>
          {s.fieldErrors?.consent && <div className="err">{s.fieldErrors.consent}</div>}
          <p className="hint">{L("יתועדו: שם, זמן, IP, דפדפן, אימות משתמש מחובר ו־hash של המסמך", "Recorded: name, time, IP, browser, signed-in identity and document hash")} <span className="ltr num">{docHashShort}</span></p>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" className="btn btn-ghost" onClick={onDone}>{L("ביטול", "Cancel")}</button>
            <SubmitButton disabled={empty || !consent || !typed.trim()}>{L("חתימה", "Sign")}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

/** Renders a typed name in a script-like style to a PNG (used as the signature image). */
export function TypedSignature({ text, onImage }: { text: string; onImage: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef("");
  const draw = (c: HTMLCanvasElement | null) => {
    ref.current = c;
    if (!c) return;
    const t = text.trim();
    const ctx = c.getContext("2d")!;
    c.width = 900; c.height = 220;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!t) { if (last.current) { last.current = ""; onImage(""); } return; }
    ctx.fillStyle = "#13233a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = 96;
    ctx.font = `italic 600 ${size}px "Segoe Script","Brush Script MT","Snell Roundhand",cursive,serif`;
    while (ctx.measureText(t).width > 840 && size > 30) { size -= 4; ctx.font = `italic 600 ${size}px "Segoe Script","Brush Script MT",cursive,serif`; }
    ctx.direction = /[֐-׿]/.test(t) ? "rtl" : "ltr";
    ctx.fillText(t, 450, 115);
    const d = c.toDataURL("image/png");
    if (d !== last.current) { last.current = d; setTimeout(() => onImage(d), 0); }
  };
  return <div className="rounded-lg border border-line-2 bg-white p-2"><canvas ref={draw} key={text} className="h-[120px] w-full object-contain" /></div>;
}

export function RemindButton({ contractId, label }: { contractId: string; label: string }) {
  return <ActionButton action={remindSigner} fields={{ contractId }}>{label}</ActionButton>;
}

export function ResendButton({ contractId, label, confirm }: { contractId: string; label: string; confirm: string }) {
  return <ActionButton action={resend} fields={{ contractId }} confirm={confirm} variant="ghost">{label}</ActionButton>;
}

export function RenewButton({ contractId, title, value, from, to }: { contractId: string; title: string; value: string; from: string; to: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("חידוש מוקדם", "Early renewal")} title={L("חידוש חוזה", "Renew contract")} variant="ghost">
      {(close) => (
        <ActionForm action={renew} onDone={close}>
          {(s) => (
            <div className="space-y-4">
              <input type="hidden" name="contractId" value={contractId} />
              <p className="text-[13px] text-ink-2">{L("ייווצר חוזה חדש מאותה תבנית עם תוקף חדש, והוא יישלח לחתימה לפי סדר החותמים. החוזה הנוכחי יסומן ״לחידוש״.", "A new contract is created from the same template with a new validity period and sent for signature. The current one is marked “renewal due”.")}</p>
              <label className="block"><span className="lbl">{L("כותרת", "Title")}</span><input name="title" className="inp" defaultValue={title} /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">{L("בתוקף מ־", "Valid from")}</span><input type="date" name="validFrom" className="inp ltr" defaultValue={from} required /></label>
                <label className="block"><span className="lbl">{L("בתוקף עד", "Valid to")}</span><input type="date" name="validTo" className="inp ltr" defaultValue={to} required />{s.fieldErrors?.validTo && <div className="err">{s.fieldErrors.validTo}</div>}</label>
              </div>
              <label className="block"><span className="lbl">{L("שווי", "Value")}</span><input name="value" className="inp" defaultValue={value} /></label>
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button>
                <SubmitButton>{L("יצירה ושליחה לחתימה", "Create & send")}</SubmitButton>
              </div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function CancelButton({ contractId }: { contractId: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("ביטול החוזה", "Cancel contract")} title={L("ביטול חוזה שממתין לחתימה", "Cancel a contract awaiting signature")} variant="danger">
      {(close) => (
        <ActionForm action={cancelContract} onDone={close}>
          {(s) => (
            <div className="space-y-4">
              <input type="hidden" name="contractId" value={contractId} />
              <p className="text-[13px] text-ink-2">{L("הקישורים לחתימה יבוטלו והחוזה יסומן ״נדחה לחתימה״. הנימוק נשמר ב־Audit Log.", "Signing links stop working and the contract is marked declined. The reason is kept in the audit log.")}</p>
              <label className="block"><span className="lbl">{L("נימוק (חובה)", "Reason (required)")}</span><textarea name="reason" className="txt" rows={3} required minLength={3} />{s.fieldErrors?.reason && <div className="err">{s.fieldErrors.reason}</div>}</label>
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <button type="button" className="btn btn-ghost" onClick={close}>{L("חזרה", "Back")}</button>
                <SubmitButton variant="danger">{L("ביטול החוזה", "Cancel contract")}</SubmitButton>
              </div>
            </div>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}
