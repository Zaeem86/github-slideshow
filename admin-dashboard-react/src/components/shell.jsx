import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell, Calendar, ChartColumn, Flag, Flame, House, Menu, MessageSquare, Moon, Package, Plus, Repeat, Search,
  Settings, ShieldCheck, ShoppingBag, Star, Sun, Target, Ticket, Users
} from 'lucide-react';
import { useStore } from '../store.jsx';
import { Avatar } from './ui.jsx';

export const NAV = [
  ['Store', [['overview', 'Overview', House], ['orders', 'Orders', ShoppingBag], ['products', 'Products', Package], ['customers', 'Customers', Users]]],
  ['Grow', [['analytics', 'Analytics', ChartColumn], ['subscriptions', 'Subscriptions', Repeat], ['coupons', 'Coupons', Ticket], ['reviews', 'Reviews', Star], ['goals', 'Goals', Target]]],
  ['Team', [['support', 'Support', MessageSquare], ['team', 'Team & roles', ShieldCheck], ['roadmap', 'Roadmap', Flag], ['calendar', 'Calendar', Calendar]]],
  ['System', [['settings', 'Settings', Settings]]]
];
export const PAGES = NAV.flatMap(([, items]) => items);

export function Sidebar({ route, open, onClose }) {
  const { counts, products } = useStore();
  const firstLink = useRef(null);
  useEffect(() => { if (open) firstLink.current?.focus(); }, [open]);
  const live = products.length + 11;
  return (
    <>
      <aside id="side" aria-label="Main"
        className={`glass glass-dark fixed left-3 top-3 z-40 flex h-[calc(100vh-24px)] w-[min(270px,84vw)] flex-col rounded-[22px] px-3 py-4 transition-transform duration-300
          nav:sticky nav:top-3.5 nav:row-span-2 nav:h-[calc(100vh-28px)] nav:w-auto nav:translate-x-0
          ${open ? 'translate-x-0 bg-[rgba(10,20,64,.82)]' : '-translate-x-[calc(100%+20px)]'}`}>
        <div className="flex items-center gap-2.5 px-1.5 pb-3 pt-0.5">
          <span className="grid h-9 w-9 place-items-center rounded-[11px] bg-gradient-to-br from-[#6d8dff] to-[#2f57f0] shadow-[0_6px_16px_-6px_#3b6cff]">
            <Flame size={18} fill="#fff" stroke="#fff" aria-hidden="true" />
          </span>
          <div><b className="block text-[15px]">Halo Admin</b><small className="block text-xs opacity-65">Nightjar Goods · store admin</small></div>
        </div>
        <nav className="-mx-1 flex-1 overflow-y-auto px-1">
          {NAV.map(([section, items]) => (
            <div key={section}>
              <p className="mx-2.5 mb-1 mt-3 text-[11.5px] font-bold opacity-55">{section}</p>
              {items.map(([id, name, Icon], i) => {
                const active = id === route;
                return (
                  <a key={id} href={`#${id}`} ref={active ? firstLink : null} aria-current={active ? 'page' : undefined}
                    className={`relative flex h-10 items-center gap-[11px] rounded-xl px-2.5 text-sm font-semibold ${active ? '' : 'opacity-85 hover:bg-white/[.07] hover:opacity-100'}`}>
                    {active && (
                      <motion.span layoutId="activeNav" className="absolute inset-0 rounded-xl bg-gradient-to-b from-[#4b78ff] to-[#3361f5] shadow-[0_8px_20px_-8px_#3b6cff,inset_0_1px_0_rgba(255,255,255,.3)]"
                        transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
                    )}
                    <Icon size={18} className="relative" aria-hidden="true" />
                    <span className="relative">{name}</span>
                    {counts[id] ? <span className="relative ml-auto grid h-5 min-w-[22px] place-items-center rounded-[10px] bg-white/15 px-1.5 text-[11.5px] font-bold">{counts[id]}</span> : null}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="mt-2.5 rounded-[14px] border border-white/10 bg-white/[.07] p-3 text-[13px]">
          <div className="flex justify-between gap-2"><b>Catalogue</b><span className="opacity-65">{live} of 40 products</span></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded bg-white/15"><i className="block h-full rounded bg-gradient-to-r from-[#4b78ff] to-[#8aa6ff]" style={{ width: `${(live / 40) * 100}%` }} /></div>
        </div>
      </aside>
      <div onClick={onClose} className={`fixed inset-0 z-30 bg-black/35 transition-opacity nav:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} />
    </>
  );
}

const iconBtn = 'relative grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-white/[.07]';

export function Topbar({ onMenu, menuOpen, onSearch, dark, onTheme, go }) {
  const { toast } = useStore();
  return (
    <header className="glass glass-dark flex items-center gap-2.5 rounded-[18px] p-2">
      <button className={`${iconBtn} nav:hidden`} onClick={onMenu} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="side"><Menu size={18} /></button>
      <button onClick={onSearch} aria-haspopup="dialog"
        className="flex h-11 max-w-[460px] flex-1 items-center gap-2.5 rounded-[13px] border border-white/10 bg-white/[.06] px-3 text-left">
        <Search size={18} aria-hidden="true" />
        <span className="flex-1 truncate text-sm opacity-75">Search products, orders, customers…</span>
        <kbd className="hidden rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] font-bold sm:inline">⌘K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-2">
        <button className={`${iconBtn} hidden sm:grid`} onClick={onTheme} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button className={`${iconBtn} hidden sm:grid`} onClick={() => toast('3 new notifications: 2 orders, 1 review')} aria-label="Notifications, 3 new">
          <Bell size={18} /><span className="absolute right-2.5 top-2 h-2 w-2 rounded-full border-2 border-[#23367f] bg-[#ff6b5a]" />
        </button>
        <button className={`${iconBtn} border-[#6d8dff] bg-acc`} onClick={() => { go('products'); toast('New product draft started'); }} aria-label="New product"><Plus size={18} /></button>
        <div className="flex items-center gap-2.5 pl-1.5">
          <Avatar name="Sam Rivera" size={38} />
          <div className="hidden sm:block"><b className="block whitespace-nowrap text-[13.5px]">Sam Rivera</b><small className="block text-xs opacity-65">Store owner</small></div>
        </div>
      </div>
    </header>
  );
}

export function CommandPalette({ open, onClose, go }) {
  const { orders, products } = useStore();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef(null);
  useEffect(() => { if (open) { setQ(''); setSel(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  const items = useMemo(() => {
    const all = [
      ...PAGES.map(([id, name, Icon]) => ({ t: name, s: 'Page', Icon, go: id })),
      ...orders.map(o => ({ t: `#${o.id} · ${o.who}`, s: o.status, Icon: ShoppingBag, go: 'orders' })),
      ...products.map(p => ({ t: p.name, s: `${p.stock} in stock`, Icon: Package, go: 'products' }))
    ];
    const s = q.toLowerCase();
    return all.filter(x => !s || x.t.toLowerCase().includes(s)).slice(0, 9);
  }, [q, orders, products]);
  const pick = i => { const x = items[i]; if (x) { onClose(); go(x.go); } };
  const onKey = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => (s + 1) % Math.max(1, items.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => (s - 1 + items.length) % Math.max(1, items.length)); }
    else if (e.key === 'Enter') pick(sel);
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-start justify-center bg-[rgba(5,10,35,.45)] px-4 pt-[12vh]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true" aria-label="Search">
          <motion.div className="panel glass w-[min(560px,92vw)] overflow-hidden rounded-[20px]"
            initial={{ y: -12, scale: 0.98, filter: 'blur(8px)' }} animate={{ y: 0, scale: 1, filter: 'blur(0px)' }} exit={{ y: -8, opacity: 0 }}>
            <input ref={input} value={q} onChange={e => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
              placeholder="Jump to a page, order or product…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="pal-list"
              aria-activedescendant={items.length ? `po${sel}` : undefined}
              className="h-14 w-full border-0 border-b border-line bg-transparent px-[18px] text-base outline-none" />
            <ul id="pal-list" role="listbox" className="m-0 max-h-[50vh] list-none overflow-auto p-2">
              {items.length ? items.map((x, i) => (
                <li key={x.t + i} id={`po${i}`} role="option" aria-selected={i === sel} onClick={() => pick(i)} onMouseEnter={() => setSel(i)}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 font-semibold ${i === sel ? 'bg-acc text-white' : ''}`}>
                  <x.Icon size={18} aria-hidden="true" />{x.t}
                  <small className={`ml-auto font-semibold ${i === sel ? 'text-[#dce4ff]' : 'text-dim'}`}>{x.s}</small>
                </li>
              )) : <li className="px-3 py-2.5 text-dim">No results</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
