/** Webhook اشتراكات Stripe: يحدّث باقة المحل وحالة اشتراكه. */
import { applyStripeEvent, verifyStripeSignature, type StripeEvent } from "@wakeelak/channels";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("stripe not configured", { status: 503 });
  const raw = await req.text();
  if (!verifyStripeSignature(raw, req.headers.get("stripe-signature"), secret)) return new Response("bad signature", { status: 400 });
  let ev: StripeEvent;
  try { ev = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const result = await applyStripeEvent(ev);
  console.log(`[stripe] ${ev.type} ${ev.id} → ${result}`);
  return Response.json({ received: true, result });
}
