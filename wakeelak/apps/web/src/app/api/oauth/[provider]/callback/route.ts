/** Where Google or Microsoft send the member back after they allow (or refuse) calendar access. */
import { connectCalendar, PROVIDERS, syncConnection, type Provider } from "@wakeelak/channels";
import { appUrl } from "@/lib/app-url";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const provider = (await params).provider as Provider;
  if (!PROVIDERS.includes(provider)) return new Response("not found", { status: 404 });
  const base = await appUrl();
  const back = (result: string) => Response.redirect(`${base}/dashboard/calendar/sync?result=${result}`, 303);

  const user = await getCurrentUser();
  if (!user || user.support || !can(user.role, "calendar:manage")) return Response.redirect(`${base}/login`, 303);
  const q = new URL(req.url).searchParams;
  const code = q.get("code"), state = q.get("state");
  if (!code || !state) return back("refused");

  const r = await connectCalendar({ provider, code, state, userId: user.id, redirectUri: `${base}/api/oauth/${provider}/callback` });
  if (!r.ok) return back(r.why);
  // show busy times and bookings at once; the worker carries on from here
  await syncConnection(r.connectionId).catch((e) => console.error("[calendar] first sync:", (e as Error).message));
  return back("connected");
}
