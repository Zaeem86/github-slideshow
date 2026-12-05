// Slide to Pay: drag the glass puck; an emerald wake follows it. Let go at the end to pay.
import { useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { ArrowRight, Check } from 'lucide-react';
import { Bubbles, Pill, fade, spring, useResetAfter } from '../shared.jsx';

const W = 320, PUCK = 52, PAD = 4;
const SPAN = W - PUCK - PAD * 2;
const EMERALD = '#0d8a62';

export default function SlideToPay() {
  const x = useMotionValue(0);
  const [done, setDone] = useState(false);
  const frac = useTransform(x, [0, SPAN], [0, 1]);
  const swell = useTransform(frac, f => 1 + Math.sin(f * Math.PI) * 0.12); // puck swells mid-track
  const wake = useTransform(x, v => v + PUCK);
  const labelOpacity = useTransform(frac, [0, 0.45], [1, 0]);
  const releaseOpacity = useTransform(frac, [0.7, 0.9], [0, 1]);

  const pay = () => {
    animate(x, SPAN, { type: 'spring', stiffness: 420, damping: 34 });
    setTimeout(() => setDone(true), 200);
  };
  const back = () => animate(x, 0, { type: 'spring', stiffness: 500, damping: 30 });
  useResetAfter(done, 2600, () => { setDone(false); x.set(0); });

  const onKey = e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pay(); }
    if (e.key === 'ArrowRight') animate(x, Math.min(SPAN, x.get() + 40), spring);
    if (e.key === 'ArrowLeft') animate(x, Math.max(0, x.get() - 40), spring);
  };

  return (
    <div className="rig">
      <Pill tint={done ? EMERALD : null} className="center" style={{ height: 60 }} animate={{ width: done ? 196 : W }} transition={spring}>
        <AnimatePresence mode="popLayout" initial={false}>
          {done ? (
            <motion.span key="d" className="in" {...fade}><Check size={20} strokeWidth={2.6} />Paid · $48</motion.span>
          ) : (
            <motion.div key="t" className="track" exit={{ opacity: 0, transition: { duration: 0.15 } }}>
              <span className="ring" aria-hidden="true" />
              <motion.span className="wake" style={{ width: wake }} aria-hidden="true" />
              <motion.span className="track-label" style={{ opacity: labelOpacity }} aria-hidden="true">Slide to pay $48</motion.span>
              <motion.span className="track-label release" style={{ opacity: releaseOpacity }} aria-hidden="true">Release to confirm</motion.span>
              <motion.button className="puck" style={{ x, scale: swell }}
                drag="x" dragConstraints={{ left: 0, right: SPAN }} dragElastic={0.04} dragMomentum={false}
                onDragEnd={() => (frac.get() > 0.9 ? pay() : back())} onKeyDown={onKey}
                aria-label="Slide to pay $48. Press Enter to pay.">
                <ArrowRight size={20} strokeWidth={2.4} />
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>
      </Pill>
      <Bubbles show={done} color="#3ee0a6" x={72} y={-52} />
    </div>
  );
}
