// Elastic Volume: drag to set the level; pull past either end and the pill stretches like rubber,
// getting longer and thinner (it keeps its volume), then snaps back.
import { useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { Volume1, Volume2, VolumeX } from 'lucide-react';

const W = 300, H = 60;
const rubber = d => 58 * (1 - Math.exp(-d / 90)); // more pull, less stretch
const snap = { type: 'spring', stiffness: 520, damping: 11 };

export default function ElasticVolume() {
  const [value, setValue] = useState(55);
  const [held, setHeld] = useState(false);
  const over = useMotionValue(0); // px of overstretch, negative = left
  const width = useTransform(over, o => W + Math.abs(o) * 0.9);
  const height = useTransform(over, o => H - Math.abs(o) * 0.26);
  const shift = useTransform(over, o => o * 0.5);
  const measure = useRef(null);
  const rect = useRef(null);

  const track = e => {
    const r = rect.current, raw = e.clientX - r.left;
    over.set(raw < 0 ? -rubber(-raw) : raw > r.width ? rubber(raw - r.width) : 0);
    setValue(Math.round(Math.max(0, Math.min(100, (raw / r.width) * 100))));
  };
  const down = e => {
    rect.current = measure.current.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeld(true);
    track(e);
  };
  const up = () => { setHeld(false); animate(over, 0, snap); };

  const onKey = e => {
    const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, Home: -100, End: 100 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(100, value + step));
    if (next === value && Math.abs(step) === 5) { // at an end: a little elastic kick
      animate(over, Math.sign(step) * 22, { duration: 0.1 }).then(() => animate(over, 0, snap));
    }
    setValue(next);
  };

  const Icon = value === 0 ? VolumeX : value < 50 ? Volume1 : Volume2;
  return (
    <div className="rig">
      <div ref={measure} className="center" style={{ width: W, height: H, pointerEvents: 'none' }} />
      <AnimatePresence>
        {value === 100 && held && (
          <motion.p className="hint" style={{ y: -56, color: '#6f97ff' }} initial={{ opacity: 0, y: -46 }} animate={{ opacity: 1, y: -56 }} exit={{ opacity: 0 }}>Max boost</motion.p>
        )}
      </AnimatePresence>
      <motion.div className="glass center slider" style={{ width, height, x: shift }}
        role="slider" tabIndex={0} aria-label="Volume" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${value}%`}
        onPointerDown={down} onPointerMove={e => held && track(e)} onPointerUp={up} onPointerCancel={up} onKeyDown={onKey}>
        <motion.span className="level" animate={{ width: `${value}%` }} transition={held ? { duration: 0 } : spring}>
          <i className={`meniscus-line ${value > 95 || value < 5 ? 'edge' : ''}`} />
        </motion.span>
        <span className="in slider-row">
          <Icon size={19} />
          <span className={value === 0 ? 'muted' : ''}>Volume</span>
          <span className="mono end">{value}%</span>
        </span>
      </motion.div>
    </div>
  );
}

const spring = { type: 'spring', stiffness: 420, damping: 34 };
