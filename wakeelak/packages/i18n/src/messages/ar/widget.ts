import type { widget as en } from "../en/widget";

export const widget: Record<keyof typeof en, string> = {
  "widget.title": "محادثة",
  "widget.tooFast": "رسائل كثيرة خلال وقت قصير، انتظر قليلاً.",
  "widget.failed": "تعذّر الإرسال، حاول مرة أخرى.",
  "widget.human": "سيرد عليك أحد الموظفين",
  "widget.fast": "يرد عادةً خلال ثوانٍ",
  "widget.greeting": "مرحباً! كيف أقدر أساعدك؟",
  "widget.staff": "موظف المحل",
  "widget.typing": "يكتب",
  "widget.label": "رسالتك",
  "widget.placeholder": "اكتب رسالتك…",
  "widget.send": "إرسال",
  "ics.name": "مواعيد {name}",
  "ics.appointment": "موعد",
  "ics.with": "مع: {name}",
  "ics.phone": "جوال: {phone}",
};
