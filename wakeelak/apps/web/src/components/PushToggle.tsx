"use client";
import { useEffect, useState } from "react";
import { removePushAction, savePushAction, testPushAction } from "@/app/actions/notifications";
import { useI18n } from "./I18n";

type State = "loading" | "unsupported" | "off" | "on" | "blocked";

const toBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Turns notifications on or off for this browser or phone. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<State>("loading");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
      // told to the server again, as this sign-in may be a new one
      setState(sub && (await savePushAction(sub.toJSON())) ? "on" : "off");
    })().catch(() => setState("off"));
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    try {
      await work();
    } catch {
      setNote(t("ntf.failed"));
    } finally {
      setBusy(false);
    }
  };

  const enable = () => run(async () => {
    if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) });
    if (!(await savePushAction(sub.toJSON()))) {
      await sub.unsubscribe();
      return setNote(t("ntf.failed"));
    }
    setState("on");
  });

  const disable = () => run(async () => {
    const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
    if (sub) {
      await removePushAction(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  });

  if (state === "loading") return null;
  if (state === "unsupported") return <p className="hint">{t("ntf.unsupported")}</p>;
  if (state === "blocked") return <p className="msg warn">{t("ntf.blocked")}</p>;
  return (
    <div className="push">
      <div className="inline">
        <span className={`st ${state === "on" ? "ok" : "warn"}`}>{state === "on" ? t("ntf.deviceOn") : t("ntf.deviceOff")}</span>
        {state === "off" ? (
          <button type="button" className="btn sm" disabled={busy} onClick={enable}>{t("ntf.enable")}</button>
        ) : (
          <>
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => run(async () => setNote(await testPushAction()))}>{t("ntf.test")}</button>
            <button type="button" className="btn ghost sm" disabled={busy} onClick={disable}>{t("ntf.disable")}</button>
          </>
        )}
      </div>
      {note && <p className="msg ok" role="status">{note}</p>}
      <p className="hint">{t("ntf.deviceHint")}</p>
    </div>
  );
}
