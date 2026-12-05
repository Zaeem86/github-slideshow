import { forwardRef, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export const spring = { type: 'spring', stiffness: 380, damping: 30 };
export const jelly = { type: 'spring', stiffness: 260, damping: 16 };
export const fade = { initial: { opacity: 0, filter: 'blur(6px)', scale: 0.9 }, animate: { opacity: 1, filter: 'blur(0px)', scale: 1 }, exit: { opacity: 0, filter: 'blur(6px)', scale: 0.9 }, transition: { duration: 0.22 } };

/* The "liquid" trick: blur shapes, then sharpen their alpha. Shapes that come
   close melt into one blob, like metaballs. Put it in the page once. */
export function GooDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <filter id="goo" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="goo" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>
    </svg>
  );
}

/* Smoked glass capsule. `tint` washes it with a colour (fades in and out). */
export const Pill = forwardRef(function Pill({ as = 'div', tint, className = '', style, children, ...rest }, ref) {
  const C = as === 'button' ? motion.button : motion.div;
  const last = useRef(tint);
  if (tint) last.current = tint;
  return (
    <C ref={ref} className={`glass ${tint ? 'lit' : ''} ${className}`} style={{ '--glow': last.current, ...style }} {...rest}>
      <motion.span className="tint" aria-hidden="true" style={{ '--tint': last.current || '#000' }}
        initial={false} animate={{ opacity: tint ? 1 : 0 }} transition={{ duration: 0.35 }} />
      {children}
    </C>
  );
});

/* Three little glass bubbles that drift off after a success. */
export function Bubbles({ show, color, x = 80, y = -46 }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div className="bubbles" style={{ left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)` }} exit={{ opacity: 0 }} aria-hidden="true">
          {[0, 1, 2].map(i => (
            <motion.i key={i} style={{ '--c': color, width: 6 + i * 2, height: 6 + i * 2 }}
              initial={{ opacity: 0, x: 0, y: 0, scale: 0.3 }}
              animate={{ opacity: [0, 1, 0.9, 0], x: [0, 4 + i * 7, 8 + i * 12], y: [0, -18 - i * 8, -34 - i * 12], scale: [0.3, 1, 1, 0.7] }}
              transition={{ duration: 1.6, delay: 0.05 + i * 0.12, ease: 'easeOut' }} />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* Run `reset` some time after `active` turns true. */
export function useResetAfter(active, ms, reset) {
  const fn = useRef(reset);
  fn.current = reset;
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => fn.current(), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
}

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
