/** أقسام اللوحة التي تُبنى في المراحل القادمة. */
export const UPCOMING: Record<string, { label: string; phase: string; text: string }> = {
  calendar: { label: "المواعيد", phase: "المرحلة 3", text: "تقويم يومي وأسبوعي لكل موظف، حجز يدوي، قائمة انتظار، ومزامنة مع Google وOutlook." },
  invoices: { label: "الفواتير", phase: "المرحلة 4", text: "إنشاء الفواتير أو استيرادها، روابط دفع، وجدول تذكيرات متدرج قبل وبعد تاريخ الاستحقاق." },
};
