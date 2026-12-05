import { useState } from 'react';
import { motion } from 'framer-motion';
import { Coffee, Flame, Leaf, Package, Plus, Truck } from 'lucide-react';

const Icons = { Coffee, Flame, Leaf, Package };
import { CUSTOMERS, ago, money } from '../data.js';
import { useStore } from '../store.jsx';
import { Card, PageHead, StatusTag, Who } from '../components/ui.jsx';

const TABS = ['All', 'To ship', 'Unpaid', 'Shipped', 'Refunded'];

export function Orders() {
  const { orders, counts, shipOrder, shipAll } = useStore();
  const [filter, setFilter] = useState('All');
  const list = orders.filter(o => filter === 'All' || o.status === filter);
  return (
    <>
      <PageHead title="Orders" sub={`${counts.orders} waiting to ship · ${orders.length} this week`}>
        <button className="btn btn-pri" onClick={shipAll}><Truck size={18} />Ship all ready</button>
      </PageHead>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {TABS.map(t => (
          <button key={t} className="tab" aria-pressed={filter === t} onClick={() => setFilter(t)}>
            {t} <span className="opacity-60">{t === 'All' ? orders.length : orders.filter(o => o.status === t).length}</span>
          </button>
        ))}
      </div>
      <Card className="!p-1.5">
        {list.length ? (
          <table className="tbl">
            <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Status</th><th className="num">Total</th><th /></tr></thead>
            <tbody>
              {list.map(o => (
                <motion.tr key={o.id} layout>
                  <td data-l="Order"><b>#{o.id}</b><br /><small className="text-dim">{ago(o.mins)}</small></td>
                  <td data-l="Customer"><Who name={o.who} /></td>
                  <td data-l="Items">{o.prod}{o.items > 1 && <> <span className="tag">×{o.items}</span></>}</td>
                  <td data-l="Status"><StatusTag status={o.status} /></td>
                  <td data-l="Total" className="num"><b>{money(o.total, 2)}</b></td>
                  <td data-l="" className="num">{o.status === 'To ship' && <button className="btn btn-sm" onClick={() => shipOrder(o.id)}>Mark shipped</button>}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        ) : <p className="p-7 text-center text-dim">No orders here.</p>}
      </Card>
    </>
  );
}

export function Products() {
  const { products, counts, restock, toast } = useStore();
  return (
    <>
      <PageHead title="Products" sub={`${products.length} live · ${counts.products} running low`}>
        <button className="btn btn-pri" onClick={() => toast('New product draft started')}><Plus size={18} />Add product</button>
      </PageHead>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-3.5">
        {products.map(p => {
          const low = p.stock < 8, Icon = Icons[p.icon];
          return (
            <Card key={p.id} lift>
              <div className="mb-3 grid h-[92px] place-items-center rounded-[14px] text-white/95"
                style={{ background: `linear-gradient(140deg, ${p.color}, color-mix(in srgb, ${p.color} 55%, #0f1a3d))` }}>
                <Icon size={38} strokeWidth={1.5} aria-hidden="true" />
              </div>
              <div className="flex justify-between gap-2"><b>{p.name}</b><b>{money(p.price)}</b></div>
              <p className="m-0 text-[12.5px] text-dim">{p.sku} · {p.stock} in stock {low && <span className="tag tag-red">Low stock</span>}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded bg-soft">
                <motion.i className={`block h-full rounded ${low ? 'bg-down' : 'bg-acc'}`} animate={{ width: `${Math.min(100, (p.stock / 40) * 100)}%` }} />
              </div>
              <button className="btn btn-sm mt-3" onClick={() => restock(p.id)}>Restock +20</button>
            </Card>
          );
        })}
      </div>
    </>
  );
}

export function Customers() {
  const [q, setQ] = useState('');
  const list = CUSTOMERS.filter(c => !q || `${c.name} ${c.city}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHead title="Customers" sub={`${CUSTOMERS.length} customers · ${CUSTOMERS.filter(c => c.tag === 'VIP').length} VIPs`}>
        <input className="field" type="search" placeholder="Search name or city" aria-label="Search customers" value={q} onChange={e => setQ(e.target.value)} />
      </PageHead>
      <Card className="!p-1.5">
        {list.length ? (
          <table className="tbl">
            <thead><tr><th>Customer</th><th>City</th><th>Segment</th><th className="num">Orders</th><th className="num">Spent</th><th className="num">Last order</th></tr></thead>
            <tbody>
              {list.map(c => (
                <tr key={c.name}>
                  <td data-l="Customer"><Who name={c.name} /></td>
                  <td data-l="City">{c.city}</td>
                  <td data-l="Segment"><span className={`tag ${c.tag === 'VIP' ? 'tag-blue' : c.tag === 'New' ? 'tag-green' : ''}`}>{c.tag}</span></td>
                  <td data-l="Orders" className="num">{c.orders}</td>
                  <td data-l="Spent" className="num"><b>{money(c.spent)}</b></td>
                  <td data-l="Last order" className="num">{c.days ? `${c.days} d ago` : 'Today'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="p-7 text-center text-dim">No customers match.</p>}
      </Card>
    </>
  );
}
