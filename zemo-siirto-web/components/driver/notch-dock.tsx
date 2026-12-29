"use client";
// Notch Dock: the active icon lifts out of the bar into a floating glass bubble,
// and the bar's top edge curves into a notch underneath it. The notch slides with a spring.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from "framer-motion";

export type DockTab = { href: string; label: string; icon: React.ReactNode };

const MAX_W = 440, H = 66, R = 30; // bar size (narrower on small phones) and corner radius
const M = 40;                       // side margin, so the notch never hits a corner
const NW = 44, DEPTH = 27;          // notch half-width and depth
const BUBBLE = 52;

// bar outline with a smooth dip centred on cx
function barPath(cx: number, W: number) {
  return [
    `M${R},0`, `L${cx - NW},0`,
    `C${cx - NW * 0.48},0 ${cx - NW * 0.62},${DEPTH} ${cx},${DEPTH}`,
    `C${cx + NW * 0.62},${DEPTH} ${cx + NW * 0.48},0 ${cx + NW},0`,
    `L${W - R},0`, `A${R},${R} 0 0 1 ${W},${R}`, `L${W},${H - R}`, `A${R},${R} 0 0 1 ${W - R},${H}`,
    `L${R},${H}`, `A${R},${R} 0 0 1 0,${H - R}`, `L0,${R}`, `A${R},${R} 0 0 1 ${R},0`, "Z"
  ].join(" ");
}

export function NotchDock({ tabs, active, label = "Kuljettaja" }: { tabs: DockTab[]; active: number; label?: string }) {
  const nav = useRef<HTMLElement>(null);
  const router = useRouter();
  const [W, setW] = useState(MAX_W);
  const slot = (W - M * 2) / tabs.length;
  const cxOf = (i: number) => M + slot * (i + 0.5);
  const at = Math.max(0, active);

  // The spring runs over the tab position (0, 1, 2 …); pixels come from the bar width,
  // so a new width (first measure, phone rotated) never leaves the notch in the wrong place.
  const pos = useSpring(at, { stiffness: 300, damping: 28, restDelta: 0.0005, restSpeed: 0.005 });
  const width = useMotionValue(W);
  useEffect(() => { pos.set(at); }, [at, pos]);
  const cx = useTransform([pos, width], ([p, w]: number[]) => M + ((w - M * 2) / tabs.length) * (p + 0.5));

  // the bar is as wide as the screen allows (max 440 px); measured before the first paint
  useLayoutEffect(() => {
    const el = nav.current!;
    const measure = () => setW(Math.round(el.getBoundingClientRect().width) || MAX_W);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const d = useTransform([cx, width], ([c, w]: number[]) => barPath(c, w));
  const clip = useTransform(d, p => `path("${p}")`);
  const bubbleX = useTransform(cx, c => c - BUBBLE / 2);
  // after the transforms above have subscribed, so they always see the new width
  useLayoutEffect(() => { width.set(W); }, [W, width]);

  const onKey = (e: React.KeyboardEvent) => {
    const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (at + step + tabs.length) % tabs.length;
    router.push(tabs[next].href);
    requestAnimationFrame(() => document.getElementById(`notch-${next}`)?.focus());
  };

  return (
    <nav ref={nav} className="bottom-nav notch" id="driverNav" aria-label={label} onKeyDown={onKey}>
      {/* frosted glass cut to the notched shape, plus a hairline outline of the same path */}
      <motion.div className="notch-glass" style={{ clipPath: clip, WebkitClipPath: clip }} />
      <svg className="notch-line" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <motion.path d={d} />
      </svg>

      {tabs.map((t, i) => (
        <Link key={t.href} href={t.href} id={`notch-${i}`} className={`notch-tab${i === active ? " active" : ""}`}
          style={{ left: cxOf(i) - slot / 2, width: slot }} aria-label={t.label}
          aria-current={i === active ? "page" : undefined} tabIndex={i === at ? 0 : -1}>
          <motion.span className="notch-ico" animate={{ opacity: i === active ? 0 : 1, scale: i === active ? 0.5 : 1, y: i === active ? -10 : 0 }}
            transition={{ duration: 0.25 }}>{t.icon}</motion.span>
        </Link>
      ))}

      {/* the floating bubble rides above the notch */}
      {active >= 0 && <motion.div className="notch-bubble" style={{ x: bubbleX, width: BUBBLE, height: BUBBLE }} aria-hidden="true">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={active} initial={{ scale: 0.3, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.3, opacity: 0 }}
            transition={{ type: "spring", stiffness: 520, damping: 22 }}>{tabs[active].icon}</motion.span>
        </AnimatePresence>
      </motion.div>}
      <i className="home-line" aria-hidden="true" />
    </nav>
  );
}
