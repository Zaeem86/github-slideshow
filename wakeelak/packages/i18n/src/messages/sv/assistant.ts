import type { assistant as base } from "../en/assistant";

export const assistant: Record<keyof typeof base, string> = {
  "asst.title": "Assistentens namn och utseende",
  "asst.body": "Ge AI-assistenten det namn du vill. Den presenterar sig för dina kunder med namnet, och namnet lyser i hologrammet på kontrollpanelen.",
  "asst.name": "Assistentens namn",
  "asst.nameHint": "Högst 20 tecken. Lämna tomt om du inte vill ha något namn.",
  "asst.invalidName": "Använd bara bokstäver, siffror och mellanslag, högst 20 tecken.",
  "asst.look": "Kontrollpanelens bakgrund",
  "asst.lookHint": "Det rörliga hologrammet gör kontrollpanelen mörk. Stäng av det för det vanliga utseendet.",
  "asst.cyan": "Hologram i plattformens färg",
  "asst.violet": "Violett hologram",
  "asst.emerald": "Grönt hologram",
  "asst.gold": "Guldfärgat hologram",
  "asst.off": "Inget hologram",
  "asst.greeting": "Hej! Jag heter {name}. Hur kan jag hjälpa dig?",
};
