// Share Bloom: glass orbs bud out of the button in an arc. Pick one to share.
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Link2, Mail, MessageCircle, Send, Share2, X } from 'lucide-react';
import { Bubbles, Pill, fade, spring, useResetAfter } from '../shared.jsx';

const SKY = '#0a74b8';
const R = 104;
const ORBS = [
  ['link', 'Copy link', Link2, -162],
  ['mail', 'Mail', Mail, -118],
  ['near', 'Nearby', Send, -62],
  ['chat', 'Messages', MessageCircle, -18]
].map(([id, label, Icon, deg]) => ({ id, label, Icon, x: Math.cos((deg * Math.PI) / 180) * R, y: Math.sin((deg * Math.PI) / 180) * R + 6 }));

const orbMotion = (o, i, open) => ({
  animate: open ? { x: o.x, y: o.y, scale: 1 } : { x: 0, y: 0, scale: 0.4 },
  transition: { type: 'spring', stiffness: 240, damping: 17, delay: open ? i * 0.05 : (3 - i) * 0.03 }
});

export default function ShareBloom() {
  const [state, setState] = useState('closed'); // closed → open → sent
  const [via, setVia] = useState('');
  const open = state === 'open';
  useResetAfter(state === 'sent', 2400, () => setState('closed'));

  const pick = o => { setVia(o.label); setState('sent'); };
  const width = { closed: 150, open: 136, sent: 220 }[state];
  return (
    <div className="rig" style={{ marginTop: 40 }}>
      {/* liquid layer: orb blobs melt out of the button blob */}
      <div className="goo" aria-hidden="true">
        <motion.i className="blob" style={{ height: 56 }} initial={false} animate={{ width }} transition={spring} />
        {ORBS.map((o, i) => <motion.i key={o.id} className="blob" style={{ width: 46, height: 46 }} initial={false} {...orbMotion(o, i, open)} />)}
      </div>

      {ORBS.map((o, i) => (
        <motion.button key={o.id} className="glass center orb" style={{ width: 46, height: 46 }}
          animate={{ ...orbMotion(o, i, open).animate, opacity: open ? 1 : 0 }} transition={orbMotion(o, i, open).transition}
          initial={false} whileHover={open ? { y: o.y - 5 } : undefined}
          aria-label={`Share via ${o.label}`} tabIndex={open ? 0 : -1} aria-hidden={!open} onClick={() => pick(o)}>
          <motion.span className="in" animate={{ opacity: open ? 1 : 0 }} transition={{ delay: open ? 0.12 + i * 0.05 : 0 }}><o.Icon size={18} /></motion.span>
        </motion.button>
      ))}

      <Pill as="button" tint={state === 'sent' ? SKY : null} className="center" style={{ height: 56 }}
        animate={{ width }} transition={spring} aria-expanded={open}
        onClick={() => setState(s => (s === 'closed' ? 'open' : s === 'open' ? 'closed' : s))}>
        <AnimatePresence mode="popLayout" initial={false}>
          {state === 'closed' && <motion.span key="c" className="in" {...fade}><Share2 size={18} />Share</motion.span>}
          {state === 'open' && <motion.span key="o" className="in" {...fade}><X size={18} />Close</motion.span>}
          {state === 'sent' && <motion.span key="s" className="in" {...fade}><Check size={20} strokeWidth={2.6} />Sent via {via}</motion.span>}
        </AnimatePresence>
      </Pill>
      <Bubbles show={state === 'sent'} color="#4cc0ff" x={86} y={-50} />
    </div>
  );
}
