"use client";
import { useRef } from "react";
import { ActionForm, ModalButton, SubmitButton, ActionButton, FileDrop } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import { FieldErr } from "../clients/ui";
import { connectPlatform, disconnectPlatform, syncNow, importCsv, assignCampaign, addRule, deleteRule, applyRulesNow } from "./actions";

type Opt = { id: string; name: string };

export function ConnectButton({ platform, label, cur, reconnect }: { platform: "meta" | "google"; label: string; cur: Record<string, string>; reconnect?: boolean }) {
  const { L } = useI18n();
  const secret = (k: string) => (cur[k] ? L(`שמור (${cur[k]}) · השאירו ריק כדי לא לשנות`, `Stored (${cur[k]}) · leave blank to keep`) : undefined);
  return (
    <ModalButton label={reconnect ? L("עריכת חיבור", "Edit connection") : `${L("התחברות עם", "Connect")} ${label}`} title={`${L("חיבור", "Connect")} ${label}`} variant={reconnect ? "ghost" : "primary"} size="sm" wide>
      {(close) => (
        <ActionForm action={connectPlatform} onDone={close} className="space-y-3">
          {(s) => (<>
            <input type="hidden" name="platform" value={platform} />
            <label className="block"><span className="lbl">{L("שם החיבור", "Connection name")}</span><input name="name" className="inp" defaultValue={cur.name} placeholder={platform === "meta" ? "Business Manager" : "MCC"} /></label>
            {platform === "meta" ? (
              <>
                <label className="block"><span className="lbl">Access token *</span><input name="accessToken" className="inp ltr" type="password" autoComplete="off" placeholder={cur.accessToken ? "••••••••" : "EAAB…"} /><div className="hint">{secret("accessToken") ?? L("System user token עם הרשאת ads_read", "System-user token with ads_read")}</div><FieldErr s={s} k="accessToken" /></label>
                <label className="block"><span className="lbl">{L("מזהי חשבונות מודעות", "Ad account ids")} *</span><input name="adAccountIds" className="inp ltr" defaultValue={cur.adAccountIds} placeholder="act_331200917, act_448812233" /><FieldErr s={s} k="adAccountIds" /></label>
              </>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="lbl">Developer token *</span><input name="developerToken" type="password" autoComplete="off" className="inp ltr" /><div className="hint">{secret("developerToken")}</div><FieldErr s={s} k="developerToken" /></label>
                <label className="block"><span className="lbl">Customer ID *</span><input name="customerId" className="inp ltr" defaultValue={cur.customerId} placeholder="412-883-1020" /><FieldErr s={s} k="customerId" /></label>
                <label className="block"><span className="lbl">Login customer ID (MCC)</span><input name="loginCustomerId" className="inp ltr" defaultValue={cur.loginCustomerId} /></label>
                <label className="block"><span className="lbl">OAuth client id *</span><input name="clientId" className="inp ltr" defaultValue={cur.clientId} /><FieldErr s={s} k="clientId" /></label>
                <label className="block"><span className="lbl">OAuth client secret *</span><input name="clientSecret" type="password" autoComplete="off" className="inp ltr" /><div className="hint">{secret("clientSecret")}</div><FieldErr s={s} k="clientSecret" /></label>
                <label className="block"><span className="lbl">OAuth refresh token *</span><input name="refreshToken" type="password" autoComplete="off" className="inp ltr" /><div className="hint">{secret("refreshToken")}</div><FieldErr s={s} k="refreshToken" /></label>
              </div>
            )}
            <label className="block"><span className="lbl">{L("גרסת API", "API version")}</span><input name="apiVersion" className="inp ltr max-w-[140px]" defaultValue={cur.apiVersion || (platform === "meta" ? "v19.0" : "v21")} /></label>
            <p className="hint">{L("פרטי הגישה נשמרים בחיבור של הארגון ומשמשים רק לקריאת הוצאה לפי קמפיין לחודש הנוכחי.", "Credentials are stored on the organization's connection and used only to read spend per campaign for the current month.")}</p>
            <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton>{L("שמירת חיבור", "Save connection")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function SyncButton({ platform }: { platform: string }) {
  const { L } = useI18n();
  return <ActionButton action={syncNow} fields={{ platform }} size="sm">{L("סנכרון עכשיו", "Sync now")}</ActionButton>;
}
export function DisconnectButton({ platform }: { platform: string }) {
  const { L } = useI18n();
  return <ActionButton action={disconnectPlatform} fields={{ platform }} size="sm" variant="ghost" confirm={L("לנתק? פרטי הגישה יימחקו. הקמפיינים יישמרו.", "Disconnect? Credentials will be deleted. Campaigns are kept.")}>{L("ניתוק", "Disconnect")}</ActionButton>;
}

export function CsvImportButton({ month, variant = "secondary" }: { month: string; variant?: "secondary" | "primary" }) {
  const { L } = useI18n();
  return (
    <ModalButton label={L("קליטת קובץ פלטפורמות", "Import platform file")} title={L("קליטת קובץ פלטפורמות (CSV)", "Import platform file (CSV)")} variant={variant}>
      {(close) => (
        <ActionForm action={importCsv} onDone={close} className="space-y-3">
          {(s) => (<>
            <FileDrop name="file" accept=".csv,text/csv" label={L("גררו קובץ CSV או לחצו לבחירה", "Drop a CSV file or click to choose")} hint="platform, account, campaign, spend[, month]" />
            <FieldErr s={s} k="file" />
            <label className="block"><span className="lbl">{L("חודש ברירת מחדל (לשורות בלי month)", "Default month (rows without month)")}</span><input type="month" name="month" className="inp ltr max-w-[200px]" defaultValue={month} /></label>
            <pre className="ltr overflow-x-auto rounded-lg bg-fill p-3 text-[12px]">{`platform,account,campaign,spend,month\nmeta,Oren Industries · Performance,OREN_Leads_Q4,58200,${month}\ngoogle,Clients · Search,PHARMA_Search_Generic,9800,${month}`}</pre>
            <p className="hint">{L("קמפיין קיים (אותה פלטפורמה, חשבון, שם וחודש) מתעדכן; חדש נוצר ומשויך לפי כללי התחילית.", "An existing campaign (same platform, account, name, month) is updated; new ones are created and assigned by prefix rules.")}</p>
            <div className="flex justify-end gap-2 border-t border-line pt-3"><SubmitButton>{L("קליטה", "Import")}</SubmitButton></div>
          </>)}
        </ActionForm>
      )}
    </ModalButton>
  );
}

export function AssignSelect({ campaignId, clientId, clients, disabled }: { campaignId: string; clientId: string | null; clients: Opt[]; disabled?: boolean }) {
  const { L } = useI18n();
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <ActionForm action={assignCampaign} className="inline">
      <input type="hidden" name="campaignId" value={campaignId} />
      <select name="clientId" className="sel inp-sm" style={{ minWidth: 170 }} defaultValue={clientId ?? ""} disabled={disabled} onChange={() => ref.current?.click()} aria-label={L("שיוך ללקוח", "Assign to client")}>
        <option value="">{L("— לא משויך —", "— Unassigned —")}</option>
        {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <button ref={ref} type="submit" className="hidden" />
    </ActionForm>
  );
}

export function RuleForm({ clients }: { clients: Opt[] }) {
  const { L } = useI18n();
  return (
    <ActionForm action={addRule} reset className="flex flex-wrap items-start gap-2">
      {(s) => (<>
        <div><input name="prefix" className="inp ltr" style={{ width: 150 }} placeholder="OREN_" /><FieldErr s={s} k="prefix" /></div>
        <div><select name="clientId" className="sel" style={{ width: 190 }} defaultValue=""><option value="" disabled>{L("לקוח…", "Client…")}</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><FieldErr s={s} k="clientId" /></div>
        <SubmitButton variant="secondary">{L("הוספת כלל", "Add rule")}</SubmitButton>
      </>)}
    </ActionForm>
  );
}

export function DeleteRule({ id }: { id: string }) {
  const { L } = useI18n();
  return <ActionButton action={deleteRule} fields={{ ruleId: id }} size="sm" variant="ghost" confirm={L("למחוק את הכלל?", "Delete this rule?")}>✕</ActionButton>;
}
export function ApplyRules() {
  const { L } = useI18n();
  return <ActionButton action={applyRulesNow} size="sm">{L("החלת כללים", "Apply rules")}</ActionButton>;
}
