"use client";
import { useState } from "react";

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState<null | boolean>(null);
  return (
    <button type="button" className="btn" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); } catch { setDone(false); }
      setTimeout(() => setDone(null), 2000);
    }}>
      {done === true ? "تم النسخ" : done === false ? "حدد النص وانسخه" : "نسخ الكود"}
    </button>
  );
}
