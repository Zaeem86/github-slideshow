"use client";
/**
 * A microphone under a text box: what is said is added to the box, where it can be corrected before anything
 * happens with it. Records and sends to our server when a transcription service is set up (`server`),
 * otherwise uses the browser's speech recognition where there is one.
 */
import { useEffect, useRef, useState } from "react";
import { LOCALE_NAMES, LOCALES, type Locale } from "@wakeelak/i18n";
import { useI18n } from "./I18n";

const SPEECH_LANG: Record<Locale, string> = { fi: "fi-FI", sv: "sv-SE", en: "en-GB", ar: "ar-SA" };
const MAX_MS = 120_000;

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: (e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void; stop(): void;
};
const recognitionClass = () => {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export function VoiceInput({ target, server }: { target: string; server: boolean }) {
  const { t, locale } = useI18n();
  const [lang, setLang] = useState<Locale>(locale);
  const [state, setState] = useState<"checking" | "none" | "idle" | "listening" | "working">("checking");
  const [error, setError] = useState("");
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const can = server ? !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" : !!recognitionClass();
    setState(can ? "idle" : "none");
    return () => stopRef.current?.();
  }, [server]);

  function add(text: string) {
    const box = document.getElementById(target) as HTMLTextAreaElement | null;
    const said = text.trim();
    if (!box || !said) return;
    const all = box.value.trim() ? `${box.value.trimEnd()} ${said}` : said;
    box.value = box.maxLength > 0 ? all.slice(0, box.maxLength) : all;
  }

  const denied = (name: string) => t(/NotAllowed|not-allowed|service-not-allowed/.test(name) ? "vo.noAccess" : "vo.failed");

  async function record() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      setError(denied((e as Error).name));
      return;
    }
    const rec = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    const timer = setTimeout(() => rec.state === "recording" && rec.stop(), MAX_MS);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach((x) => x.stop());
      setState("working");
      try {
        const form = new FormData();
        form.set("audio", new Blob(chunks, { type: rec.mimeType }));
        form.set("language", lang);
        const res = await fetch("/api/transcribe", { method: "POST", body: form });
        const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
        if (!res.ok) setError(body.error ?? t("vo.failed"));
        else if (body.text) add(body.text);
        else setError(t("vo.nothing"));
      } catch {
        setError(t("vo.failed"));
      }
      setState("idle");
    };
    rec.start();
    stopRef.current = () => rec.state === "recording" && rec.stop();
    setState("listening");
  }

  function listen() {
    const Class = recognitionClass()!;
    const r = new Class();
    r.lang = SPEECH_LANG[lang];
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add(e.results[i][0].transcript);
    };
    r.onerror = (e) => e.error !== "aborted" && setError(e.error === "no-speech" ? t("vo.nothing") : denied(e.error));
    r.onend = () => setState("idle");
    r.start();
    stopRef.current = () => r.stop();
    setState("listening");
  }

  function toggle() {
    setError("");
    if (state === "listening") stopRef.current?.();
    else if (server) void record();
    else listen();
  }

  if (state === "checking") return null;
  if (state === "none") return <p className="hint voice">{t("vo.unsupported")}</p>;
  return (
    <div className="voice">
      <div className="inline">
        <button type="button" className={`btn sm ${state === "listening" ? "danger" : "ghost"}`} onClick={toggle} disabled={state === "working"} aria-pressed={state === "listening"}>
          <span aria-hidden="true">{state === "listening" ? "■" : "🎤"}</span> {t(state === "listening" ? "vo.stop" : state === "working" ? "vo.working" : "vo.speak")}
        </button>
        <select aria-label={t("vo.spoken")} value={lang} onChange={(e) => setLang(e.target.value as Locale)} disabled={state !== "idle"}>
          {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
        </select>
      </div>
      <p className="hint" role="status">{state === "listening" ? t("vo.listening") : t(server ? "vo.privacyServer" : "vo.privacyBrowser")}</p>
      {error && <p className="msg err" role="alert">{error}</p>}
    </div>
  );
}
