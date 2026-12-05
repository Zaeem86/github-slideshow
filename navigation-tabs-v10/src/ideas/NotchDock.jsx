// Notch Dock: the active icon lifts out of the bar into a floating glass bubble,
// and the bar's top edge curves into a notch underneath it. The notch slides with a spring.
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useSpring, useTransform } from 'framer-motion';
import { Bell, CirclePlus, Heart, House, User } from 'lucide-react';

const TABS = [['home', 'Home', House], ['saved', 'Saved', Heart], ['new', 'New post', CirclePlus], ['me', 'Profile', User], ['alerts', 'Alerts', Bell]];
const W = 440, H = 66, R = 30;     // bar size and corner radius
const M = 40;                       // side margin, so the notch never hits a corner
const SLOT = (W - M * 2) / TABS.length;
const NW = 44, DEPTH = 27;          // notch half-width and depth
const BUBBLE = 52;
const cxOf = i => M + SLOT * (i + 0.5);

// bar outline with a smooth dip centred on cx
function barPath(cx) {
  return [
    `M${R},0`, `L${cx - NW},0`,
    `C${cx - NW * 0.48},0 ${cx - NW * 0.62},${DEPTH} ${cx},${DEPTH}`,
    `C${cx + NW * 0.62},${DEPTH} ${cx + NW * 0.48},0 ${cx + NW},0`,
    `L${W - R},0`, `A${R},${R} 0 0 1 ${W},${R}`, `L${W},${H - R}`, `A${R},${R} 0 0 1 ${W - R},${H}`,
    `L${R},${H}`, `A${R},${R} 0 0 1 0,${H - R}`, `L0,${R}`, `A${R},${R} 0 0 1 ${R},0`, 'Z'
  ].join(' ');
}

export default function NotchDock() {
  const [active, setActive] = useState(0);
  const cx = useSpring(cxOf(0), { stiffness: 300, damping: 28 });
  useEffect(() => { cx.set(cxOf(active)); }, [active, cx]);

  const d = useTransform(cx, barPath);
  const clip = useTransform(d, p => `path("${p}")`);
  const bubbleX = useTransform(cx, c => c - BUBBLE / 2);
  const Icon = TABS[active][2];

  const onKey = e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (active + step + TABS.length) % TABS.length;
    setActive(next);
    requestAnimationFrame(() => document.getElementById(`notch-${next}`)?.focus());
  };

  return (
    <nav className="notch" style={{ width: W, height: H }} aria-label="Main" onKeyDown={onKey}>
      {/* frosted glass cut to the notched shape, plus a hairline outline of the same path */}
      <motion.div className="notch-glass" style={{ clipPath: clip, WebkitClipPath: clip }} />
      <svg className="notch-line" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <motion.path d={d} />
      </svg>

      {TABS.map(([id, label, TabIcon], i) => (
        <button key={id} id={`notch-${i}`} className="notch-tab" style={{ left: cxOf(i) - SLOT / 2, width: SLOT }}
          onClick={() => setActive(i)} aria-label={label} aria-current={i === active ? 'page' : undefined} tabIndex={i === active ? 0 : -1}>
          <motion.span animate={{ opacity: i === active ? 0 : 1, scale: i === active ? 0.5 : 1, y: i === active ? -10 : 0 }}
            transition={{ duration: 0.25 }}><TabIcon size={21} /></motion.span>
        </button>
      ))}

      {/* the floating bubble rides above the notch */}
      <motion.div className="bubble" style={{ x: bubbleX, width: BUBBLE, height: BUBBLE }} aria-hidden="true">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={active} initial={{ scale: 0.3, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.3, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}><Icon size={22} /></motion.span>
        </AnimatePresence>
      </motion.div>
      <i className="home-line" aria-hidden="true" />
    </nav>
  );
}
