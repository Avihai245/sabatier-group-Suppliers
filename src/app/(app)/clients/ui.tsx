"use client";
// Client components shared by the clients list and the client file.
import { useState } from "react";
import { ActionForm, ModalButton, SubmitButton, ActionButton } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";
import { createClient, syncCardcomNow } from "./actions";

type Opt = { id: string; name: string };

export function FieldErr({ s, k }: { s: ActionResult; k: string }) {
  const e = s.fieldErrors?.[k];
  return e ? <div className="err">{e}</div> : null;
}

export function PartnerFields({ partners, defaults, s }: { partners: Opt[]; defaults?: { partnerId?: string | null; partnerDir?: string | null; feeType?: string | null; fee?: number | null }; s: ActionResult }) {
  const { L } = useI18n();
  const [pid, setPid] = useState(defaults?.partnerId ?? "");
  const [ft, setFt] = useState(defaults?.feeType ?? "pct");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="lbl">{L("מקור הלקוח", "Client source")}</span>
        <select name="partnerId" className="sel" value={pid} onChange={(e) => setPid(e.target.value)}>
          <option value="">{L("ישיר · בלי שותף", "Direct · no partner")}</option>
          {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {pid && (
        <>
          <label className="block">
            <span className="lbl">{L("כיוון", "Direction")}</span>
            <select name="partnerDir" className="sel" defaultValue={defaults?.partnerDir ?? "in"}>
              <option value="in">{L("הגיע דרך השותף", "Referred in by partner")}</option>
              <option value="out">{L("הפנינו לשותף", "Referred out to partner")}</option>
              <option value="joint">{L("לקוח משותף", "Joint client")}</option>
            </select>
          </label>
          <div className="sm:col-span-2">
            <span className="lbl">{L("עמלת השותף", "Partner fee")}</span>
            <div className="flex gap-2">
              <div className="seg" role="group">
                <button type="button" aria-pressed={ft === "pct"} onClick={() => setFt("pct")}>%</button>
                <button type="button" aria-pressed={ft === "fixed"} onClick={() => setFt("fixed")}>₪</button>
              </div>
              <input type="hidden" name="feeType" value={ft} />
              <input name="fee" className="inp num ltr max-w-[160px]" inputMode="decimal" defaultValue={defaults?.fee ?? ""} placeholder={ft === "pct" ? "10" : "2,500"} />
            </div>
            <div className="hint">{ft === "pct" ? L("אחוז מההכנסה החודשית מהלקוח", "Percent of monthly client revenue") : L("סכום קבוע לחודש", "Fixed amount per month")} · {L("ריק = בלי ניכוי", "empty = no deduction")}</div>
            <FieldErr s={s} k="fee" />
          </div>
        </>
      )}
    </div>
  );
}

export function NewClientButton({ owners, partners, me }: { owners: Opt[]; partners: Opt[]; me: string }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("לקוח חדש", "New client")} title={L("לקוח חדש", "New client")} variant="primary" wide>
      {(close) => (
        <ActionForm action={createClient} onDone={close} className="space-y-4">
          {(s) => (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2"><span className="lbl">{L("שם הלקוח", "Client name")} *</span><input name="name" className="inp" required autoFocus /><FieldErr s={s} k="name" /></label>
                <label className="block"><span className="lbl">{L("ח.פ / עוסק", "Company ID")}</span><input name="legal" className="inp ltr" /></label>
                <label className="block"><span className="lbl">{L("מנהל לקוח", "Client owner")}</span>
                  <select name="ownerId" className="sel" defaultValue={me}>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><FieldErr s={s} k="ownerId" />
                </label>
                <label className="block"><span className="lbl">{L("איש קשר", "Contact")}</span><input name="contact" className="inp" /></label>
                <label className="block"><span className="lbl">{L("אימייל", "Email")}</span><input name="email" type="email" className="inp ltr" /></label>
                <label className="block"><span className="lbl">{L("ריטיינר חודשי", "Monthly retainer")}</span><input name="retainer" className="inp num ltr" inputMode="decimal" placeholder="0" /><FieldErr s={s} k="retainer" /></label>
                <label className="block"><span className="lbl">{L("תקציב ממומן חודשי", "Monthly media budget")}</span><input name="mediaBudget" className="inp num ltr" inputMode="decimal" placeholder="0" /><FieldErr s={s} k="mediaBudget" /></label>
                <label className="block"><span className="lbl">{L("מזהה לקוח בקארדקום", "Cardcom customer id")}</span><input name="cardcomId" className="inp ltr" placeholder="CC-88xxx" /><FieldErr s={s} k="cardcomId" /></label>
                <label className="block"><span className="lbl">{L("מטבע", "Currency")}</span><select name="currency" className="sel" defaultValue="ILS"><option>ILS</option><option>USD</option><option>EUR</option></select></label>
              </div>
              <PartnerFields partners={partners} s={s} />
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <button type="button" className="btn btn-ghost" onClick={close}>{L("ביטול", "Cancel")}</button>
                <SubmitButton>{L("יצירת לקוח", "Create client")}</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function SyncCardcomButton({ size, variant = "secondary" }: { size?: "sm"; variant?: "secondary" | "ghost" }) {
  const { L } = useI18n();
  return <ActionButton action={syncCardcomNow} size={size} variant={variant}>{L("סנכרון קארדקום", "Sync Cardcom")}</ActionButton>;
}
