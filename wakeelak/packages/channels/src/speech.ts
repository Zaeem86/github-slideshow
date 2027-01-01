/**
 * Speech to text with any service that offers the common `/audio/transcriptions` request (a hosted Whisper,
 * or one you run yourself). Without STT_URL the browser's own speech recognition is used instead.
 */
export const speechConfigured = () => !!process.env.STT_URL;

export async function transcribe(audio: Blob, language?: string): Promise<string> {
  const form = new FormData();
  // the service tells the format from the file name
  const ext = /mp4|m4a|aac/.test(audio.type) ? "m4a" : /ogg/.test(audio.type) ? "ogg" : /wav/.test(audio.type) ? "wav" : "webm";
  form.set("file", audio, `speech.${ext}`);
  form.set("model", process.env.STT_MODEL || "whisper-1");
  form.set("response_format", "json");
  if (language) form.set("language", language);
  const res = await fetch(`${process.env.STT_URL!.replace(/\/$/, "")}/audio/transcriptions`, {
    method: "POST",
    headers: process.env.STT_API_KEY ? { Authorization: `Bearer ${process.env.STT_API_KEY}` } : {},
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`transcription ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { text?: unknown };
  return String(body.text ?? "").trim();
}
