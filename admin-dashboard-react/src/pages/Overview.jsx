import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, DollarSign, Eye, MessageSquare, Package, Percent, Plus, RotateCcw, Settings, ShoppingBag, Star, Ticket, Truck } from 'lucide-react';
import { dayLabel, money, series } from '../data.js';
import { useStore } from '../store.jsx';
import { BarChart } from '../components/charts.jsx';
import { Card, Pill, Segmented, StatsCard, Switch } from '../components/ui.jsx';

export default function Overview({ go }) {
  const { counts, today, live, setLive, feed, toast } = useStore();
  const [range, setRange] = useState(30);
  const [metric, setMetric] = useState('rev');

  // revenue (or orders) for this period and the one before
  const { cur, prev } = useMemo(() => {
    const s = series(range, today.amount), k = metric === 'rev' ? 1 : 1 / 34;
    return { cur: s.cur.map(v => Math.round(v * k)), prev: s.prev.map(v => Math.round(v * k)) };
  }, [range, metric, today.amount]);
  const total = cur.reduce((a, b) => a + b, 0), before = prev.reduce((a, b) => a + b, 0);
  const change = Math.round(((total - before) / before) * 100);
  const f = v => (metric === 'rev' ? money(v) : v.toLocaleString());
  const labels = cur.map((_, i) => (i === range - 1 ? 'Today' : dayLabel(range - 1 - i)));

  const now = new Date(), h = now.getHours();
  const greet = h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  const actions = [
    ['orders', Truck, 'Ship orders', `${counts.orders} waiting`],
    [null, Plus, 'Add a product', 'Starts as a draft'],
    ['coupons', Ticket, 'Create a coupon', '3 running'],
    ['reviews', Star, 'Check reviews', `${counts.reviews} need a reply`],
    ['support', MessageSquare, 'Answer tickets', `${counts.support} open`],
    ['calendar', CalendarDays, 'Plan the week', 'Launches and campaigns']
  ];

  return (
    <>
      <div className="mb-[18px] flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <p className="m-0 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs font-bold text-dim">
            {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            <span className="inline-flex items-center gap-1.5 text-up"><i className="h-[7px] w-[7px] rounded-full bg-current" />Store open</span>
          </p>
          <h1 className="mb-1 mt-1.5 text-[clamp(28px,3.2vw,36px)] font-extrabold leading-[1.08] tracking-tight">
            Good {greet}, <span className="text-acc">Sam</span>
          </h1>
          <p className="m-0 text-dim">
            <b className="text-acc">{counts.orders} orders</b> waiting to ship, <b className="text-acc">{counts.support} tickets</b> need a reply
            and <b className="text-acc">{counts.products} products</b> are running low.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented label="Date range" value={range} onChange={setRange} options={[[7, '7 days'], [30, '30 days'], [90, '90 days']]} />
          <button className="btn" onClick={() => toast('Drag cards to rearrange (coming soon)')}><Settings size={18} />Customize</button>
        </div>
      </div>

      <div className="mb-[18px] grid grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))] gap-2.5">
        {actions.map(([to, Icon, title, sub]) => (
          <motion.button key={title} whileHover={{ y: -3 }} whileTap={{ scale: 0.98 }}
            onClick={() => (to ? go(to) : (go('products'), toast('New product draft started')))}
            className="glass-card flex items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left">
            <span className="grid h-[34px] w-[34px] flex-none place-items-center rounded-[10px] bg-[rgba(59,108,255,.14)] text-acc"><Icon size={18} /></span>
            <span><b className="block text-[13.5px]">{title}</b><small className="block text-xs text-dim">{sub}</small></span>
          </motion.button>
        ))}
      </div>

      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3.5">
            <div>
              <p className="lab">{metric === 'rev' ? 'Revenue' : 'Orders'} · last {range} days</p>
              <div className="big">{f(total)} <Pill value={change} /></div>
              <p className="m-0 text-[13px] text-dim">vs {f(before)} in the {range} days before</p>
            </div>
            <div className="grid justify-items-end gap-2.5">
              <Segmented label="Metric" value={metric} onChange={setMetric} options={[['rev', 'Revenue'], ['ord', 'Orders']]} />
              <div className="flex gap-3.5 text-xs font-semibold text-dim">
                <span><i className="mr-1.5 inline-block h-[9px] w-[9px] rounded-[3px] bg-acc" />This period</span>
                <span><i className="mr-1.5 inline-block h-[9px] w-[9px] rounded-[3px] bg-[var(--prevbar)]" />Period before</span>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <span className="mini">Best day <b>{f(Math.max(...cur))}</b></span>
            <span className="mini">Daily average <b>{f(Math.round(total / range))}</b></span>
            <span className="mini">Today so far <b>{f(cur[range - 1])}</b></span>
          </div>
          <BarChart cur={cur} prev={prev} labels={labels} unit={metric === 'rev' ? '$' : ''}
            label={`Bar chart of daily ${metric === 'rev' ? 'revenue' : 'orders'}, this period against the period before`} />
          <div className="mt-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(140px,100%),1fr))] gap-2.5">
            <StatsCard title="Average order" value="$77.36" change={-5.5} icon={DollarSign} />
            <StatsCard title="Conversion" value="2.32%" change={-4.3} icon={Percent} />
            <StatsCard title="Visitors" value="9,176" change={13.6} icon={Eye} />
            <StatsCard title="Refunded" value="$388" change={47.8} icon={RotateCcw} />
          </div>
        </Card>

        <section aria-label="Live orders"
          className="flex flex-col rounded-[20px] border border-white/10 bg-gradient-to-b from-[rgba(18,30,80,.92)] to-[rgba(12,20,58,.92)] p-[18px] text-[#e9eeff]">
          <div className="flex items-center justify-between">
            <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${live ? 'text-[#3ddc97]' : 'text-[#a5b0d6]'}`}>
              <i className={`h-2 w-2 rounded-full bg-current ${live ? 'pulse-dot' : ''}`} />{live ? 'Live' : 'Paused'}
            </span>
            <Switch checked={live} onChange={setLive} label="Live order feed" light />
          </div>
          <p className="lab mt-3.5 !text-[#a5b0d6]">Today so far</p>
          <div className="big">{money(today.amount)}</div>
          <p className="m-0 text-[13px] font-semibold text-[#a5b0d6]">{today.paid} paid orders · {today.owe} awaiting payment</p>
          <ul className="m-0 mt-3 grid list-none gap-1.5 p-0">
            <AnimatePresence initial={false}>
              {feed.map(o => (
                <motion.li key={o.key} layout
                  initial={{ opacity: 0, y: -12, backgroundColor: 'rgba(59,108,255,.45)' }}
                  animate={{ opacity: 1, y: 0, backgroundColor: 'rgba(255,255,255,.05)' }}
                  exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.5 }}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-[9px] text-[13px]">
                  <span className="grid h-[30px] w-[30px] flex-none place-items-center rounded-[9px] bg-white/[.08]">
                    {o.stock ? <Package size={16} /> : <ShoppingBag size={16} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block">{o.stock ? o.text : `#${o.id} · ${o.who}`}</b>
                    <small className="block truncate text-[#a5b0d6]">{o.prod} · {o.when}</small>
                  </div>
                  {o.total ? <em className="whitespace-nowrap font-extrabold not-italic">{money(o.total, 2)}</em> : null}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      </div>
    </>
  );
}
