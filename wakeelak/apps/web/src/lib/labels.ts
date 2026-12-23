export const CONV_STATUS: Record<string, [string, string]> = {
  bot: ["مع الوكيل", "co"], needs_human: ["تحتاج تدخلك", "bad"], human: ["مع موظف", "ok"], closed: ["مغلقة", "warn"],
};
export const HANDOFF_REASON: Record<string, string> = {
  complaint: "شكوى", refund: "استرداد", payment_claim: "ادعاء دفع", unknown: "سؤال بلا جواب", customer_request: "طلب موظف", refusal: "رفض النموذج", plan_limit: "حد الباقة",
};
export const CHANNEL: Record<string, string> = { whatsapp: "واتساب", web_widget: "الموقع", instagram: "إنستغرام", sms: "SMS", email: "البريد" };
export const DELIVERY: Record<string, string> = { sent: "أُرسلت", delivered: "وصلت", read: "قُرئت", failed: "لم تُرسل" };
