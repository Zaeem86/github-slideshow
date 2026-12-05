// Voice Note: tap to record; the pill breathes with a live waveform. Tap again to send.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useAnimationFrame } from 'framer-motion';
import { Check, Mic } from 'lucide-react';
import { Bubbles, Pill, fade, reducedMotion, spring, useResetAfter } from '../shared.jsx';

const CRIMSON = '#c2124a';
const BARS = 15;
const time = s => `0:${String(s).padStart(2, '0')}`;

export default function VoiceNote() {
  const [phase, setPhase] = useState('idle'); // idle → rec → sent
  const [sec, setSec] = useState(0);
  const bars = useRef([]);

  useEffect(() => {
    if (phase !== 'rec') return;
    setSec(0);
    const t = setInterval(() => setSec(s => Math.min(59, s + 1)), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // fake audio: a travelling wave under a bell curve, with a slow envelope
  useAnimationFrame(t => {
    if (phase !== 'rec') return;
    const s = t / 1000, still = reducedMotion();
    bars.current.forEach((el, i) => {
      if (!el) return;
      const env = 0.55 + 0.45 * Math.sin(s * 2.8);
      const wave = 0.5 + 0.32 * Math.sin(s * 9.5 + i * 0.85);
      const bell = Math.exp(-(((i - (BARS - 1) / 2) / 4) ** 2));
      el.style.height = `${still ? 12 : Math.max(5, Math.min(30, 6 + wave * bell * 26 * env))}px`;
    });
  });

  const tap = () => setPhase(p => (p === 'idle' ? 'rec' : p === 'rec' ? 'sent' : p));
  useResetAfter(phase === 'sent', 2400, () => setPhase('idle'));

  const width = { idle: 220, rec: 316, sent: 206 }[phase];
  return (
    <div className="rig">
      <AnimatePresence>
        {phase === 'rec' && (
          <motion.p className="hint" style={{ y: -64, color: '#ff5d7e' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}><span className="pulse">Listening</span></motion.p>
        )}
      </AnimatePresence>
      <Pill as="button" tint={phase === 'sent' ? CRIMSON : null} className="center" onClick={tap}
        style={{ height: 60 }}
        animate={{ width, scaleY: phase === 'rec' ? [1, 1.07, 0.98, 1] : 1 }}
        transition={{ width: spring, scaleY: phase === 'rec' ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' } : spring }}
        aria-label={phase === 'idle' ? 'Record a voice note' : phase === 'rec' ? `Recording, ${sec} seconds. Tap to send.` : 'Voice note sent'}>
        <AnimatePresence mode="popLayout" initial={false}>
          {phase === 'idle' && <motion.span key="i" className="in" {...fade}><Mic size={18} className="lead" />Tap to record</motion.span>}
          {phase === 'rec' && (
            <motion.span key="r" className="in rec" {...fade}>
              <i className="rec-dot" />
              <span className="wave" aria-hidden="true">
                {Array.from({ length: BARS }, (_, i) => <i key={i} ref={el => (bars.current[i] = el)} />)}
              </span>
              <span className="mono">{time(sec)}</span>
            </motion.span>
          )}
          {phase === 'sent' && <motion.span key="s" className="in" {...fade}><Check size={20} strokeWidth={2.6} />Sent · {time(Math.max(1, sec))}</motion.span>}
        </AnimatePresence>
      </Pill>
      <Bubbles show={phase === 'sent'} color="#ff5d8a" x={70} y={-52} />
    </div>
  );
}
