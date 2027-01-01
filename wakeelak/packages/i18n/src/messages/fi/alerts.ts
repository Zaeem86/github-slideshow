import type { alerts as base } from "../en/alerts";

export const alerts: Record<keyof typeof base, string> = {
  "alert.title": "Hälytys, kun asiakas tarvitsee ihmistä",
  "alert.body": "Saat sähköpostin heti, kun keskustelu siirretään tiimillesi, enintään kerran viidessä minuutissa. Viestissä ei ole asiakkaan tietoja.",
  "alert.who": "Kenelle hälytys lähetetään",
  "alert.off": "Ei kenellekään",
  "alert.managers": "Omistajalle ja ylläpitäjille",
  "alert.team": "Koko tiimille",
  "alert.noMail": "Sähköpostia ei ole määritetty tälle palvelimelle (SMTP_URL), joten hälytyksiä ei voi lähettää.",
  "alert.mailSubject": "{business}: asiakas tarvitsee ihmistä",
  "alert.mailBody": "one:{count} keskustelu odottaa tiimiäsi.|other:{count} keskustelua odottaa tiimiäsi.",
  "alert.mailButton": "Avaa keskustelut",
};
