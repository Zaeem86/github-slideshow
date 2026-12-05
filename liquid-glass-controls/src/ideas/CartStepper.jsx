// Cart Stepper: three glass chambers. Each tap kicks the cap in its direction and rolls the number.
import { useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue } from 'framer-motion';
import { Check, Minus, Plus, ShoppingBag } from 'lucide-react';
import { Bubbles, Pill, fade, spring, useResetAfter } from '../shared.jsx';

const PRICE = 24;
const AMBER = '#c2700c';
const kick = { type: 'spring', stiffness: 700, damping: 14 };

export default function CartStepper() {
  const [count, setCount] = useState(0);
  const [dir, setDir] = useState(1);
  const [added, setAdded] = useState(false);
  const [floaters, setFloaters] = useState([]);
  const nudge = useMotionValue(0);
  const capL = useMotionValue(0);
  const capR = useMotionValue(0);
  const id = useRef(0);

  const step = d => {
    setDir(d);
    setCount(c => Math.max(0, c + d));
    const cap = d > 0 ? capR : capL;
    animate(cap, [0, d * 7, 0], { duration: 0.32, times: [0, 0.3, 1] });
    animate(nudge, [0, d * 3.5, 0], { duration: 0.36, times: [0, 0.3, 1] });
    if (d > 0) {
      const k = id.current++;
      setFloaters(f => [...f, k]);
      setTimeout(() => setFloaters(f => f.filter(x => x !== k)), 800);
    }
  };
  useResetAfter(added, 2400, () => { setAdded(false); setCount(0); });

  const stepper = count > 0 && !added;
  const width = added ? 176 : stepper ? 300 : 228;
  return (
    <div className="rig">
      <AnimatePresence>
        {floaters.map(k => (
          <motion.span key={k} className="floater" initial={{ opacity: 0, y: -30 }} animate={{ opacity: [0, 1, 0], y: -64 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.8 }} aria-hidden="true">+1</motion.span>
        ))}
      </AnimatePresence>
      <Pill tint={added ? AMBER : null} className="center" style={{ height: 60, x: nudge }} animate={{ width }} transition={spring}>
        <AnimatePresence mode="popLayout" initial={false}>
          {!stepper && !added && (
            <motion.button key="add" className="in fill-btn" {...fade} onClick={() => step(1)}>
              <ShoppingBag size={18} />Add to bag · ${PRICE}
            </motion.button>
          )}
          {stepper && (
            <motion.div key="step" className="stepper" {...fade}>
              <motion.button className="cap-btn" style={{ x: capL }} onClick={() => step(-1)} aria-label="Remove one"><Minus size={18} /></motion.button>
              <button className="total" onClick={() => setAdded(true)} aria-label={`Add ${count} to bag, $${count * PRICE}`}>
                <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                  <motion.span key={count} className="mono" custom={dir}
                    variants={{ in: d => ({ y: d * 20, opacity: 0, filter: 'blur(4px)' }), out: d => ({ y: -d * 20, opacity: 0, filter: 'blur(4px)' }) }}
                    initial="in" animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }} exit="out" transition={kick}>
                    {count} · ${count * PRICE}
                  </motion.span>
                </AnimatePresence>
              </button>
              <motion.button className="cap-btn gold" style={{ x: capR }} onClick={() => step(1)} aria-label="Add one"><Plus size={18} /></motion.button>
            </motion.div>
          )}
          {added && <motion.span key="ok" className="in" {...fade}><Check size={20} strokeWidth={2.6} />{count} in bag</motion.span>}
        </AnimatePresence>
      </Pill>
      <AnimatePresence>
        {stepper && <motion.p className="hint below" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>Tap the total to add it</motion.p>}
      </AnimatePresence>
      <Bubbles show={added} color="#ffb547" x={66} y={-52} />
    </div>
  );
}
