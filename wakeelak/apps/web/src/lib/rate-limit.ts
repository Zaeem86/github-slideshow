/**
 * محدِّد محاولات بسيط في الذاكرة (الدخول، نافذة المحادثة، ...).
 * يكفي لخادم واحد؛ عند التوسع لعدة خوادم يُنقل إلى Redis (المرحلة الثانية).
 */
const hits = new Map<string, { times: number[]; until: number }>();
let swept = 0;

export function tooManyAttempts(key: string, limit = 10, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  // forget who has been quiet for a whole window, or a flood of new keys would fill the memory
  if (hits.size > 10_000 && now - swept > 60_000) {
    swept = now;
    for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
  }
  const recent = (hits.get(key)?.times ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, { times: recent.slice(-(limit + 1)), until: now + windowMs });
  return recent.length > limit;
}

export function clearAttempts(key: string) {
  hits.delete(key);
}
