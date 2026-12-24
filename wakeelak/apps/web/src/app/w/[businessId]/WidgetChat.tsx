"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/components/I18n";

type Msg = { id: string; role: "customer" | "agent" | "staff" | "system"; body: string; createdAt: string; pending?: boolean };

const KEY = "wakeelak_visitor";

function visitorId(): string {
  try {
    let v = localStorage.getItem(KEY);
    if (!v) { v = crypto.randomUUID(); localStorage.setItem(KEY, v); }
    return v;
  } catch {
    // browser blocks storage: an id for this session only
    return (window as unknown as { __wkv?: string }).__wkv ??= crypto.randomUUID();
  }
}

export function WidgetChat({ businessId, businessName }: { businessId: string; businessName: string }) {
  const { t } = useI18n();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const vid = useRef<string>("");
  const list = useRef<HTMLDivElement>(null);
  const api = `/api/widget/${businessId}/messages`;

  const merge = useCallback((incoming: Msg[]) => {
    setMsgs((cur) => {
      const ids = new Set(incoming.map((m) => m.id));
      const keep = cur.filter((m) => !ids.has(m.id) && !(m.pending && incoming.some((i) => i.role === "customer" && i.body === m.body)));
      return [...keep, ...incoming].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
  }, []);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`${api}?visitorId=${encodeURIComponent(vid.current)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { status: string | null; messages: Msg[] };
      setStatus(data.status);
      merge(data.messages);
    } catch { /* temporary outage: retry on the next poll */ }
  }, [api, merge]);

  useEffect(() => {
    vid.current = visitorId();
    poll();
    const t = setInterval(poll, 2500);
    return () => clearInterval(t);
  }, [poll]);

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText(""); setError(null);
    const temp: Msg = { id: `tmp-${Date.now()}`, role: "customer", body, createdAt: new Date().toISOString(), pending: true };
    setMsgs((m) => [...m, temp]);
    const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitorId: vid.current, text: body }) }).catch(() => null);
    if (!res?.ok) {
      setMsgs((m) => m.filter((x) => x.id !== temp.id));
      setText(body);
      setError(res?.status === 429 ? t("widget.tooFast") : t("widget.failed"));
      return;
    }
    poll();
  }

  const last = msgs.filter((m) => m.role !== "system").at(-1);
  const waiting = last?.role === "customer" && (status === "bot" || last.pending);
  const human = status === "needs_human" || status === "human";

  return (
    <div className="wchat">
      <header>
        <b>{businessName}</b>
        <small>{human ? t("widget.human") : t("widget.fast")}</small>
      </header>
      <div className="wlist" ref={list} aria-live="polite">
        <div className="wm a">{t("widget.greeting")}</div>
        {msgs.filter((m) => m.role !== "system").map((m) => (
          <div key={m.id} className={`wm ${m.role === "customer" ? "c" : m.role === "staff" ? "s" : "a"}`}>
            {m.role === "staff" && <small>{t("widget.staff")}</small>}
            {m.body}
          </div>
        ))}
        {waiting && <div className="wm a typing" aria-label={t("widget.typing")}>…</div>}
      </div>
      {error && <p className="werr" role="alert">{error}</p>}
      <form onSubmit={send}>
        <label className="sr" htmlFor="w-text">{t("widget.label")}</label>
        <input id="w-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("widget.placeholder")} maxLength={1000} autoComplete="off" />
        <button type="submit" disabled={!text.trim()}>{t("widget.send")}</button>
      </form>
      <footer>{t("pub.poweredBy")}</footer>
    </div>
  );
}
