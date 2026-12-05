import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { initials } from '../data.js';
import { useStore } from '../store.jsx';

export function Pill({ value }) {
  const up = value >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`pill ${up ? 'pill-up' : 'pill-down'}`}>
      <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
      {Math.abs(value)}%
    </span>
  );
}

// The glass card from the video: lifts 5px on hover.
export function Card({ className = '', lift = false, children, ...rest }) {
  return (
    <motion.div
      whileHover={lift ? { y: -5 } : undefined}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className={`glass-card rounded-[20px] p-[18px] ${className}`}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function StatsCard({ title, value, change, icon: Icon }) {
  return (
    <motion.div whileHover={{ y: -5 }} className="glass-card rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="lab">{title}</p>
          <h2 className="mt-1 whitespace-nowrap text-xl font-extrabold">{value}</h2>
        </div>
        {Icon && (
          <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-[rgba(59,108,255,.14)] text-acc">
            <Icon size={18} aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="mt-2"><Pill value={change} /></div>
    </motion.div>
  );
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, light = false }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`sw ${light ? 'sw-light' : ''}`} />
  );
}

export function Avatar({ name, size = 32 }) {
  return (
    <span className="grid flex-none place-items-center rounded-full bg-gradient-to-br from-[#ffd7b5] to-[#ffad7a] font-extrabold text-[#5a2a10]"
      style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials(name)}
    </span>
  );
}

export function Who({ name, sub }) {
  return (
    <div className="flex items-center gap-2.5">
      <Avatar name={name} />
      <span>{name}{sub && <small className="block text-xs text-dim">{sub}</small>}</span>
    </div>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="mb-[18px] flex flex-wrap items-end justify-between gap-3.5">
      <div>
        <h1 className="m-0 mb-1 mt-1.5 text-balance text-[clamp(28px,3.2vw,36px)] font-extrabold leading-[1.08] tracking-tight">{title}</h1>
        {sub && <p className="m-0 text-dim">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
    </div>
  );
}

const STATUS_TAG = { 'To ship': 'tag-blue', Shipped: 'tag-green', Unpaid: 'tag-amber', Refunded: 'tag-red' };
export const StatusTag = ({ status }) => <span className={`tag ${STATUS_TAG[status]}`}>{status}</span>;

export function Stars({ n }) {
  return (
    <span className="whitespace-nowrap tracking-[1px] text-[#f5b020]" aria-label={`${n} out of 5 stars`}>
      {'★'.repeat(n)}<span className="opacity-25">{'★'.repeat(5 - n)}</span>
    </span>
  );
}

export function Toast() {
  const { toastMsg } = useStore();
  return (
    <div role="status" aria-live="polite"
      className={`pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-[#0f1a3d] px-[18px] py-3 text-sm font-bold text-white shadow-2xl transition-all duration-300 ${toastMsg ? 'opacity-100' : 'translate-y-5 opacity-0'}`}>
      {toastMsg}
    </div>
  );
}
