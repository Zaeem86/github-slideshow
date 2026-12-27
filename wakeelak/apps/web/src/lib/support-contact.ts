/** How business owners reach the platform team outside the app, from SUPPORT_EMAIL and SUPPORT_WHATSAPP. */
export function supportContact(env: Record<string, string | undefined> = process.env) {
  const email = env.SUPPORT_EMAIL?.trim() ?? "";
  const phone = env.SUPPORT_WHATSAPP?.trim() ?? "";
  const digits = phone.replace(/\D/g, "");
  return {
    email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : null,
    whatsapp: digits.length >= 8 ? { label: phone, url: `https://wa.me/${digits}` } : null,
  };
}
