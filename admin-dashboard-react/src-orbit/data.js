// Sample data for Orbit, a subscription app. Seeded so every load looks the same.
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const rnd = mulberry(42);
export const pick = a => a[Math.floor(rnd() * a.length)];

export const usd = (n, d = 0) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const compact = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : String(n));
export const initials = n => n.split(' ').map(w => w[0]).join('').slice(0, 2);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// monthly recurring revenue, last 12 months ending this month
export const MRR = (() => {
  const now = new Date(), out = [];
  let v = 29400;
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    v = Math.round(v * (1.025 + rnd() * 0.05));
    out.push({ label: MONTHS[d.getMonth()], full: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, value: v });
  }
  return out;
})();
// daily revenue, last 90 days
export const DAILY = Array.from({ length: 90 }, (_, i) => {
  const d = new Date(); d.setDate(d.getDate() - (89 - i));
  const wk = [0, 6].includes(d.getDay()) ? 0.72 : 1;
  return { label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), value: Math.round((1150 + i * 6 + rnd() * 420) * wk) };
});

export const FUNNEL = [['Visited site', 48210], ['Signed up', 6120], ['Started trial', 2380], ['Became paying', 611]];

// weekly cohorts: share of each signup week still active n weeks later
export const COHORTS = Array.from({ length: 8 }, (_, r) => {
  const d = new Date(); d.setDate(d.getDate() - (7 - r) * 7);
  const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const cells = [];
  let v = 100;
  for (let c = 0; c < 8 - r; c++) { cells.push(Math.round(v)); v *= c === 0 ? 0.58 + rnd() * 0.08 : 0.86 + rnd() * 0.07; }
  return { label, size: 600 + Math.round(rnd() * 400), cells };
});

export const COUNTRIES = [['United States', 'US', 31.4], ['Germany', 'DE', 12.8], ['United Kingdom', 'GB', 10.1], ['Brazil', 'BR', 7.6], ['Japan', 'JP', 6.2], ['Jordan', 'JO', 4.3]];

export const PLANS = [
  { name: 'Starter', price: 12, subs: 1406, color: 0.45 },
  { name: 'Pro', price: 39, subs: 702, color: 0.75 },
  { name: 'Team', price: 99, subs: 151, color: 1 }
];

export const SERVICES = [
  { name: 'API', uptime: 99.98, ms: 84, status: 'good' },
  { name: 'Dashboard', uptime: 99.95, ms: 212, status: 'good' },
  { name: 'Webhooks', uptime: 99.41, ms: 340, status: 'warn' },
  { name: 'Email', uptime: 100, ms: 96, status: 'good' }
];
// 60 days of uptime per day for the strip; a couple of blips
export const UPTIME = Array.from({ length: 60 }, (_, i) => (i === 41 ? 'warn' : i === 17 ? 'bad' : rnd() < 0.04 ? 'warn' : 'good'));

const FIRST = ['Maya', 'Jonas', 'Aiko', 'Diego', 'Lina', 'Theo', 'Noor', 'Felix', 'Priya', 'Omar', 'Clara', 'Kenji', 'Zara', 'Lucas', 'Ines', 'Yusuf', 'Hana', 'Elena'];
const LAST = ['Chen', 'Weber', 'Tanaka', 'Ortiz', 'Haddad', 'Novak', 'Rahman', 'Berg', 'Nair', 'Saleh', 'Dubois', 'Mori', 'Khan', 'Silva', 'Ferreira', 'Aydin', 'Sato', 'Rossi'];
const CO = ['Fable Labs', 'Northwind', 'Pinecone Studio', 'Kite & Co', 'Lumen', 'Harbor', 'Quill', 'Basalt', 'Juniper', 'Atlas Print', 'Moss', 'Vela'];
export const CUSTOMERS = Array.from({ length: 18 }, (_, i) => {
  const plan = pick(PLANS), seats = plan.name === 'Team' ? 5 + Math.floor(rnd() * 20) : plan.name === 'Pro' ? 1 + Math.floor(rnd() * 4) : 1;
  return {
    id: i + 1, name: `${FIRST[i]} ${LAST[i]}`, company: CO[i % CO.length], plan: plan.name, seats,
    mrr: plan.price * seats, since: 1 + Math.floor(rnd() * 30), health: Math.round(40 + rnd() * 60),
    country: pick(COUNTRIES)[1], status: rnd() < 0.12 ? 'Past due' : rnd() < 0.2 ? 'Trial' : 'Active'
  };
});

export const INVOICES = Array.from({ length: 8 }, (_, i) => {
  const c = CUSTOMERS[(i * 5) % CUSTOMERS.length], d = new Date(); d.setDate(d.getDate() - i * 2);
  return { id: `INV-${4821 - i}`, who: c.name, company: c.company, amount: c.mrr, date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), status: i === 2 ? 'Failed' : i === 5 ? 'Refunded' : 'Paid' };
});

export const EVENT_TYPES = [
  ['upgrade', 'upgraded to Pro', 39], ['signup', 'started a trial', 0], ['paid', 'paid an invoice', 99],
  ['upgrade', 'added 3 seats on Team', 297], ['churn', 'cancelled Starter', -12], ['signup', 'signed up from Product Hunt', 0],
  ['paid', 'renewed yearly Pro', 468]
];
export const makeEvent = (key, minsAgo = 0) => {
  const [kind, text, amount] = pick(EVENT_TYPES);
  return { key, who: `${pick(FIRST)} ${pick(LAST)}`, kind, text, amount, at: Date.now() - minsAgo * 60000 };
};
export const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

// clean axis steps: 1, 2, 2.5 or 5 × 10ⁿ
export function niceScale(max, ticks = 4) {
  const raw = max / ticks, p = 10 ** Math.floor(Math.log10(raw)), n = raw / p;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  return { step, top: Math.ceil(max / step) * step };
}
