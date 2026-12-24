/**
 * Normalises text for search, in any language: Arabic diacritics and tatweel are removed and alef/yeh/teh marbuta
 * forms unified; Arabic and Persian digits become Latin; Latin accents are folded (ä→a, ö→o, å→a, é→e) so a
 * customer typing without them still matches; everything is lowercased.
 */
export function normalizeArabic(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "") // التشكيل
    .replace(/\u0640/g, "") // التطويل
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Latin accents
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
