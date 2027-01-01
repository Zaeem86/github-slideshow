import type { T } from "@wakeelak/i18n";
import { supportContact } from "@/lib/support-contact";

/** The support email and WhatsApp number, or nothing when neither is set. */
export function SupportContact({ t, className }: { t: T; className?: string }) {
  const { email, whatsapp } = supportContact();
  if (!email && !whatsapp) return null;
  return (
    <p className={className}>
      {t("sup.help")}{" "}
      {email && <a href={`mailto:${email}`} dir="ltr">{email}</a>}
      {email && whatsapp && " · "}
      {whatsapp && <a href={whatsapp.url} target="_blank" rel="noreferrer" style={{ whiteSpace: "nowrap" }}>{t("sup.contact.whatsapp")} <bdi dir="ltr">{whatsapp.label}</bdi></a>}
    </p>
  );
}
