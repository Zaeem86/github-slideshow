import { getEmailAccount, speechConfigured } from "@wakeelak/channels";
import { isLocale } from "@wakeelak/i18n";
import { Composer } from "@/components/Composer";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { customersWithEmail } from "@/lib/data/voice";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("vo.title");

export default async function VoicePage() {
  const user = await requireUser();
  if (!can(user.role, "inbox:reply") || user.support) return <Denied />;
  const { t } = await getT();
  const account = can(user.role, "email:manage") && !(await planBlocks(user.business.id, "email")) ? await getEmailAccount(user.business.id) : null;
  const mailbox = account && account.status !== "reconnect" ? account.address : null;
  return (
    <>
      <h1>{t("vo.title")}</h1>
      <p className="mute" style={{ margin: 0, maxWidth: 720 }}>{t("vo.intro")}</p>
      <Composer
        language={isLocale(user.business.locale) ? user.business.locale : "fi"}
        server={speechConfigured()}
        mailbox={mailbox}
        contacts={mailbox ? await customersWithEmail(user.business.id) : []}
      />
    </>
  );
}
