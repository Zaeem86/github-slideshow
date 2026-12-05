import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { compact, niceScale } from './data.js';

// width of an element, kept current with ResizeObserver
export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/* One series over time: area + 2px line, crosshair and tooltip on hover. */
export function AreaChart({ data, format, height = 220, label, axis = true, every = 1 }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const gid = useId().replace(/:/g, '');
  const pad = { l: axis ? 44 : 4, r: 8, t: 12, b: axis ? 24 : 4 };
  const max = Math.max(...data.map(d => d.value));
  const { step, top } = niceScale(max);
  const iw = Math.max(0, w - pad.l - pad.r), ih = height - pad.t - pad.b;
  const x = i => pad.l + (data.length > 1 ? (i / (data.length - 1)) * iw : 0);
  const y = v => pad.t + ih - (v / top) * ih;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join('');
  const area = `${line}L${x(data.length - 1)},${pad.t + ih}L${x(0)},${pad.t + ih}Z`;
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - pad.l) / iw) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return (
    <div ref={ref} className="chart relative" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)} className="touch-pan-y">
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--acc)" stopOpacity=".32" />
              <stop offset="1" stopColor="var(--acc)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {axis && ticks.map(v => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={pad.l - 8} y={y(v) + 4} textAnchor="end">{format(v, true)}</text>
            </g>
          ))}
          {axis && data.map((d, i) => {
            const last = i === data.length - 1;
            if (!last && (i % every || data.length - 1 - i < every * 0.6)) return null;
            return <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : last ? 'end' : 'middle'}>{d.label}</text>;
          })}
          <motion.path d={area} fill={`url(#${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} />
          <motion.path d={line} fill="none" stroke="var(--acc)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.4, 0, 0.2, 1] }} />
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--dim)" strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(data[hover].value)} r="5" fill="var(--acc)" stroke="var(--tile)" strokeWidth="2" />
            </g>
          )}
        </svg>
      )}
      {hover !== null && (
        <div className="tip" style={{ left: Math.min(Math.max(x(hover), 60), w - 60), top: y(data[hover].value) }}>
          <span className="font-normal opacity-70">{data[hover].full || data[hover].label}</span> {format(data[hover].value)}
        </div>
      )}
    </div>
  );
}

/* Retention cohorts: one hue, light → dark by share retained. */
export function Heatmap({ rows, compactMode }) {
  const [hover, setHover] = useState(null);
  const cols = rows[0].cells.length;
  return (
    <div className="relative">
      <div className="grid gap-[3px] text-[11px]" style={{ gridTemplateColumns: `${compactMode ? 44 : 64}px repeat(${cols}, minmax(0, 1fr))` }}
        role="table" aria-label="Weekly retention by signup week">
        <span />
        {Array.from({ length: cols }, (_, c) => <span key={c} className="pb-1 text-center text-dim" role="columnheader">W{c}</span>)}
        {rows.map((r, ri) => (
          <div key={r.label} className="contents" role="row">
            <span className="self-center whitespace-nowrap text-dim" role="rowheader">{r.label}</span>
            {Array.from({ length: cols }, (_, c) => {
              const v = r.cells[c];
              if (v === undefined) return <span key={c} />;
              return (
                <span key={c} role="cell" aria-label={`${r.label}, week ${c}: ${v}%`}
                  onPointerEnter={() => setHover({ ri, c, v, label: r.label })} onPointerLeave={() => setHover(null)}
                  className="grid aspect-[1.6] place-items-center rounded-[5px] font-medium"
                  style={{ background: `color-mix(in srgb, var(--acc) ${Math.round(8 + v * 0.88)}%, var(--tile2))`, color: v > 55 ? 'var(--acc-ink)' : 'var(--ink)' }}>
                  {compactMode ? '' : v}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      {hover && (
        <p className="m-0 mt-2 text-xs text-dim" aria-live="polite">
          Signed up week of <b className="text-ink">{hover.label}</b> · <b className="text-ink">{hover.v}%</b> still active after {hover.c} week{hover.c === 1 ? '' : 's'}
        </p>
      )}
    </div>
  );
}

/* Signup funnel as horizontal bars; one hue, step-to-step conversion beside each. */
export function Funnel({ steps }) {
  const first = steps[0][1];
  return (
    <div className="grid gap-2.5">
      {steps.map(([name, n], i) => {
        const pct = (n / first) * 100, conv = i ? Math.round((n / steps[i - 1][1]) * 1000) / 10 : null;
        return (
          <div key={name} className="group">
            <div className="mb-1 flex justify-between text-[13px]">
              <span>{name}</span>
              <span className="mono text-dim">{compact(n)}{conv !== null && <span className="ml-2 text-ink">{conv}%</span>}</span>
            </div>
            <div className="h-2.5 rounded-full bg-[var(--soft)]">
              <motion.div className="h-full rounded-full" style={{ background: `color-mix(in srgb, var(--acc) ${100 - i * 18}%, var(--tile2))` }}
                initial={{ width: 0 }} animate={{ width: `${Math.max(pct, 1.5)}%` }} transition={{ duration: 0.9, delay: i * 0.1, ease: [0.2, 0.8, 0.2, 1] }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* Live bars: users active each minute, newest on the right. */
export function LiveBars({ values }) {
  const max = Math.max(...values, 1);
  return (
    <div className="flex h-14 items-end gap-[3px]" role="img" aria-label={`Active users per minute, last ${values.length} minutes`}>
      {values.map((v, i) => (
        <motion.span key={i} className="flex-1 rounded-t-[3px]" layout
          style={{ background: i === values.length - 1 ? 'var(--acc)' : 'color-mix(in srgb, var(--acc) 38%, var(--tile2))' }}
          animate={{ height: `${(v / max) * 100}%` }} transition={{ type: 'spring', stiffness: 240, damping: 26 }} />
      ))}
    </div>
  );
}

export function Ring({ pct, size = 120, stroke = 10, children }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--soft)" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--acc)" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct / 100) }} transition={{ duration: 1.2, ease: [0.2, 0.8, 0.2, 1] }} />
      </svg>
      <div className="absolute text-center">{children}</div>
    </div>
  );
}

const STATUS = { good: ['var(--up)', 'Operational'], warn: ['var(--warn)', 'Degraded'], bad: ['var(--down)', 'Outage'] };
export const statusOf = s => STATUS[s];

/* 60-day uptime strip; status colour plus a text label on hover/focus. */
export function UptimeStrip({ days }) {
  const [hover, setHover] = useState(null);
  return (
    <div>
      <div className="flex h-7 gap-[2px]" role="img" aria-label={`Uptime, last ${days.length} days: ${days.filter(d => d !== 'good').length} days with incidents`}>
        {days.map((d, i) => (
          <span key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
            className="flex-1 rounded-[2px] transition-transform hover:scale-y-110"
            style={{ background: STATUS[d][0], opacity: d === 'good' ? 0.75 : 1 }} />
        ))}
      </div>
      <p className="m-0 mt-1.5 flex justify-between text-[11.5px] text-dim">
        <span>{days.length} days ago</span>
        <span className="text-ink">{hover !== null ? `${days.length - 1 - hover === 0 ? 'Today' : `${days.length - 1 - hover} d ago`} · ${STATUS[days[hover]][1]}` : ''}</span>
        <span>Today</span>
      </p>
    </div>
  );
}
