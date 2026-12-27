/** Ends a support visit: closes it, removes its cookie and goes back to the admin page. A plain link, as the visit can't POST. */
import { cookies } from "next/headers";
import { appUrl } from "@/lib/app-url";
import { SUPPORT_COOKIE } from "@/lib/auth";
import { endVisit } from "@/lib/data/support";

export const dynamic = "force-dynamic";

export async function GET() {
  const jar = await cookies();
  const token = jar.get(SUPPORT_COOKIE)?.value;
  if (token) await endVisit(token);
  jar.delete(SUPPORT_COOKIE);
  return Response.redirect(`${await appUrl()}/admin`, 303);
}
