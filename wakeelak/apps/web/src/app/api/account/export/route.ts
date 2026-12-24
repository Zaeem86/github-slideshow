import { getCurrentUser } from "@/lib/auth";
import { exportBusiness } from "@/lib/data/account";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "account:delete")) return new Response("forbidden", { status: 403 });
  const data = await exportBusiness(user.business.id);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="wakeelak-export-${day}.json"`,
      "cache-control": "no-store",
    },
  });
}
