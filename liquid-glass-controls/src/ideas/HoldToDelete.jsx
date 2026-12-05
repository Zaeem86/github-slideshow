// Hold to Delete: molten ruby fills the pill while you hold; it trembles near the end.
import { useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useAnimationFrame, useMotionValue, useMotionValueEvent, useTransform } from 'framer-motion';
import { Check, Trash2 } from 'lucide-react';
import { Bubbles, Pill, fade, reducedMotion, spring, useResetAfter } from '../shared.jsx';

const RUBY = '#b3182d';
const HOLD_MS = 1500;

export default function HoldToDelete() {
  const p = useMotionValue(0); // 0 → 1 while held
  const shake = useMotionValue(0);
  const [pct, setPct] = useState(0);
  const [done, setDone] = useState(false);
  const run = useRef(null);
  useMotionValueEvent(p, 'change', v => setPct(Math.round(v * 100)));
  const fill = useTransform(p, v => `calc(${v * 100}% + ${(1 - v) * 56}px)`);

  // micro-tremor that grows once you are past halfway
  useAnimationFrame(t => {
    const amp = done || reducedMotion() ? 0 : Math.max(0, (p.get() - 0.52) / 0.48) * 2.1;
    shake.set(Math.sin(t / 18) * amp);
  });

  const start = () => {
    if (done) return;
    run.current?.stop();
    run.current = animate(p, 1, { duration: (HOLD_MS / 1000) * (1 - p.get()), ease: [0.45, 0, 0.9, 0.7], onComplete: () => setDone(true) });
  };
  const cancel = () => {
    if (done || p.get() >= 1) return;
    run.current?.stop();
    run.current = animate(p, 0, { type: 'spring', stiffness: 320, damping: 26 });
  };
  useResetAfter(done, 2400, () => { setDone(false); p.set(0); });

  const keys = e => ['Enter', ' '].includes(e.key);
  return (
    <div className="rig">
      <AnimatePresence>
        {pct > 0 && !done && (
          <motion.span className="pct" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} aria-hidden="true">{pct}%</motion.span>
        )}
      </AnimatePresence>
      <Pill as="button" tint={done ? RUBY : null} className="center" style={{ height: 60, x: shake }}
        animate={{ width: done ? 170 : 300 }} transition={spring}
        onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel} onContextMenu={e => e.preventDefault()}
        onKeyDown={e => { if (keys(e) && !e.repeat) { e.preventDefault(); start(); } }}
        onKeyUp={e => { if (keys(e)) cancel(); }}
        aria-label={done ? 'Deleted' : 'Hold to delete. Press and hold Space or Enter.'}>
        {!done && <motion.span className="molten" style={{ width: fill }}><i className="meniscus" /></motion.span>}
        <AnimatePresence mode="popLayout" initial={false}>
          {done
            ? <motion.span key="d" className="in" {...fade}><Check size={20} strokeWidth={2.6} />Deleted</motion.span>
            : <motion.span key="h" className="in" {...fade}>
                <span className="cap" aria-hidden="true"><Trash2 size={17} /></span>Hold to delete
              </motion.span>}
        </AnimatePresence>
      </Pill>
      <Bubbles show={done} color="#ff6b7c" x={70} y={-52} />
    </div>
  );
}
