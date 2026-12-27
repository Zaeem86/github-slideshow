"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, users } from "@wakeelak/db";
import { isLocale } from "@wakeelak/i18n";
import { getCurrentUser } from "@/lib/auth";
import { LOCALE_COOKIE } from "@/lib/i18n";

/** Language switcher: remembered in a cookie, and on the user's account when signed in. */
export async function setLocaleAction(locale: string) {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  const user = await getCurrentUser();
  if (user && !user.support) await db.update(users).set({ locale }).where(eq(users.id, user.id));
  revalidatePath("/", "layout");
}
