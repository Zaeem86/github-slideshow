"use client";
import { useState } from "react";
import { useI18n } from "./I18n";

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState<null | boolean>(null);
  return (
    <button type="button" className="btn" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); } catch { setDone(false); }
      setTimeout(() => setDone(null), 2000);
    }}>
      {done === true ? t("common.copied") : done === false ? t("common.copyFallback") : label ?? t("common.copy")}
    </button>
  );
}
