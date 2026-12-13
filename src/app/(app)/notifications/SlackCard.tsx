// Organization Slack channel (incoming webhook). Admin configuration lives under Settings → Integrations:
// render <SlackSettingsCard /> there. The personal notifications page only links to it.
import { requireUser, canEdit } from "@/lib/auth";
import { getI18n } from "@/i18n";
import { Card, Pill } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { getSlackWebhook } from "@/lib/slack";
import { SlackForm } from "./NotifClient";
import { testSlack } from "./actions";

export async function SlackSettingsCard() {
  const ctx = await requireUser();
  if (!canEdit(ctx, "settings")) return null;
  const { L } = await getI18n();
  const slack = await getSlackWebhook(ctx.org.id);
  return (
    <Card title="Slack" subtitle={L("ערוץ ארגוני אחד לכל ההתראות שסומנו ל־Slack", "One organization channel for notifications set to Slack")}
      actions={slack ? <Pill tone="ok" shape="solid">{L("מחובר", "Connected")}</Pill> : <Pill tone="neutral" shape="hollow">{L("לא מוגדר", "Not configured")}</Pill>}>
      <div className="space-y-3">
        <SlackForm current={slack ?? ""} />
        {slack && <ActionButton action={testSlack} size="sm">{L("שליחת הודעת בדיקה", "Send test message")}</ActionButton>}
      </div>
    </Card>
  );
}
