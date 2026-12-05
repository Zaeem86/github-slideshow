// Liquid Copy: a chip pulls out of the pill like a cell splitting, then the pill says "Copied".
import { useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { Check, Copy } from 'lucide-react';
import { Bubbles, Pill, fade, spring, useResetAfter } from '../shared.jsx';

const LINK = 'orbit.app/v2';
const INDIGO = '#5457ee';

export default function LiquidCopy() {
  const [phase, setPhase] = useState('idle'); // idle → fill → done
  const chipY = useMotionValue(0);
  const chipOpacity = useTransform(chipY, [-34, -66], [0, 1]);
  const labelY = useTransform(chipY, v => v - 42);

  const copy = () => {
    if (phase !== 'idle') return;
    navigator.clipboard?.writeText(`https://${LINK}`).catch(() => {});
    setPhase('fill');
    // the chip stretches up out of the pill, the neck thins and snaps
    setTimeout(() => animate(chipY, -78, { type: 'spring', stiffness: 150, damping: 13 }), 220);
    setTimeout(() => setPhase('done'), 640);
  };
  useResetAfter(phase === 'done', 2600, () => {
    setPhase('idle');
    animate(chipY, 0, { type: 'spring', stiffness: 260, damping: 28 });
  });

  const done = phase === 'done';
  const width = done ? 170 : 300;
  return (
    <div className="rig">
      {/* liquid layer: two plain blobs under the goo filter make the neck */}
      <div className="goo" aria-hidden="true">
        <motion.i className="blob" style={{ height: 60 }} initial={false} animate={{ width }} transition={spring} />
        <motion.i className="blob" style={{ width: 150, height: 40, y: chipY }} />
      </div>

      <motion.p className="hint" style={{ y: labelY, opacity: chipOpacity, color: '#9aa0ff' }}>Clipboard ready</motion.p>
      <motion.div className="glass center chip" style={{ width: 150, height: 40, y: chipY, opacity: chipOpacity }} aria-hidden="true">
        <span className="in"><i className="dot" style={{ background: INDIGO }} />{LINK}</span>
      </motion.div>

      <Pill as="button" tint={done ? INDIGO : null} className="center" style={{ height: 60 }}
        animate={{ width }} transition={spring} onClick={copy} aria-label={done ? 'Link copied' : `Copy link ${LINK}`}>
        {/* colour sweeps left to right while copying */}
        <motion.span className="sweep" style={{ '--c': INDIGO }} initial={false}
          animate={{ scaleX: phase === 'idle' ? 0 : 1, opacity: phase === 'fill' ? 1 : 0 }}
          transition={{ scaleX: { duration: 0.5, ease: [0.6, 0, 0.2, 1] }, opacity: { duration: 0.25 } }} />
        <AnimatePresence mode="popLayout" initial={false}>
          {phase === 'idle' && <motion.span key="idle" className="in" {...fade}><Copy size={18} className="lead" />{LINK}</motion.span>}
          {done && <motion.span key="done" className="in" {...fade}><Check size={20} strokeWidth={2.6} />Copied</motion.span>}
        </AnimatePresence>
      </Pill>
      <Bubbles show={done} color="#8d90ff" x={64} y={-70} />
    </div>
  );
}
