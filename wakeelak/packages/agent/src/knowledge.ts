import { and, desc, eq, sql } from "drizzle-orm";
import { db, knowledgeChunks } from "@wakeelak/db";
import { normalizeArabic } from "@wakeelak/db/arabic";

// Common words that don't help search (Arabic, Finnish, Swedish, English)
const STOP = new Set([
  "كم", "هل", "ما", "ماذا", "متي", "اين", "في", "من", "عن", "علي", "الي", "او", "و", "يا", "انتم", "عندكم", "لديكم", "ابي", "ابغي", "اريد", "ممكن", "لو", "سمحت", "مرحبا", "السلام", "عليكم", "شو", "ايش", "وش", "هو", "هي",
  "the", "a", "an", "is", "are", "do", "does", "you", "your", "i", "we", "can", "what", "where", "when", "how", "which", "to", "of", "in", "on", "for", "and", "or", "it", "have", "hi", "hello", "please",
  "mita", "missa", "milloin", "miten", "kuinka", "onko", "ja", "tai", "on", "te", "teilla", "teidan", "mina", "voinko", "voiko", "hei", "moi", "kiitos", "se", "ne", "etta",
  "vad", "var", "nar", "hur", "vilken", "ar", "och", "eller", "ni", "er", "jag", "kan", "har", "hej", "tack", "det", "den", "en", "ett", "att", "pa", "i", "for",
]);

/**
 * Splits a question into useful words after normalising. Strips the Arabic article and attached prepositions;
 * long Latin-script words are cut to a stem so Finnish/Swedish inflections still match ("sijaitsette" ~ "sijaitsemme").
 */
export function searchTokens(query: string): string[] {
  const out = new Set<string>();
  for (let w of normalizeArabic(query).split(" ")) {
    if (STOP.has(w)) continue;
    if (w.length > 4) w = w.replace(/^(وال|بال|كال|فال|لل|ال)/, "");
    if (/^[a-z]+$/.test(w) && w.length >= 7) w = w.slice(0, Math.max(4, w.length - 4)); // kortilla→kort (kortti, kort)
    if (w.length >= 2 && !STOP.has(w)) out.add(w);
  }
  return [...out].slice(0, 12);
}

export type KnowledgeHit = { id: string; title: string | null; text: string; score: number };

/**
 * Searches the business's knowledge: a point for every word found in the text + character similarity to tolerate typos.
 */
export async function searchKnowledge(businessId: string, query: string, limit = 4): Promise<KnowledgeHit[]> {
  const q = normalizeArabic(query);
  const tokens = searchTokens(query);
  if (!q) return [];
  const tokenArray = sql`${`{${tokens.map((t) => `"${t}"`).join(",")}}`}::text[]`;
  const score = sql<number>`(
    (select count(*) from unnest(${tokenArray}) t where ${knowledgeChunks.searchText} like '%' || t || '%')
    + word_similarity(${q}, ${knowledgeChunks.searchText})
  )::float`;
  const rows = await db
    .select({ id: knowledgeChunks.id, title: knowledgeChunks.title, text: knowledgeChunks.text, score })
    .from(knowledgeChunks)
    .where(and(eq(knowledgeChunks.businessId, businessId), sql`${score} >= 0.5`))
    .orderBy(desc(score))
    .limit(limit);
  return rows;
}

export function listKnowledge(businessId: string) {
  return db.select().from(knowledgeChunks).where(eq(knowledgeChunks.businessId, businessId)).orderBy(desc(knowledgeChunks.createdAt));
}

export async function addKnowledge(businessId: string, entries: { title?: string | null; text: string; source?: string }[]) {
  if (!entries.length) return;
  await db.insert(knowledgeChunks).values(entries.map((e) => ({
    businessId,
    title: e.title || null,
    text: e.text,
    source: e.source ?? "manual",
    searchText: normalizeArabic(`${e.title ?? ""} ${e.text}`),
  })));
}

export async function deleteKnowledge(businessId: string, id: string) {
  await db.delete(knowledgeChunks).where(and(eq(knowledgeChunks.businessId, businessId), eq(knowledgeChunks.id, id)));
}

/** يقسم نصاً طويلاً ملصوقاً إلى فقرات (سطر فارغ بين كل فقرة)، بحد أقصى 1500 حرف لكل فقرة. */
export function splitPasted(text: string): string[] {
  const parts: string[] = [];
  for (const para of text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    for (let i = 0; i < para.length; i += 1500) parts.push(para.slice(i, i + 1500));
  }
  return parts;
}
