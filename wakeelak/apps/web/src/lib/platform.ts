/** مشرفو المنصة (فريق وكيلك) من PLATFORM_ADMIN_EMAILS، مفصولة بفواصل. */
export function isPlatformAdmin(email: string | null | undefined) {
  if (!email) return false;
  const list = (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(email.toLowerCase());
}
