"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** يحدّث بيانات الصفحة كل بضع ثوانٍ (رسائل جديدة) دون إعادة تحميل الصفحة. */
export function AutoRefresh({ ms = 5000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, ms);
    return () => clearInterval(t);
  }, [router, ms]);
  return null;
}
