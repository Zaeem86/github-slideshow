import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Copy, Plus } from 'lucide-react';
import { GOALS, PRODUCTS, dayLabel, money, rnd, series } from '../data.js';
import { useStore } from '../store.jsx';
import { LineChart, Ring, Sparkline } from '../components/charts.jsx';
import { Card, PageHead, Pill, Segmented, Stars, Switch, Who } from '../components/ui.jsx';

export function Analytics() {
  const { today, toast } = useStore();
  const [range, setRange] = useState('30');
  const sparks = useMemo(() => Array.from({ length: 5 }, () => Array.from({ length: 14 }, () => 40 + rnd() * 60)), []);
  const { cur } = useMemo(() => series(30, today.amount), [today.amount]);
  const kpis = [['Revenue', '$16,477', 27], ['Orders', '213', 12], ['Avg. order', '$77.36', -5.5], ['Conversion', '2.32%', -4.3], ['Returning', '94', 8]];
  const top = PRODUCTS.slice(0, 5).map((p, i) => [p.name, [4120, 3380, 2210, 1840, 1260][i]]);
  return (
    <>
      <PageHead title="Analytics" sub="Last 30 days compared with the 30 before.">
        <Segmented label="Date range" value={range} onChange={v => { setRange(v); toast(`Showing ${v} days (sample data)`); }}
          options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} />
      </PageHead>
      <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-3.5">
        {kpis.map(([t, v, d], i) => (
          <Card key={t} lift>
            <p className="lab">{t}</p>
            <div className="whitespace-nowrap text-2xl font-extrabold">{v} <Pill value={d} /></div>
            <Sparkline values={sparks[i]} color={d >= 0 ? '#3b6cff' : '#e5484d'} />
          </Card>
        ))}
      </div>
      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Card>
          <p className="lab">Revenue per day</p>
          <p className="m-0 text-[13px] text-dim">Hover the line for a day's total</p>
          <LineChart values={cur} labels={cur.map((_, i) => (i === 29 ? 'Today' : dayLabel(29 - i)))} label="Line chart of daily revenue over 30 days" />
        </Card>
        <Card>
          <p className="lab">What stands out</p>
          <ul className="mb-0 mt-2.5 grid gap-2.5 pl-[18px]">
            <li>Weekends bring <b>35% more</b> revenue than weekdays.</li>
            <li>Candles are <b>41%</b> of sales; three are low on stock.</li>
            <li>Average order fell <b>5.5%</b> as more one-item orders came in.</li>
            <li>Refunds jumped on one batch of glass jars (cracked lids).</li>
          </ul>
          <p className="lab mt-[18px]">Top products</p>
          {top.map(([n, v]) => (
            <div key={n} className="my-2 grid grid-cols-[minmax(0,1fr)_4em] items-center gap-2.5 text-[13px] font-semibold">
              <span>{n}<div className="mt-1 h-1.5 overflow-hidden rounded bg-soft"><motion.i className="block h-full rounded bg-acc" initial={{ width: 0 }} animate={{ width: `${v / 41.2}%` }} /></div></span>
              <span className="text-right text-dim">{money(v)}</span>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

export function Subscriptions() {
  const plans = [['Coffee monthly', '$24 / mo', 132, 'House blend, 500 g every month'], ['Candle club', '$32 / mo', 71, 'A new seasonal candle'], ['Ritual box', '$48 / mo', 38, 'Coffee, candle and a surprise']];
  return (
    <>
      <PageHead title="Subscriptions" sub="Monthly recurring revenue and plans." />
      <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-3.5">
        {[['MRR', '$6,840', 9], ['Subscribers', '241', 6], ['Churn', '2.1%', -0.4], ['Avg. lifetime', '11 mo', 3]].map(([t, v, d]) => (
          <Card key={t}><p className="lab">{t}</p><div className="whitespace-nowrap text-2xl font-extrabold">{v} <Pill value={d} /></div></Card>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-3.5">
        {plans.map(([n, price, subs, d]) => (
          <Card key={n} lift>
            <b className="text-base">{n}</b><p className="m-0 text-dim">{d}</p>
            <div className="mt-2.5 text-2xl font-extrabold">{price}</div><p className="m-0 text-dim">{subs} subscribers</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded bg-soft"><i className="block h-full rounded bg-acc" style={{ width: `${subs / 1.4}%` }} /></div>
          </Card>
        ))}
      </div>
    </>
  );
}

export function Coupons() {
  const { coupons, toggleCoupon, toast } = useStore();
  const copy = code => (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject())
    .then(() => toast(`${code} copied`), () => toast(`Code: ${code}`));
  return (
    <>
      <PageHead title="Coupons" sub={`${coupons.filter(c => c.on).length} running`}>
        <button className="btn btn-pri" onClick={() => toast('New coupon draft started')}><Plus size={18} />New coupon</button>
      </PageHead>
      <Card className="!p-1.5">
        <table className="tbl">
          <thead><tr><th>Code</th><th>Offer</th><th className="num">Uses</th><th>Ends</th><th>Active</th><th /></tr></thead>
          <tbody>
            {coupons.map(c => (
              <tr key={c.code}>
                <td data-l="Code"><b className="font-mono">{c.code}</b></td>
                <td data-l="Offer">{c.desc}</td>
                <td data-l="Uses" className="num">{c.uses}</td>
                <td data-l="Ends">{c.ends}</td>
                <td data-l="Active"><Switch checked={c.on} onChange={() => toggleCoupon(c.code)} label={`${c.code} active`} /></td>
                <td data-l="" className="num"><button className="btn btn-sm" onClick={() => copy(c.code)}><Copy size={16} />Copy</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

const RFILTERS = ['All', 'Needs reply', '5 ★', '4 ★', '3 ★', '2 ★'];

export function Reviews() {
  const { reviews, counts, replyReview } = useStore();
  const [filter, setFilter] = useState('All');
  const [drafts, setDrafts] = useState({});
  const avg = (reviews.reduce((a, r) => a + r.stars, 0) / reviews.length).toFixed(1);
  const list = reviews.filter(r => filter === 'All' || (filter === 'Needs reply' ? !r.reply : r.stars === +filter[0]));
  return (
    <>
      <PageHead title="Reviews" sub={`${counts.reviews} waiting for a reply`} />
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card className="self-start">
          <p className="lab">Average rating</p>
          <div className="big">{avg} <Stars n={Math.round(avg)} /></div>
          <p className="m-0 text-dim">{reviews.length} reviews this month</p>
          {[5, 4, 3, 2, 1].map(n => {
            const c = reviews.filter(r => r.stars === n).length;
            return (
              <div key={n} className="my-1.5 grid grid-cols-[2.2em_minmax(0,1fr)_3em] items-center gap-2.5 text-[13px] font-semibold">
                <span>{n} ★</span>
                <div className="h-1.5 overflow-hidden rounded bg-soft"><i className="block h-full rounded bg-[#f5b020]" style={{ width: `${(c / reviews.length) * 100}%` }} /></div>
                <span className="text-right text-dim">{c}</span>
              </div>
            );
          })}
        </Card>
        <section>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {RFILTERS.map(t => <button key={t} className="tab" aria-pressed={filter === t} onClick={() => setFilter(t)}>{t}</button>)}
          </div>
          <div className="grid gap-3.5">
            {list.length ? list.map(r => (
              <Card key={r.id} className="grid gap-2" layout>
                <div className="flex flex-wrap justify-between gap-2"><Who name={r.who} sub={`${r.prod} · ${r.days} d ago`} /><Stars n={r.stars} /></div>
                <p className="m-0">{r.text}</p>
                {r.reply ? (
                  <div className="rounded-xl bg-soft px-3 py-2.5 text-[13.5px]"><b>Your reply:</b> {r.reply}</div>
                ) : drafts[r.id] !== undefined ? (
                  <form className="flex gap-2.5" onSubmit={e => { e.preventDefault(); const t = drafts[r.id].trim(); if (t) replyReview(r.id, t); }}>
                    <textarea className="field h-auto flex-1 resize-y py-2.5" rows={2} aria-label="Your reply" autoFocus
                      value={drafts[r.id]} onChange={e => setDrafts(d => ({ ...d, [r.id]: e.target.value }))} />
                    <button className="btn btn-pri">Post</button>
                  </form>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <button className="btn btn-sm" onClick={() => setDrafts(d => ({ ...d, [r.id]: '' }))}>Reply</button>
                    {r.stars <= 2 && <span className="tag tag-red">Low rating</span>}
                  </div>
                )}
              </Card>
            )) : <p className="p-7 text-center text-dim">Nothing here.</p>}
          </div>
        </section>
      </div>
    </>
  );
}

export function Goals() {
  const { toast } = useStore();
  const fmt = (x, u) => (u === '$' ? money(x) : u === '%' ? `${x}%` : u === 'd' ? `${x} d` : x.toLocaleString());
  const met = GOALS.filter(g => (g.lower ? g.value <= g.target : g.value >= g.target)).length;
  return (
    <>
      <PageHead title="Goals" sub={`${met} of ${GOALS.length} met`}>
        <button className="btn btn-pri" onClick={() => toast('New goal draft started')}><Plus size={18} />New goal</button>
      </PageHead>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-3.5">
        {GOALS.map(g => {
          const pct = Math.round(Math.min(1, g.lower ? g.target / g.value : g.value / g.target) * 100);
          return (
            <Card key={g.name} lift className="flex items-center gap-4">
              <Ring pct={pct} />
              <div>
                <b>{g.name}</b>
                <div className="whitespace-nowrap text-xl font-extrabold">{fmt(g.value, g.unit)}</div>
                <p className="m-0 text-[13px] text-dim">Target {g.lower ? 'under ' : ''}{fmt(g.target, g.unit)} · {g.due}</p>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
