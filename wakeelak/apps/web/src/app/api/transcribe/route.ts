/** A recording from the microphone button, turned into text. Nothing is stored. */
import { speechConfigured, transcribe } from "@wakeelak/channels";
import { entitlements } from "@wakeelak/agent";
import { LOCALES } from "@wakeelak/i18n";
import { appUrl } from "@/lib/app-url";
import { userWith } from "@/lib/auth";
import { billingRow } from "@/lib/data/billing";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";

/** Two minutes of speech, in any browser's format */
const MAX_BYTES = 5_000_000;

export async function POST(req: Request) {
  const { t } = await getT();
  const fail = (status: number, key: "common.denied" | "vo.tooMany" | "vo.tooLong" | "vo.failed" | "plan.inactive") => Response.json({ error: t(key) }, { status });
  // only our own pages may send recordings on a member's behalf
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(await appUrl()).host && new URL(origin).host !== req.headers.get("host")) return fail(403, "common.denied");
  const user = await userWith("inbox:reply");
  if (!user || !speechConfigured()) return fail(403, "common.denied");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return fail(413, "vo.tooLong");
  if (!entitlements(await billingRow(user.business.id)).active) return fail(403, "plan.inactive");
  if (tooManyAttempts(`voice:${user.id}`, 30, 10 * 60_000)) return fail(429, "vo.tooMany");

  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || !audio.size) return fail(400, "vo.failed");
  if (audio.size > MAX_BYTES) return fail(413, "vo.tooLong");
  const language = LOCALES.find((l) => l === form!.get("language"));
  try {
    return Response.json({ text: await transcribe(audio, language) });
  } catch (e) {
    console.error("[voice]", (e as Error).message);
    return fail(502, "vo.failed");
  }
}
