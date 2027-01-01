import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { enqueueInbound } from "@wakeelak/queue";
import { addVisitorMessage, hasConversation, visitorMessages, widgetBusiness } from "@/lib/data/widget";
import { admitWidgetMessage, clientAddress } from "@/lib/widget-limits";

const uuid = z.string().uuid();
const visitor = z.string().regex(/^[A-Za-z0-9-]{16,64}$/);
const postBody = z.object({ visitorId: visitor, text: z.string().trim().min(1).max(1000) });

type Ctx = { params: Promise<{ businessId: string }> };

async function business(ctx: Ctx) {
  const id = (await ctx.params).businessId;
  return uuid.safeParse(id).success ? widgetBusiness(id) : null;
}

/** يستقبل رسالة من زائر الموقع ويضعها في طابور الوكيل. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const b = await business(ctx);
  if (!b) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = postBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const from = { address: clientAddress(req.headers.get("x-forwarded-for")), businessId: b.id, visitorId: parsed.data.visitorId };
  if (!(await admitWidgetMessage(from, async () => !(await hasConversation(b.id, parsed.data.visitorId))))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const saved = await addVisitorMessage(b.id, parsed.data.visitorId, parsed.data.text);
  if (saved.status === "bot") await enqueueInbound(saved.conversationId);
  return NextResponse.json({ id: saved.message.id, createdAt: saved.message.createdAt });
}

/** يعيد رسائل محادثة الزائر (الودجت يسأل كل ثانيتين تقريباً). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const b = await business(ctx);
  if (!b) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const v = visitor.safeParse(req.nextUrl.searchParams.get("visitorId"));
  if (!v.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const afterRaw = req.nextUrl.searchParams.get("after");
  const after = afterRaw && !Number.isNaN(Date.parse(afterRaw)) ? new Date(afterRaw) : undefined;
  return NextResponse.json(await visitorMessages(b.id, v.data, after), { headers: { "Cache-Control": "no-store" } });
}
