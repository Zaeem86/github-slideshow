import type { alerts as base } from "../en/alerts";

export const alerts: Record<keyof typeof base, string> = {
  "alert.title": "تنبيه عندما يحتاج عميل إلى موظف",
  "alert.body": "نرسل لك بريداً فور تحويل محادثة إلى فريقك، بحد أقصى مرة كل خمس دقائق. لا يحتوي البريد على أي بيانات عن العميل.",
  "alert.who": "من يصله التنبيه",
  "alert.off": "لا أحد",
  "alert.managers": "المالك والمديرون",
  "alert.team": "كل الفريق",
  "alert.noMail": "البريد غير مُعدّ على هذا الخادم (SMTP_URL)، لذلك لا يمكن إرسال التنبيهات.",
  "alert.mailSubject": "{business}: عميل يحتاج إلى موظف",
  "alert.mailBody": "zero:لا محادثات بانتظار فريقك.|one:محادثة واحدة بانتظار فريقك.|two:محادثتان بانتظار فريقك.|few:{count} محادثات بانتظار فريقك.|many:{count} محادثة بانتظار فريقك.|other:{count} محادثة بانتظار فريقك.",
  "alert.mailButton": "افتح المحادثات",
};
