import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { COUPONS, INITIAL_FEED, ORDERS, PRODUCTS, REVIEWS, TEAM, TICKETS, people } from './data.js';

const StoreContext = createContext(null);
export const useStore = () => useContext(StoreContext);

const nowTime = () => new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

export function StoreProvider({ children }) {
  const [orders, setOrders] = useState(ORDERS);
  const [products, setProducts] = useState(PRODUCTS);
  const [reviews, setReviews] = useState(REVIEWS);
  const [tickets, setTickets] = useState(TICKETS);
  const [coupons, setCoupons] = useState(COUPONS);
  const [team, setTeam] = useState(TEAM);

  // live feed on the Overview
  const [live, setLive] = useState(true);
  const [feed, setFeed] = useState(INITIAL_FEED);
  const [today, setToday] = useState({ amount: 441.6, paid: 4, owe: 3 });
  const nextId = useRef(11215);
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(() => {
      const p = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];
      const who = people[Math.floor(Math.random() * people.length)];
      const total = +(p.price * (1 + Math.floor(Math.random() * 2)) + Math.random() * 8).toFixed(2);
      const id = nextId.current++;
      setFeed(f => [{ key: 'o' + id, id, who, prod: p.name, total, when: 'just now', fresh: true }, ...f].slice(0, 6));
      setToday(d => ({ ...d, amount: d.amount + total, paid: d.paid + 1 }));
    }, 5000);
    return () => clearInterval(t);
  }, [live]);

  // toast
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef();
  const toast = useCallback(msg => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2200);
  }, []);

  const counts = useMemo(() => ({
    orders: orders.filter(o => o.status === 'To ship').length,
    products: products.filter(p => p.stock < 8).length,
    reviews: reviews.filter(r => !r.reply).length,
    support: tickets.filter(t => t.status === 'Open').length,
    roadmap: 2
  }), [orders, products, reviews, tickets]);

  const actions = {
    shipOrder: id => { setOrders(os => os.map(o => (o.id === id ? { ...o, status: 'Shipped' } : o))); toast(`Order #${id} marked shipped`); },
    shipAll: () => {
      const n = orders.filter(o => o.status === 'To ship').length;
      setOrders(os => os.map(o => (o.status === 'To ship' ? { ...o, status: 'Shipped' } : o)));
      toast(n ? `${n} orders marked shipped` : 'Nothing waiting to ship');
    },
    restock: id => {
      const p = products.find(x => x.id === id);
      setProducts(ps => ps.map(x => (x.id === id ? { ...x, stock: x.stock + 20 } : x)));
      toast(`${p.name}: ${p.stock + 20} in stock`);
    },
    toggleCoupon: code => {
      const c = coupons.find(x => x.code === code);
      setCoupons(cs => cs.map(x => (x.code === code ? { ...x, on: !x.on } : x)));
      toast(`${code} ${c.on ? 'paused' : 'turned on'}`);
    },
    replyReview: (id, text) => { setReviews(rs => rs.map(r => (r.id === id ? { ...r, reply: text } : r))); toast('Reply posted'); },
    sendTicket: (id, text) => setTickets(ts => ts.map(t => (t.id === id ? { ...t, msgs: [...t.msgs, [text, 1, nowTime()]] } : t))),
    solveTicket: id => { setTickets(ts => ts.map(t => (t.id === id ? { ...t, status: 'Solved' } : t))); toast('Ticket marked solved'); },
    setRole: (name, role) => { setTeam(tm => tm.map(m => (m.name === name ? { ...m, role } : m))); toast(`${name} is now ${role}`); }
  };

  const value = { orders, products, reviews, tickets, coupons, team, live, setLive, feed, today, counts, toast, toastMsg, ...actions };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
