import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Maximize2 } from 'lucide-react';
import { initials } from './data.js';

/* ---------- toast ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null);
  const timer = useRef();
  const show = m => { setMsg({ m, k: Date.now() }); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(null), 2600); };
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center" role="status" aria-live="polite">
        <AnimatePresence>
          {msg && (
            <motion.div key={msg.k} initial={{ y: -20, opacity: 0, scale: 0.95 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -12, opacity: 0 }}
              className="rounded-full px-4 py-2 text-[13px] font-semibold" style={{ background: 'var(--ink)', color: 'var(--bg)' }}>
              {msg.m}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- tile: bento cell with a pointer-following light ---------- */
export function Tile({ id, title, action, onExpand, className = '', children, delay = 0 }) {
  const ref = useRef(null);
  const onMove = e => {
    const r = ref.current.getBoundingClientRect();
    ref.current.style.setProperty('--mx', `${e.clientX - r.left}px`);
    ref.current.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return (
    <motion.section ref={ref} layoutId={id ? `tile-${id}` : undefined} onPointerMove={onMove} aria-label={title}
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay, ease: [0.2, 0.8, 0.2, 1] }}
      className={`tile flex flex-col p-5 ${className}`}>
      {(title || action || onExpand) && (
        <header className="mb-3 flex items-center gap-2">
          {title && <h2 className="eyebrow mr-auto">{title}</h2>}
          {action}
          {onExpand && (
            <button onClick={onExpand} aria-label={`Expand ${title}`}
              className="grid h-7 w-7 place-items-center rounded-full text-dim hover:bg-[var(--soft)] hover:text-ink">
              <Maximize2 size={14} />
            </button>
          )}
        </header>
      )}
      {children}
    </motion.section>
  );
}

/* ---------- number that counts up to its value ---------- */
export function Counter({ value, format = v => Math.round(v).toLocaleString(), className = '' }) {
  const ref = useRef(null);
  const from = useRef(0);
  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { ref.current.textContent = format(value); from.current = value; return; }
    const ctl = animate(from.current, value, {
      duration: from.current ? 0.6 : 1.4, ease: [0.2, 0.8, 0.2, 1],
      onUpdate: v => { if (ref.current) ref.current.textContent = format(v); }
    });
    from.current = value;
    return () => ctl.stop();
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={ref} className={`mono ${className}`}>{format(0)}</span>;
}

export function Delta({ value, suffix = '%' }) {
  const up = value >= 0, Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`chip ${up ? 'chip-up' : 'chip-down'}`}><Icon size={13} />{Math.abs(value)}{suffix}</span>;
}

const HUES = [262, 200, 160, 20, 330, 45];
export function Avatar({ name, size = 32 }) {
  const h = HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  return (
    <span aria-hidden="true" className="grid flex-none place-items-center rounded-full text-[11px] font-semibold"
      style={{ width: size, height: size, background: `oklch(0.42 0.12 ${h})`, color: `oklch(0.95 0.03 ${h})` }}>
      {initials(name)}
    </span>
  );
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}

export function Toggle({ checked, onChange, label }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className="relative h-6 w-10 flex-none rounded-full transition-colors"
      style={{ background: checked ? 'var(--acc)' : 'color-mix(in srgb, var(--ink) 18%, transparent)' }}>
      <motion.span className="absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow"
        animate={{ left: checked ? 19 : 3 }} transition={{ type: 'spring', stiffness: 600, damping: 34 }} />
    </button>
  );
}

/* ---------- dock with magnification ---------- */
function DockItem({ mouseX, label, Icon, active, onClick, badge }) {
  const ref = useRef(null);
  const dist = useTransform(mouseX, v => {
    const b = ref.current?.getBoundingClientRect();
    return b ? v - b.x - b.width / 2 : Infinity;
  });
  const size = useSpring(useTransform(dist, [-130, 0, 130], [44, 64, 44]), { mass: 0.1, stiffness: 180, damping: 13 });
  const icon = useTransform(size, s => s * 0.42);
  const [tip, setTip] = useState(false);
  return (
    <div className="relative flex flex-col items-center">
      <AnimatePresence>
        {tip && (
          <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 2 }}
            className="pointer-events-none absolute -top-9 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold"
            style={{ background: 'var(--ink)', color: 'var(--bg)' }}>{label}</motion.span>
        )}
      </AnimatePresence>
      <motion.button ref={ref} style={{ width: size, height: size }} onClick={onClick} aria-label={label} aria-current={active ? 'page' : undefined}
        onPointerEnter={() => setTip(true)} onPointerLeave={() => setTip(false)} onFocus={() => setTip(true)} onBlur={() => setTip(false)}
        whileTap={{ scale: 0.92 }}
        className={`relative grid place-items-center rounded-2xl border ${active ? 'border-transparent' : 'border-[var(--line)]'}`}
        animate={{ background: active ? 'var(--acc)' : 'var(--tile2)', color: active ? 'var(--acc-ink)' : 'var(--ink)' }}>
        <motion.span style={{ width: icon, height: icon }} className="grid place-items-center"><Icon className="h-full w-full" strokeWidth={1.8} /></motion.span>
        {badge ? <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--down)] px-1 text-[10.5px] font-bold text-white">{badge}</span> : null}
      </motion.button>
      <span className={`mt-1 h-1 w-1 rounded-full ${active ? 'bg-[var(--ink)]' : 'bg-transparent'}`} />
    </div>
  );
}

export function Dock({ items, route, onPick, extras }) {
  const mouseX = useMotionValue(Infinity);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-3 z-40 flex justify-center px-3">
      <motion.div onPointerMove={e => e.pointerType === 'mouse' && mouseX.set(e.clientX)} onPointerLeave={() => mouseX.set(Infinity)}
        initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 24, delay: 0.2 }}
        className="flex h-[74px] max-w-full items-end gap-2.5 overflow-x-auto rounded-[26px] border border-[var(--line)] px-3 pb-1.5 shadow-[0_20px_50px_-20px_rgba(0,0,0,.6)] sm:overflow-visible"
        style={{ background: 'color-mix(in srgb, var(--tile) 72%, transparent)', backdropFilter: 'blur(18px) saturate(1.6)', WebkitBackdropFilter: 'blur(18px) saturate(1.6)' }}>
        {items.map(([id, label, Icon, badge]) => (
          <DockItem key={id} mouseX={mouseX} label={label} Icon={Icon} badge={badge} active={id === route} onClick={() => onPick(id)} />
        ))}
        <span className="mb-4 h-8 w-px flex-none bg-[var(--line)]" aria-hidden="true" />
        {extras.map(([key, label, Icon, fn]) => <DockItem key={key} mouseX={mouseX} label={label} Icon={Icon} onClick={fn} />)}
      </motion.div>
    </nav>
  );
}
