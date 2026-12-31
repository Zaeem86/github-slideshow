import type { assistant as base } from "../en/assistant";

export const assistant: Record<keyof typeof base, string> = {
  "asst.title": "اسم المساعد ومظهره",
  "asst.body": "سمِّ المساعد الذكي كما تحب. يعرّف نفسه لعملائك بهذا الاسم، ويظهر الاسم متوهجاً داخل المجسّم في لوحة التحكم.",
  "asst.name": "اسم المساعد",
  "asst.nameHint": "حتى 20 حرفاً. اتركه فارغاً إن لم ترد اسماً.",
  "asst.invalidName": "استخدم الحروف والأرقام والمسافات فقط، حتى 20 حرفاً.",
  "asst.look": "خلفية لوحة التحكم",
  "asst.lookHint": "المجسّم المتحرك يجعل لوحة التحكم داكنة. أوقفه للعودة إلى المظهر العادي.",
  "asst.cyan": "مجسّم بلون المنصة",
  "asst.violet": "مجسّم بنفسجي",
  "asst.emerald": "مجسّم أخضر",
  "asst.gold": "مجسّم ذهبي",
  "asst.off": "بدون مجسّم",
  "asst.greeting": "مرحباً! أنا {name}. كيف أقدر أساعدك؟",
};
