/** هل الخطأ تعارض مع قيد فريد في PostgreSQL (مثل بريد مكرر)؟ يتعامل مع تغليف Drizzle للخطأ. */
export function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && i < 5; i++) {
    if ((cur as { code?: string }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}
