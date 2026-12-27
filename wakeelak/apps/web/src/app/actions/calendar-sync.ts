"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { calendarSignInUrl, disconnectCalendar, PROVIDERS, providerConfigured, syncConnection, type Provider } from "@wakeelak/channels";
import { appUrl } from "@/lib/app-url";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { calendarConnection } from "@/lib/data/calendar";

const PAGE = "/dashboard/calendar/sync";

export async function connectCalendarAction(form: FormData) {
  const user = await userWith("calendar:manage");
  if (!user) return;
  const provider = String(form.get("provider")) as Provider;
  if (!PROVIDERS.includes(provider) || !providerConfigured(provider) || (await planBlocks(user.business.id, "booking"))) return;
  redirect(calendarSignInUrl(provider, user.id, `${await appUrl()}/api/oauth/${provider}/callback`));
}

export async function syncNowAction() {
  const user = await userWith("calendar:manage");
  if (!user) return;
  const c = await calendarConnection(user.business.id, { userId: user.id });
  if (c) await syncConnection(c.id);
  revalidatePath(PAGE);
}

/** Anyone may disconnect their own calendar; the owner and managers may disconnect a team member's. */
export async function disconnectCalendarAction(form: FormData) {
  const user = await userWith("calendar:manage");
  if (!user) return;
  const c = await calendarConnection(user.business.id, { id: String(form.get("id") ?? "") });
  if (!c || (c.userId !== user.id && !(await userWith("team:manage")))) return;
  await disconnectCalendar(user.business.id, c.id);
  revalidatePath(PAGE);
}
