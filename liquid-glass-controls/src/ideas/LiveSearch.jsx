// Live Search: the orb opens into a bar; a glass bud rises with the match count as you type.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { Check, Search, X } from 'lucide-react';
import { Bubbles, Pill, fade, spring, useResetAfter } from '../shared.jsx';

const TEAL = '#0a8f86';
const ITEMS = ['Liquid glass', 'Liquid copy', 'Glass orbs', 'Hold to delete', 'Slide to pay', 'Voice note', 'Elastic volume',
  'Share bloom', 'Live search', 'Cart stepper', 'Theme switch', 'Smoked glass'];

export default function LiveSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(false);
  const input = useRef(null);
  const budY = useMotionValue(0);
  const budOpacity = useTransform(budY, [-20, -58], [0, 1]);
  const budScale = useTransform(budY, [0, -24], [0.35, 1]); // tucked inside the orb at rest

  const matches = q.trim() ? ITEMS.filter(i => i.toLowerCase().includes(q.trim().toLowerCase())).length : 0;
  const showBud = open && !found && q.trim().length > 0;
  useEffect(() => {
    animate(budY, showBud ? -66 : 0, showBud ? { type: 'spring', stiffness: 170, damping: 14 } : spring);
  }, [showBud, budY]);
  useEffect(() => { if (open && !found) setTimeout(() => input.current?.focus(), 180); }, [open, found]);

  const close = () => { setOpen(false); setQ(''); };
  const submit = e => { e.preventDefault(); if (matches) setFound(true); };
  useResetAfter(found, 2200, () => { setFound(false); close(); });

  const width = found ? 176 : open ? 340 : 60;
  return (
    <div className="rig">
      <div className="goo" aria-hidden="true">
        <motion.i className="blob" style={{ height: 60 }} initial={false} animate={{ width: found ? 176 : open ? 340 : 60 }} transition={spring} />
        <motion.i className="blob" style={{ width: 130, height: 36, y: budY, scale: budScale }} />
      </div>
      <motion.div className="glass center chip" style={{ width: 130, height: 36, y: budY, opacity: budOpacity }} aria-live="polite">
        <span className="in"><i className="dot" style={{ background: matches ? '#2ee6c8' : '#ff7a85' }} />{matches ? `${matches} match${matches > 1 ? 'es' : ''}` : 'No matches'}</span>
      </motion.div>

      <Pill tint={found ? TEAL : null} className="center" style={{ height: 60 }} animate={{ width }} transition={spring}>
        <AnimatePresence mode="popLayout" initial={false}>
          {!open && !found && (
            <motion.button key="orb" className="in fill-btn" {...fade} onClick={() => setOpen(true)} aria-label="Open search"><Search size={22} /></motion.button>
          )}
          {open && !found && (
            <motion.form key="bar" className="in search" {...fade} onSubmit={submit}>
              <Search size={20} className="dimmed" aria-hidden="true" />
              <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Search controls" aria-label="Search controls"
                onKeyDown={e => e.key === 'Escape' && close()} />
              <button type="button" className="x" onClick={() => (q ? setQ('') : close())} aria-label={q ? 'Clear search' : 'Close search'}><X size={15} /></button>
            </motion.form>
          )}
          {found && <motion.span key="f" className="in" {...fade}><Check size={20} strokeWidth={2.6} />{matches} found</motion.span>}
        </AnimatePresence>
      </Pill>
      <Bubbles show={found} color="#37e3c6" x={66} y={-50} />
    </div>
  );
}
