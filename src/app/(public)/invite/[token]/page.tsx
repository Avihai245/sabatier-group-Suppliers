import Link from "next/link";
import { db } from "@/lib/db";
import { getI18n } from "@/i18n";
import { ROLE_LABELS, type Role } from "@/lib/perms";
import { logoUrl } from "@/lib/branding";
import { AcceptForm } from "./AcceptForm";

export default async function AcceptInvite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { L, locale } = await getI18n();
  const u = await db.user.findUnique({ where: { inviteToken: token }, include: { organization: true } });
  const INVITE_DAYS = 14; // must match the accept action
  const expired = !!u && u.status === "invited" && Date.now() - (u.inviteSentAt ?? u.createdAt).getTime() > INVITE_DAYS * 86400000;
  const valid = !!u && u.status === "invited" && !expired;
  const org = u?.organization;
  const rc = u ? await db.roleConfig.findUnique({ where: { organizationId_role: { organizationId: u.organizationId, role: u.role } } }) : null;
  const role = u ? (locale === "en" ? rc?.labelEn ?? ROLE_LABELS[u.role as Role]?.[1] : rc?.labelHe ?? ROLE_LABELS[u.role as Role]?.[0]) ?? u.role : "";
  const logo = org ? logoUrl(org) : null;
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-5 flex items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-9 max-w-[140px] object-contain" />
          ) : <span className="kicker">PAYRAIL</span>}
          {org && <span className="text-[13px] text-ink-3">{locale === "en" ? org.nameEn || org.name : org.name}</span>}
        </div>
        <div className="card card-pad">
          {valid ? (
            <>
              <div className="kicker mb-1.5">{L("הזמנה למערכת", "Invitation")}</div>
              <h1 className="text-[22px]">{L(`שלום ${u!.name}`, `Hello ${u!.name}`)}</h1>
              <p className="mt-1.5 text-[13.5px] text-ink-2">{L(`הוזמנת להצטרף ל־Payrail בתפקיד ${role}. הגדירו סיסמה כדי להיכנס.`, `You've been invited to join Payrail as ${role}. Set a password to sign in.`)}</p>
              <div className="mt-5"><AcceptForm token={token} email={u!.email} /></div>
            </>
          ) : (
            <>
              <h1 className="text-[20px]" data-testid={expired ? "invite-expired" : "invite-invalid"}>{expired ? L("פג תוקף ההזמנה", "This invitation has expired") : L("ההזמנה אינה תקפה", "This invitation is not valid")}</h1>
              {expired && <p className="mt-2 text-[13.5px] text-ink-2">{L(`הזמנות תקפות ${INVITE_DAYS} ימים. בקשו ממנהל המערכת לשלוח הזמנה מחדש.`, `Invitations are valid for ${INVITE_DAYS} days. Ask your administrator to resend it.`)}</p>}
              {!expired && <p className="mt-2 text-[13.5px] text-ink-2">{L("ייתכן שכבר נעשה בה שימוש, שנשלחה הזמנה חדשה או שהמשתמש הושבת. בקשו ממנהל המערכת לשלוח הזמנה מחדש.", "It may have been used already, replaced by a newer invitation, or the user was disabled. Ask your administrator to resend it.")}</p>}
              <Link href="/login" className="btn mt-4">{L("למסך הכניסה", "Go to sign in")}</Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
