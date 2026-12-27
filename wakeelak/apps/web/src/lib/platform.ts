/** مشرفو المنصة (فريق وكيلك) من PLATFORM_ADMIN_EMAILS، مفصولة بفواصل. */
export function platformAdminEmails() {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function isPlatformAdmin(email: string | null | undefined) {
  return !!email && platformAdminEmails().includes(email.toLowerCase());
}
