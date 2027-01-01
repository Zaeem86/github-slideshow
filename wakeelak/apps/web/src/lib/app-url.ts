import { headers } from "next/headers";

/** عنوان التطبيق العام: APP_URL إن وُجد، وإلا من الطلب الحالي. */
export async function appUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}
