/**
 * محدِّد محاولات بسيط في الذاكرة لمحاولات الدخول.
 * يكفي لخادم واحد؛ عند التوسع لعدة خوادم يُنقل إلى Redis (المرحلة الثانية).
 */
const hits = new Map<string, number[]>();

export function tooManyAttempts(key: string, limit = 10, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > limit;
}

export function clearAttempts(key: string) {
  hits.delete(key);
}
