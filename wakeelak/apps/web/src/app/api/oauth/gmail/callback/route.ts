/** Where Google sends the owner back after they allow (or refuse) access to the mailbox. */
import { connectGmail } from "@wakeelak/channels";
import { appUrl } from "@/lib/app-url";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

export async function GET(req: Request) {
  const base = await appUrl();
  const back = (result: string) => Response.redirect(`${base}/dashboard/email?result=${result}`, 303);
  const user = await getCurrentUser();
  if (!user || user.support || !can(user.role, "email:manage")) return Response.redirect(`${base}/login`, 303);
  const q = new URL(req.url).searchParams;
  const code = q.get("code"), state = q.get("state");
  if (!code || !state) return back("refused");
  const r = await connectGmail({ code, state, userId: user.id, redirectUri: `${base}/api/oauth/gmail/callback` });
  return back(r.ok ? "connected" : r.why);
}
