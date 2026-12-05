import { useLayoutEffect, useRef, useState } from 'react';
import { money, niceScale } from '../data.js';

// Measure a box so charts are drawn at real pixel size.
function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

const short = v => '$' + (v >= 1000 ? `${v / 1000}k` : v);

export function BarChart({ cur, prev, labels, unit = '$', label, height = 250 }) {
  const [ref, { w: W, h: H }] = useSize();
  const n = cur.length;
  const full = v => (unit === '$' ? money(v) : v.toLocaleString());
  let body = null;
  if (W > 0) {
    const small = W < 520, pl = small ? 6 : 42, pr = 8, pt = 26, pb = 22, iw = W - pl - pr, ih = H - pt - pb;
    const { step, top } = niceScale(Math.max(...cur, ...prev) * 1.12);
    const y = v => pt + ih - (v / top) * ih, gw = iw / n, bw = Math.max(1.5, gw * (n > 40 ? 0.3 : 0.34));
    const avg = cur.reduce((a, b) => a + b, 0) / n, best = cur.indexOf(Math.max(...cur));
    const ticks = [];
    for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
    const every = Math.max(1, Math.round(n / (small ? 4 : 8)));
    const ya = y(avg), bx = Math.min(Math.max(pl + gw * best + gw * 0.14 + bw, pl + 44), W - pr - 44), by = y(cur[best]) - 8;
    body = (
      <>
        <defs>
          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d8dff" /><stop offset="1" stopColor="#3b6cff" /></linearGradient>
        </defs>
        {ticks.map(v => (
          <g key={v}>
            <line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            {!small && <text x={pl - 8} y={y(v) + 4} textAnchor="end">{unit === '$' ? short(v) : v}</text>}
          </g>
        ))}
        {cur.map((v, i) => {
          const gx = pl + gw * i + gw * 0.14, r = Math.min(3, bw / 2);
          return (
            <g key={i}>
              <rect x={gx} y={y(prev[i])} width={bw} height={pt + ih - y(prev[i])} rx={r} fill="var(--prevbar)" />
              <rect x={gx + bw + 1} y={y(v)} width={bw} height={pt + ih - y(v)} rx={r} fill="url(#barGrad)" opacity={i === best ? 1 : 0.9} />
            </g>
          );
        })}
        {labels.map((t, i) => (i % every === 0 ? <text key={i} x={pl + gw * i + gw / 2} y={H - 4} textAnchor="middle">{t}</text> : null))}
        <line x1={pl} x2={W - pr} y1={ya} y2={ya} stroke="#3b6cff" strokeDasharray="4 4" strokeWidth="1.5" />
        <rect x={W - pr - 78} y={ya - 20} width="74" height="18" rx="9" fill="#3b6cff" />
        <text x={W - pr - 41} y={ya - 7} textAnchor="middle" style={{ fill: '#fff' }}>avg {full(Math.round(avg))}</text>
        <rect x={bx - 44} y={by - 18} width="88" height="18" rx="9" fill="var(--ink)" />
        <text x={bx} y={by - 5} textAnchor="middle" style={{ fill: 'var(--inv)' }}>Best · {full(cur[best])}</text>
      </>
    );
  }
  return (
    <div ref={ref} className="relative mt-2" style={{ height }}>
      <svg className="chart absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={label}>{body}</svg>
    </div>
  );
}

export function LineChart({ values, labels, label, height = 260 }) {
  const [ref, { w: W, h: H }] = useSize();
  const [hover, setHover] = useState(null);
  let pts = [], body = null;
  if (W > 0) {
    const small = W < 520, pl = small ? 6 : 44, pr = 10, pt = 14, pb = 22, iw = W - pl - pr, ih = H - pt - pb;
    const { step, top } = niceScale(Math.max(...values) * 1.12);
    const x = i => pl + (iw * i) / (values.length - 1), y = v => pt + ih - (v / top) * ih;
    pts = values.map((v, i) => [x(i), y(v)]);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
    const ticks = [];
    for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
    const every = Math.round(values.length / (small ? 3 : 6));
    body = (
      <>
        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b6cff" stopOpacity=".35" /><stop offset="1" stopColor="#3b6cff" stopOpacity="0" /></linearGradient>
        </defs>
        {ticks.map(v => (
          <g key={v}>
            <line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            {!small && <text x={pl - 8} y={y(v) + 4} textAnchor="end">{short(v)}</text>}
          </g>
        ))}
        {labels.map((t, i) => (i % every === 0 ? <text key={i} x={x(i)} y={H - 4} textAnchor="middle">{t}</text> : null))}
        <path d={`${d} L${x(values.length - 1)} ${pt + ih} L${pl} ${pt + ih}Z`} fill="url(#areaGrad)" />
        <path d={d} fill="none" stroke="#3b6cff" strokeWidth="2.5" strokeLinejoin="round" />
        {hover !== null && (
          <>
            <line x1={pts[hover][0]} x2={pts[hover][0]} y1={pt} y2={pt + ih} stroke="#3b6cff" strokeDasharray="3 3" />
            <circle cx={pts[hover][0]} cy={pts[hover][1]} r="5" fill="#fff" stroke="#3b6cff" strokeWidth="3" />
          </>
        )}
      </>
    );
  }
  const onMove = e => {
    if (!pts.length) return;
    const mx = e.clientX - ref.current.getBoundingClientRect().left;
    let i = 0;
    pts.forEach((p, k) => { if (Math.abs(p[0] - mx) < Math.abs(pts[i][0] - mx)) i = k; });
    setHover(i);
  };
  return (
    <div ref={ref} className="relative mt-2" style={{ height }} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <svg className="chart absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={label}>{body}</svg>
      {hover !== null && pts[hover] && (
        <div className="pointer-events-none absolute -translate-x-1/2 -translate-y-[120%] whitespace-nowrap rounded-[10px] bg-[#0f1a3d] px-2.5 py-1.5 text-xs font-bold text-white"
          style={{ left: pts[hover][0], top: pts[hover][1] }}>
          {labels[hover]} · {money(values[hover])}
        </div>
      )}
    </div>
  );
}

export function Sparkline({ values, color = '#3b6cff' }) {
  const max = Math.max(...values), min = Math.min(...values);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((v - min) / (max - min || 1)) * 24).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-1.5 h-[34px] w-full" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Ring({ pct }) {
  const r = 40, C = 2 * Math.PI * r, color = pct >= 100 ? 'var(--up)' : pct >= 75 ? '#3b6cff' : '#f0a020';
  return (
    <svg viewBox="0 0 100 100" className="h-24 w-24 flex-none" role="img" aria-label={`${pct}% of goal`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--soft)" strokeWidth="10" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${(C * pct) / 100} ${C}`} transform="rotate(-90 50 50)" />
      <text x="50" y="56" textAnchor="middle" style={{ font: '800 18px "Plus Jakarta Sans", sans-serif', fill: 'var(--ink)' }}>{pct}%</text>
    </svg>
  );
}
