"use client";
// Theme Switch: a liquid knob that stretches with its speed as it slides between moon and sun.
import { useEffect, useId, useRef, useState } from "react";
import { animate, motion, useMotionValue, useTransform, useVelocity } from "framer-motion";
import { themeStore, useTheme, type Theme } from "@/lib/theme";

const W = 232, H = 84, K = 66, PAD = 9;
const SPAN = W - K - PAD * 2;
const STARS = [[30, 26, 2], [52, 54, 1.6], [70, 22, 1.4], [92, 44, 2.2], [40, 62, 1.2], [110, 30, 1.4]];

/** pageDefault: how this page looks when nobody has switched yet. scale: size (1 = 232 × 84 px). */
export function ThemeSwitch({ pageDefault, scale = 0.42, className = "" }: { pageDefault: Theme; scale?: number; className?: string }) {
  const lunar = useTheme(pageDefault) === "dark";
  const x = useMotionValue(lunar ? SPAN : 0);
  const speed = useVelocity(x);
  const stretch = useTransform(speed, v => Math.min(Math.abs(v) / 45, 24)); // faster = longer knob
  const knobW = useTransform(stretch, s => K + s);
  const knobH = useTransform(stretch, s => K - s * 0.28);
  const knobTop = useTransform(stretch, s => (H - (K - s * 0.28)) / 2 - 1);
  const knobX = useTransform([x, stretch], ([v, s]: number[]) => v - (speed.get() > 0 ? s : 0));
  const night = useTransform(x, [0, SPAN], [0, 1]);
  const day = useTransform(night, n => 1 - n);
  const spin = useTransform(night, n => (1 - n) * -135);
  const ids = useId().replace(/:/g, "");
  const [hint, setHint] = useState(false);
  const clicked = useRef(false);

  // Slide only when the person switches; on page load (saved choice) the knob just sits in place.
  useEffect(() => {
    const to = lunar ? SPAN : 0;
    if (!clicked.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { x.set(to); return; }
    const a = animate(x, to, { type: "spring", stiffness: 210, damping: 22 });
    return () => a.stop();
  }, [lunar, x]);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), 1400);
    return () => clearTimeout(t);
  }, [hint, lunar]);

  const toggle = () => { clicked.current = true; themeStore.set(lunar ? "light" : "dark"); setHint(true); };

  return (
    <div className={`zt-dock ${className}`} style={{ "--zt": scale } as React.CSSProperties}>
      <div className="zt-rig">
        <div className="zt-scale">
          <button type="button" className="zt-theme" style={{ width: W, height: H }} role="switch" aria-checked={lunar}
            aria-label="Tumma teema / Dark theme" onClick={toggle} data-theme-switch>
            <motion.span className="zt-sky zt-night" style={{ opacity: night }} />
            <motion.span className="zt-sky zt-day" style={{ opacity: day }} />
            <motion.span className="zt-stars" style={{ opacity: night }} aria-hidden="true">
              {STARS.map(([l, t, s], i) => <i key={i} style={{ left: l, top: t, width: s * 2, height: s * 2, animationDelay: `${i * 0.4}s` }} />)}
            </motion.span>
            <motion.b className="zt-word" style={{ opacity: night, left: 34 }}>Lunar</motion.b>
            <motion.b className="zt-word gold" style={{ opacity: day, right: 30 }}>Solar</motion.b>

            <motion.span className="zt-knob" style={{ x: knobX, width: knobW, height: knobH, top: knobTop, left: PAD }}>
              <motion.span className="zt-kn" style={{ opacity: night }} />
              <motion.span className="zt-kd" style={{ opacity: day }} />
              <motion.svg viewBox="0 0 40 40" width="36" height="36" style={{ opacity: night, rotate: spin }} className="zt-celestial" aria-hidden="true">
                <defs><mask id={`${ids}-crescent`}><rect width="40" height="40" fill="#fff" /><circle cx="27" cy="15" r="11" fill="#000" /></mask></defs>
                <circle cx="20" cy="20" r="13" fill="#f3efe2" mask={`url(#${ids}-crescent)`} />
              </motion.svg>
              <motion.svg viewBox="0 0 40 40" width="40" height="40" style={{ opacity: day }} className="zt-celestial" aria-hidden="true">
                <g stroke="#ffc53d" strokeWidth="2.4" strokeLinecap="round">
                  {Array.from({ length: 8 }, (_, i) => <line key={i} x1="20" y1="3.5" x2="20" y2="8" transform={`rotate(${i * 45} 20 20)`} />)}
                </g>
                <circle cx="20" cy="20" r="8.5" fill={`url(#${ids}-sunfill)`} />
                <defs><radialGradient id={`${ids}-sunfill`} cx=".38" cy=".35"><stop offset="0" stopColor="#fff3b8" /><stop offset=".55" stopColor="#ffc53d" /><stop offset="1" stopColor="#f08c00" /></radialGradient></defs>
              </motion.svg>
            </motion.span>
          </button>
        </div>
      </div>
      <div className={`zt-title${hint ? " show" : ""}`} aria-hidden="true">
        <motion.span style={{ opacity: night }}>Lunar Eclipse</motion.span>
        <motion.span style={{ opacity: day }}>Solar Quartz</motion.span>
      </div>
    </div>
  );
}
