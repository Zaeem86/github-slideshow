import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CreditCard, Download, LogOut, Search, Sparkles, TrendingDown, UserPlus, X, Zap } from 'lucide-react';
import { COHORTS, COUNTRIES, CUSTOMERS, DAILY, FUNNEL, INVOICES, MRR, PLANS, SERVICES, UPTIME, ago, compact, usd } from './data.js';
import { AreaChart, Funnel, Heatmap, LiveBars, Ring, UptimeStrip, statusOf } from './charts.jsx';
import { Avatar, Counter, Delta, Segmented, Tile, Toggle, useToast } from './ui.jsx';

const money = (v, axis) => (axis ? '$' + compact(v) : usd(Math.round(v)));
const KIND = { upgrade: [Zap, 'var(--acc)'], signup: [UserPlus, 'var(--ink)'], paid: [CreditCard, 'var(--up)'], churn: [TrendingDown, 'var(--down)'] };

function EventRow({ e, wide }) {
  const [Icon, color] = KIND[e.kind];
  return (
    <motion.li layout initial={{ opacity: 0, x: -10, filter: 'blur(6px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }} exit={{ opacity: 0 }}
      transition={{ duration: 0.4 }} className="flex items-center gap-3 py-2">
      <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--soft)]" style={{ color }}><Icon size={15} /></span>
      <p className="m-0 flex-1 truncate text-[13.5px]"><b className="font-semibold">{e.who}</b> <span className="text-dim">{e.text}</span></p>
      {wide && e.amount !== 0 && <span className={`mono text-[13px] ${e.amount < 0 ? 'text-down' : ''}`}>{e.amount < 0 ? '−' : '+'}{usd(Math.abs(e.amount))}</span>}
      <time className="whitespace-nowrap text-xs text-dim">{ago(e.at)}</time>
    </motion.li>
  );
}

/* ---------------- Home: the bento ---------------- */
export function Home({ live, events, expand, go }) {
  const mrr = MRR[MRR.length - 1].value, prev = MRR[MRR.length - 2].value;
  const goal = 60000;
  const h = new Date().getHours();
  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="m-0 mt-1 text-[clamp(28px,4vw,44px)] font-semibold leading-none tracking-[-0.03em]">
            Good {h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, Rae.
          </h1>
        </div>
        <p className="m-0 max-w-[420px] text-dim">
          MRR is up <b className="text-ink">{(((mrr - prev) / prev) * 100).toFixed(1)}%</b> this month.
          Webhooks are slower than usual; <button className="font-semibold text-oacc underline-offset-2 hover:underline" onClick={() => go('activity')}>see activity</button>.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 xl:auto-rows-[minmax(150px,auto)]">
        <Tile id="mrr" title="Monthly recurring revenue" onExpand={() => expand('mrr')} className="sm:col-span-2 xl:row-span-2">
          <div className="flex flex-wrap items-baseline gap-3">
            <Counter value={mrr} format={v => usd(Math.round(v))} className="text-[clamp(34px,4.6vw,52px)] font-medium tracking-tight" />
            <Delta value={+(((mrr - prev) / prev) * 100).toFixed(1)} />
          </div>
          <p className="m-0 text-[13px] text-dim">vs {usd(prev)} last month · {usd(mrr * 12)} run rate</p>
          <div className="mt-auto pt-4"><AreaChart data={MRR} format={money} height={300} label="MRR over the last 12 months" every={2} /></div>
        </Tile>

        <Tile title="Active right now" delay={0.05}
          action={<span className="relative flex h-2.5 w-2.5"><span className="ping absolute inset-0 rounded-full bg-[var(--up)]" /><span className="relative h-2.5 w-2.5 rounded-full bg-[var(--up)]" /></span>}>
          <Counter value={live.now} className="text-4xl font-medium tracking-tight" />
          <p className="m-0 mb-3 text-[13px] text-dim">people using the app · last 24 min</p>
          <div className="mt-auto"><LiveBars values={live.bars} /></div>
        </Tile>

        <Tile title="Q4 target" delay={0.1}>
          <div className="flex flex-1 items-center gap-4">
            <Ring pct={Math.round((mrr / goal) * 100)} size={104}>
              <b className="mono text-xl font-medium">{Math.round((mrr / goal) * 100)}%</b>
            </Ring>
            <div className="text-[13px]">
              <p className="m-0 text-dim">Goal</p><b className="mono font-medium">{usd(goal)}</b>
              <p className="m-0 mt-2 text-dim">To go</p><b className="mono font-medium">{usd(Math.max(0, goal - mrr))}</b>
            </div>
          </div>
        </Tile>

        <Tile title="Live activity" delay={0.15} className="sm:col-span-2"
          action={<button className="text-xs font-semibold text-oacc hover:underline" onClick={() => go('activity')}>All activity</button>}>
          <ul className="m-0 list-none divide-y divide-[var(--line)] p-0">
            <AnimatePresence initial={false}>{events.slice(0, 4).map(e => <EventRow key={e.key} e={e} />)}</AnimatePresence>
          </ul>
        </Tile>

        <Tile id="funnel" title="Signup funnel · 30 days" onExpand={() => expand('funnel')} delay={0.2}>
          <Funnel steps={FUNNEL} />
          <p className="m-0 mt-3 text-[12.5px] text-dim">{((FUNNEL[3][1] / FUNNEL[0][1]) * 100).toFixed(2)}% of visitors end up paying</p>
        </Tile>

        <Tile id="cohort" title="Retention by signup week" onExpand={() => expand('cohort')} delay={0.25}>
          <Heatmap rows={COHORTS.slice(2)} compactMode />
        </Tile>

        <Tile title="Revenue by plan" delay={0.3}>
          {PLANS.map(p => {
            const v = p.price * p.subs, total = PLANS.reduce((a, q) => a + q.price * q.subs, 0);
            return (
              <div key={p.name} className="mb-2.5 last:mb-0">
                <div className="mb-1 flex justify-between text-[13px]"><span>{p.name} <span className="text-dim">· {p.subs.toLocaleString()}</span></span><span className="mono">{usd(v)}</span></div>
                <div className="h-2 rounded-full bg-[var(--soft)]">
                  <motion.div className="h-full rounded-full bg-[var(--acc)]" initial={{ width: 0 }} animate={{ width: `${(v / total) * 100}%` }} transition={{ duration: 0.9 }} />
                </div>
              </div>
            );
          })}
        </Tile>

        <Tile title="Top countries" delay={0.35}>
          {COUNTRIES.slice(0, 5).map(([n, code, pct]) => (
            <div key={code} className="mb-2 flex items-center gap-2.5 text-[13px] last:mb-0">
              <span className="code w-6 text-dim">{code}</span><span className="flex-1 truncate">{n}</span><span className="mono">{pct}%</span>
            </div>
          ))}
        </Tile>

        <Tile title="System status" delay={0.4} className="sm:col-span-2">
          <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {SERVICES.map(s => {
              const [c, word] = statusOf(s.status);
              return (
                <div key={s.name} className="rounded-xl bg-[var(--soft)] px-3 py-2">
                  <p className="m-0 flex items-center gap-1.5 text-[13px] font-semibold"><i className="h-2 w-2 rounded-full" style={{ background: c }} />{s.name}</p>
                  <p className="m-0 text-xs text-dim">{word} · <span className="mono">{s.ms} ms</span></p>
                </div>
              );
            })}
          </div>
          <UptimeStrip days={UPTIME} />
        </Tile>
      </div>
    </>
  );
}

/* the content shown when a tile is expanded */
export function Expanded({ id }) {
  if (id === 'mrr') return (
    <>
      <AreaChart data={MRR} format={money} height={320} label="MRR over the last 12 months" />
      <table className="otbl mt-4"><thead><tr><th>Month</th><th className="num">MRR</th><th className="num">Change</th></tr></thead>
        <tbody>{MRR.slice().reverse().slice(0, 6).map((m, i, a) => (
          <tr key={m.full}><td>{m.full}</td><td className="num mono">{usd(m.value)}</td>
            <td className="num">{a[i + 1] ? <Delta value={+(((m.value - a[i + 1].value) / a[i + 1].value) * 100).toFixed(1)} /> : '—'}</td></tr>
        ))}</tbody></table>
    </>
  );
  if (id === 'funnel') return (
    <>
      <Funnel steps={FUNNEL} />
      <table className="otbl mt-5"><thead><tr><th>Step</th><th className="num">People</th><th className="num">From previous</th><th className="num">From start</th></tr></thead>
        <tbody>{FUNNEL.map(([n, v], i) => (
          <tr key={n}><td>{n}</td><td className="num mono">{v.toLocaleString()}</td>
            <td className="num mono">{i ? ((v / FUNNEL[i - 1][1]) * 100).toFixed(1) + '%' : '—'}</td>
            <td className="num mono">{((v / FUNNEL[0][1]) * 100).toFixed(2)}%</td></tr>
        ))}</tbody></table>
    </>
  );
  return (
    <>
      <p className="m-0 mb-3 text-[13px] text-dim">Share of each week's signups still active. Darker = more retained. Hover a cell for details.</p>
      <Heatmap rows={COHORTS} />
    </>
  );
}

/* ---------------- Revenue ---------------- */
export function Revenue() {
  const toast = useToast();
  const [range, setRange] = useState(30);
  const data = DAILY.slice(-range);
  const total = data.reduce((a, d) => a + d.value, 0);
  const before = DAILY.slice(-range * 2, -range);
  const change = before.length === range ? +(((total - before.reduce((a, d) => a + d.value, 0)) / before.reduce((a, d) => a + d.value, 0)) * 100).toFixed(1) : null;
  return (
    <>
      <Head title="Revenue" sub="Payments collected, refunds and invoices.">
        <Segmented label="Range" value={range} onChange={setRange} options={[[7, '7d'], [30, '30d'], [90, '90d']]} />
        <button className="obtn" onClick={() => toast('Export started: revenue.csv')}><Download size={15} />Export</button>
      </Head>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
        <Tile title={`Collected · last ${range} days`}>
          <div className="flex items-baseline gap-3">
            <Counter value={total} format={v => usd(Math.round(v))} className="text-4xl font-medium tracking-tight" />
            {change !== null && <Delta value={change} />}
          </div>
          <div className="mt-4"><AreaChart data={data} format={money} height={260} label={`Daily revenue, last ${range} days`} every={range === 7 ? 1 : range === 30 ? 6 : 15} /></div>
        </Tile>
        <div className="grid gap-3">
          {[['Net revenue', usd(Math.round(total * 0.962)), 4.1], ['Refunds', usd(Math.round(total * 0.012)), -18], ['Failed payments', '7', 2]].map(([t, v, d], i) => (
            <Tile key={t} title={t} delay={i * 0.05}><div className="flex items-baseline gap-2.5"><span className="mono text-2xl font-medium">{v}</span><Delta value={d} /></div></Tile>
          ))}
        </div>
      </div>
      <Tile title="Recent invoices" className="mt-3 !p-2 sm:!p-3">
        <table className="otbl stack">
          <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Status</th><th className="num">Amount</th></tr></thead>
          <tbody>{INVOICES.map(v => (
            <tr key={v.id}>
              <td className="code text-dim">{v.id}</td>
              <td data-wide><div className="flex items-center gap-2.5"><Avatar name={v.who} size={28} /><span>{v.who}<small className="block text-dim">{v.company}</small></span></div></td>
              <td>{v.date}</td>
              <td><StatusChip s={v.status} /></td>
              <td className="num mono">{usd(v.amount, 2)}</td>
            </tr>
          ))}</tbody>
        </table>
      </Tile>
    </>
  );
}

function StatusChip({ s }) {
  const map = { Paid: 'chip-up', Active: 'chip-up', Failed: 'chip-down', 'Past due': 'chip-down' };
  return <span className={`chip ${map[s] || ''}`}>{s}</span>;
}

function Head({ title, sub, children }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="m-0 text-[clamp(28px,4vw,40px)] font-semibold leading-none tracking-[-0.03em]">{title}</h1>
        <p className="m-0 mt-1.5 text-dim">{sub}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/* ---------------- Customers, with a slide-over ---------------- */
export function Customers() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState('All');
  const [open, setOpen] = useState(null);
  const list = CUSTOMERS.filter(c => (plan === 'All' || c.plan === plan) && `${c.name} ${c.company}`.toLowerCase().includes(q.toLowerCase()));
  const sel = CUSTOMERS.find(c => c.id === open);
  useEffect(() => {
    if (!open) return;
    const k = e => e.key === 'Escape' && setOpen(null);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);
  return (
    <>
      <Head title="Customers" sub={`${CUSTOMERS.length} accounts · ${usd(CUSTOMERS.reduce((a, c) => a + c.mrr, 0))} MRR`}>
        <label className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-dim" aria-hidden="true" />
          <input className="ofield w-[220px] pl-9" placeholder="Search customers" aria-label="Search customers" value={q} onChange={e => setQ(e.target.value)} />
        </label>
        <Segmented label="Plan" value={plan} onChange={setPlan} options={['All', 'Starter', 'Pro', 'Team'].map(p => [p, p])} />
      </Head>
      <Tile className="!p-2 sm:!p-3">
        {list.length ? (
          <table className="otbl stack">
            <thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th className="num">Health</th><th className="num">MRR</th></tr></thead>
            <tbody>{list.map(c => (
              <motion.tr layout key={c.id} className="click" onClick={() => setOpen(c.id)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && setOpen(c.id)}>
                <td data-wide><div className="flex items-center gap-2.5"><Avatar name={c.name} /><span><b className="font-semibold">{c.name}</b><small className="block text-dim">{c.company} · {c.country}</small></span></div></td>
                <td>{c.plan}{c.seats > 1 && <span className="text-dim"> × {c.seats}</span>}</td>
                <td><StatusChip s={c.status} /></td>
                <td className="num"><HealthBar v={c.health} /></td>
                <td className="num mono">{usd(c.mrr)}</td>
              </motion.tr>
            ))}</tbody>
          </table>
        ) : <p className="py-10 text-center text-dim">No one matches.</p>}
      </Tile>

      {createPortal(<AnimatePresence>
        {sel && (
          <>
            <motion.div className="fixed inset-0 z-50 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(null)} />
            <motion.aside role="dialog" aria-modal="true" aria-label={sel.name}
              initial={{ x: '105%' }} animate={{ x: 0 }} exit={{ x: '105%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}
              className="tile fixed bottom-3 right-3 top-3 z-50 w-[min(400px,calc(100vw-24px))] overflow-y-auto p-6">
              <button className="obtn absolute right-4 top-4 !h-8 !w-8 !p-0 justify-center" onClick={() => setOpen(null)} aria-label="Close" autoFocus><X size={16} /></button>
              <Avatar name={sel.name} size={56} />
              <h2 className="mb-0 mt-3 text-2xl font-semibold tracking-tight">{sel.name}</h2>
              <p className="m-0 text-dim">{sel.company} · customer for {sel.since} months</p>
              <div className="my-5 grid grid-cols-2 gap-2">
                {[['Plan', `${sel.plan}${sel.seats > 1 ? ` × ${sel.seats}` : ''}`], ['MRR', usd(sel.mrr)], ['Lifetime value', usd(sel.mrr * sel.since)], ['Status', sel.status]].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-[var(--soft)] px-3 py-2.5"><p className="eyebrow">{k}</p><b className="mono font-medium">{v}</b></div>
                ))}
              </div>
              <p className="eyebrow mb-1.5">Health score</p>
              <div className="flex items-center gap-3"><HealthBar v={sel.health} wide /><b className="mono font-medium">{sel.health}</b></div>
              <p className="m-0 mt-1.5 text-[12.5px] text-dim">{sel.health > 70 ? 'Uses the app daily. Good fit for an upsell.' : sel.health > 50 ? 'Steady use, a few quiet weeks.' : 'Usage is dropping. Reach out this week.'}</p>
              <div className="mt-6 flex flex-wrap gap-2">
                <button className="obtn obtn-pri" onClick={() => toast(`Email draft to ${sel.name.split(' ')[0]} opened`)}><Sparkles size={15} />Write email</button>
                <button className="obtn" onClick={() => toast('Opened in billing (demo)')}><CreditCard size={15} />Billing</button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>, document.body)}
    </>
  );
}

function HealthBar({ v, wide }) {
  const c = v > 70 ? 'var(--up)' : v > 50 ? 'var(--warn)' : 'var(--down)';
  return (
    <span className={`inline-flex items-center gap-2 ${wide ? 'flex-1' : ''}`} title={`Health ${v} of 100`}>
      <span className={`h-1.5 overflow-hidden rounded-full bg-[var(--soft)] ${wide ? 'flex-1' : 'w-16'}`}><i className="block h-full rounded-full" style={{ width: `${v}%`, background: c }} /></span>
      {!wide && <span className="mono w-6 text-xs text-dim">{v}</span>}
    </span>
  );
}

/* ---------------- Activity ---------------- */
export function Activity({ events, live, setLive }) {
  const [kind, setKind] = useState('all');
  const list = events.filter(e => kind === 'all' || e.kind === kind);
  const counts = useMemo(() => Object.fromEntries(['upgrade', 'signup', 'paid', 'churn'].map(k => [k, events.filter(e => e.kind === k).length])), [events]);
  return (
    <>
      <Head title="Activity" sub="Everything happening in your app, as it happens.">
        <span className="flex items-center gap-2 text-[13px] font-semibold">{live ? 'Live' : 'Paused'}<Toggle checked={live} onChange={setLive} label="Live updates" /></span>
      </Head>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Tile title={`${list.length} events`} action={<Segmented label="Event type" value={kind} onChange={setKind}
          options={[['all', 'All'], ['signup', 'Signups'], ['upgrade', 'Upgrades'], ['paid', 'Payments'], ['churn', 'Churn']]} />}>
          <ul className="m-0 list-none divide-y divide-[var(--line)] p-0">
            <AnimatePresence initial={false}>{list.slice(0, 14).map(e => <EventRow key={e.key} e={e} wide />)}</AnimatePresence>
          </ul>
        </Tile>
        <div className="grid content-start gap-3">
          {[['signup', 'Signups today'], ['upgrade', 'Upgrades today'], ['paid', 'Payments today'], ['churn', 'Cancellations']].map(([k, t]) => {
            const [Icon, color] = KIND[k];
            return (
              <Tile key={k} className="!flex-row items-center gap-3 !p-4">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--soft)]" style={{ color }}><Icon size={18} /></span>
                <div><p className="eyebrow">{t}</p><Counter value={counts[k]} className="text-2xl font-medium" /></div>
              </Tile>
            );
          })}
        </div>
      </div>
    </>
  );
}

/* ---------------- Settings ---------------- */
export function SettingsView({ light, setLight }) {
  const toast = useToast();
  const [s, set] = useState({ digest: true, alerts: true, churn: true, beta: false });
  const row = (k, t, d) => (
    <div key={k} className="flex items-center justify-between gap-4 border-b border-[var(--line)] py-3.5 last:border-0">
      <span><b className="font-semibold">{t}</b><small className="block text-dim">{d}</small></span>
      <Toggle checked={s[k]} onChange={v => set(o => ({ ...o, [k]: v }))} label={t} />
    </div>
  );
  return (
    <>
      <Head title="Settings" sub="Workspace, alerts and look." />
      <div className="grid gap-3 lg:grid-cols-2">
        <Tile title="Appearance">
          <div className="flex items-center justify-between gap-4 py-2">
            <span><b className="font-semibold">Theme</b><small className="block text-dim">Dark suits a wall screen; light suits print.</small></span>
            <Segmented label="Theme" value={light ? 'light' : 'dark'} onChange={v => setLight(v === 'light')} options={[['dark', 'Dark'], ['light', 'Light']]} />
          </div>
        </Tile>
        <Tile title="Notifications">
          {row('digest', 'Daily digest', 'A summary email at 8:00')}
          {row('alerts', 'Incident alerts', 'When a service is degraded')}
          {row('churn', 'Churn risk', 'When a big account goes quiet')}
          {row('beta', 'Beta features', 'Try things before everyone else')}
        </Tile>
      </div>
      <div className="mt-3 flex gap-2">
        <button className="obtn obtn-pri" onClick={() => toast('Settings saved')}>Save</button>
        <button className="obtn" onClick={() => toast('Signed out (demo)')}><LogOut size={15} />Sign out</button>
      </div>
    </>
  );
}
