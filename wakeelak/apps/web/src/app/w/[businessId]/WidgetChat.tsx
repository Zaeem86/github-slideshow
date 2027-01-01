"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/components/I18n";

type Msg = { id: string; role: "customer" | "agent" | "staff" | "system"; body: string; createdAt: string; pending?: boolean };

const KEY = "wakeelak_visitor";

/** The stored visitor id, if this browser has chatted with the business before. Nothing is stored just by opening the chat. */
function storedVisitorId(): string {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}

/** Created on the first message only (see the cookie policy). */
function newVisitorId(): string {
  const v = crypto.randomUUID();
  try { localStorage.setItem(KEY, v); } catch { /* browser blocks storage: the id lasts for this page only */ }
  return v;
}

export function WidgetChat({ businessId, businessName, assistantName, approval }: { businessId: string; businessName: string; assistantName?: string | null; approval?: boolean }) {
  const { t, locale } = useI18n();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [review, setReview] = useState(false);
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
    if (!vid.current) return;
    try {
      const res = await fetch(`${api}?visitorId=${encodeURIComponent(vid.current)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { status: string | null; review?: boolean; messages: Msg[] };
      setStatus(data.status);
      setReview(!!data.review);
      merge(data.messages);
    } catch { /* temporary outage: retry on the next poll */ }
  }, [api, merge]);

  useEffect(() => {
    vid.current = storedVisitorId();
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
    if (!vid.current) vid.current = newVisitorId();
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
  const inReview = review && last?.role === "customer" && !last.pending;
  const waiting = last?.role === "customer" && (status === "bot" || last.pending) && !inReview;
  const human = status === "needs_human" || status === "human";

  return (
    <div className="wchat">
      <header>
        <b>{assistantName ? <><bdi>{assistantName}</bdi> · </> : null}<bdi>{businessName}</bdi></b>
        <small>{human ? t("widget.human") : approval ? t("legal.aiNotice") : `${t("legal.aiNotice")} · ${t("widget.fast")}`}</small>
      </header>
      <div className="wlist" ref={list} aria-live="polite">
        <div className="wm a">{assistantName ? t("asst.greeting", { name: assistantName }) : t("widget.greeting")}</div>
        {msgs.filter((m) => m.role !== "system").map((m) => (
          <div key={m.id} className={`wm ${m.role === "customer" ? "c" : m.role === "staff" ? "s" : "a"}`}>
            {m.role === "staff" && <small>{t("widget.staff")}</small>}
            {m.body}
          </div>
        ))}
        {inReview && <div className="wm a">{t("widget.review")}</div>}
        {waiting && <div className="wm a typing" aria-label={t("widget.typing")}>…</div>}
      </div>
      {error && <p className="werr" role="alert">{error}</p>}
      <form onSubmit={send}>
        <label className="sr" htmlFor="w-text">{t("widget.label")}</label>
        <input id="w-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("widget.placeholder")} maxLength={1000} autoComplete="off" />
        <button type="submit" disabled={!text.trim()}>{t("widget.send")}</button>
      </form>
      <footer>
        <a href={`/privacy?lang=${locale}`} target="_blank" rel="noopener">{t("legal.widgetPrivacy")}</a> · {t("pub.poweredBy")}
      </footer>
    </div>
  );
}
