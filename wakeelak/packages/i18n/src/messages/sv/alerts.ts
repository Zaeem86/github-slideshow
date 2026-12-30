import type { alerts as base } from "../en/alerts";

export const alerts: Record<keyof typeof base, string> = {
  "alert.title": "Avisering när en kund behöver en människa",
  "alert.body": "Vi skickar e-post så snart en konversation lämnas över till ditt team, högst en gång var femte minut. Meddelandet innehåller inga kunduppgifter.",
  "alert.who": "Vem får aviseringen",
  "alert.off": "Ingen",
  "alert.managers": "Ägaren och administratörer",
  "alert.team": "Hela teamet",
  "alert.noMail": "E-post är inte inställd på den här servern (SMTP_URL), så inga aviseringar kan skickas.",
  "alert.mailSubject": "{business}: en kund behöver en människa",
  "alert.mailBody": "one:{count} konversation väntar på ditt team.|other:{count} konversationer väntar på ditt team.",
  "alert.mailButton": "Öppna konversationer",
};
