// Sample store data. Every name, number and message here is made up for the demo.
let seed = 11;
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const reseed = s => { seed = s; };

export const money = (n, d = 0) =>
  '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const initials = n => n.split(' ').map(w => w[0]).join('');
export const ago = m => (m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`);
export const dayLabel = back => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export const people = ['Noah Larsen', 'Rosa Quinn', 'Lena Okafor', 'Leila Nakamura', 'Clara Mendes', 'Lucas Silva', 'Omar Haddad',
  'Mei Tanaka', 'Ivy Brooks', 'Theo Marsh', 'Ana Ruiz', 'Felix Wren', 'Priya Nair', 'Jonas Berg'];
const cities = ['Austin', 'Leeds', 'Lagos', 'Osaka', 'Porto', 'São Paulo', 'Amman', 'Kyoto', 'Denver', 'Bristol', 'Seville', 'Dublin', 'Pune', 'Oslo'];

export const PRODUCTS = [
  ['Cedar & Smoke candle', 'Flame', 24, 6, '#c9733a'], ['Dune pour-over cone', 'Coffee', 38, 21, '#a0703f'],
  ['Glass storage jars, set of 3', 'Package', 29, 4, '#3f8fa0'], ['Burr grinder mini', 'Coffee', 64, 12, '#5a5f86'],
  ['House blend, 500 g', 'Leaf', 18, 3, '#4c7a3f'], ['Moonrise vase', 'Package', 46, 15, '#6a59b8'],
  ['Fig leaf candle', 'Flame', 24, 2, '#3f8f6a'], ['Amber hour candle', 'Flame', 26, 18, '#c99a2e'],
  ['Stoneware mug', 'Coffee', 22, 30, '#8a6b5a'], ['Travel tin trio', 'Leaf', 15, 9, '#3a6fd8'],
  ['Linen tea towel', 'Package', 14, 40, '#9a7a5a'], ['Cold brew kit', 'Coffee', 52, 7, '#2f4f8a']
].map(([name, icon, price, stock, color], id) => ({ id, name, icon, price, stock, color, sku: 'NG-' + (1040 + id * 7) }));

const STATUSES = ['To ship', 'To ship', 'Unpaid', 'Shipped', 'To ship', 'Shipped', 'Refunded', 'To ship', 'Unpaid', 'Shipped',
  'To ship', 'To ship', 'Shipped', 'To ship', 'Unpaid', 'To ship', 'To ship', 'To ship'];
export const ORDERS = STATUSES.map((status, i) => {
  const items = 1 + Math.floor(rnd() * 3), prod = PRODUCTS[Math.floor(rnd() * PRODUCTS.length)];
  return { id: 11214 - i, who: people[i % people.length], prod: prod.name, items,
    total: +(prod.price * items + rnd() * 20).toFixed(2), status, mins: 2 + i * 37 + Math.floor(rnd() * 20) };
});

export const CUSTOMERS = people.map((name, i) => {
  const orders = 1 + Math.floor(rnd() * 14);
  return { name, city: cities[i], orders, spent: orders * (28 + rnd() * 30), days: Math.floor(rnd() * 60),
    tag: orders > 9 ? 'VIP' : orders < 3 ? 'New' : 'Returning' };
});

export const REVIEWS = [
  [5, 'Ivy Brooks', 'Cedar & Smoke candle', 'Best candle I have bought this year. Burns clean and the scent fills the room without being heavy.', ''],
  [4, 'Theo Marsh', 'Dune pour-over cone', 'Lovely glaze. Took a few brews to dial in the grind, but now it is my daily cup.', 'Thanks Theo! A medium-fine grind works best with the Dune.'],
  [2, 'Ana Ruiz', 'Glass storage jars, set of 3', 'One lid arrived cracked. The jars themselves are great.', ''],
  [5, 'Felix Wren', 'Stoneware mug', 'Heavy in the best way. Keeps coffee warm for ages.', ''],
  [3, 'Priya Nair', 'House blend, 500 g', 'Good, but a bit darker than I expected from the description.', ''],
  [5, 'Jonas Berg', 'Moonrise vase', 'Even prettier in person. Packaging was thoughtful too.', ''],
  [4, 'Mei Tanaka', 'Travel tin trio', 'Handy and well made. Wish there was a bigger size.', '']
].map(([stars, who, prod, text, reply], id) => ({ id, stars, who, prod, text, reply, days: 1 + id * 2 }));

export const TICKETS = [
  { id: 1, who: 'Ana Ruiz', subj: 'Lid arrived cracked', status: 'Open', msgs: [['Hi! One of the jar lids in my order #11198 arrived cracked. Could you send a replacement?', 0, '09:12']] },
  { id: 2, who: 'Omar Haddad', subj: 'Change delivery address', status: 'Open', msgs: [['I moved last week. Can you update the address on #11210 before it ships?', 0, '08:40']] },
  { id: 3, who: 'Leila Nakamura', subj: 'Wholesale pricing?', status: 'Open', msgs: [['Do you offer wholesale pricing for cafés? We would want 40 cones a month.', 0, 'Yesterday']] },
  { id: 4, who: 'Lucas Silva', subj: 'Where is my order?', status: 'Open', msgs: [['Tracking has not moved in 3 days.', 0, 'Yesterday'], ['Sorry about that! I have asked the courier and will update you today.', 1, 'Yesterday']] },
  { id: 5, who: 'Clara Mendes', subj: 'Gift note', status: 'Open', msgs: [['Can I add a gift note to an order I already placed?', 0, 'Mon']] },
  { id: 6, who: 'Priya Nair', subj: 'Roast date', status: 'Open', msgs: [['When was the current batch of house blend roasted?', 0, 'Mon']] },
  { id: 7, who: 'Noah Larsen', subj: 'Thank you!', status: 'Solved', msgs: [['Just wanted to say the candle smells amazing.', 0, 'Sun'], ['That made our day, thank you Noah!', 1, 'Sun']] }
];

export const TEAM = [['Sam Rivera', 'Owner', 'Now'], ['Kai Moreno', 'Admin', '12 min ago'], ['Ruth Adeyemi', 'Staff', '1 h ago'],
  ['Ben Clarke', 'Staff', 'Yesterday'], ['Hana Sato', 'Viewer', '3 days ago']].map(([name, role, last]) => ({ name, role, last }));

export const COUPONS = [['WELCOME10', '10% off a first order', 182, 'No end date', true], ['CANDLE2', 'Second candle half price', 64, 'Dec 31', true],
  ['FREESHIP50', 'Free shipping over $50', 311, 'Jan 15', true], ['AUTUMN15', '15% off everything', 97, 'Ended Nov 30', false]]
  .map(([code, desc, uses, ends, on]) => ({ code, desc, uses, ends, on }));

export const GOALS = [['Monthly revenue', 16477, 20000, '$', 'Dec 31'], ['New customers', 86, 120, '', 'Dec 31'], ['5-star reviews', 40, 50, '', 'Jan 15'],
  ['Repeat purchase rate', 31, 35, '%', 'Q1'], ['Avg. delivery time', 2.6, 2.5, 'd', 'Ongoing', true], ['Email subscribers', 2140, 3000, '', 'Mar 1']]
  .map(([name, value, target, unit, due, lower]) => ({ name, value, target, unit, due, lower: !!lower }));

export const ROADMAP = {
  Now: [['Holiday gift bundles', 'Launch'], ['Fix slow checkout on mobile', 'Bug']],
  Next: [['Subscription pause button', 'Feature'], ['Wholesale price list', 'Sales'], ['New photo shoot', 'Brand']],
  Later: [['Loyalty points', 'Feature'], ['Ship to EU', 'Ops']]
};

export const INITIAL_FEED = [
  ...ORDERS.slice(0, 4).map((o, i) => ({ key: 'o' + o.id, id: o.id, who: o.who, prod: o.prod, total: o.total, when: `${2 + i * 9} min ago` })),
  { key: 'stock', stock: true, text: 'Restocked Cedar & Smoke candle (+60)', prod: 'Inventory', when: '31 min ago' },
  ...ORDERS.slice(4, 5).map(o => ({ key: 'o' + o.id, id: o.id, who: o.who, prod: o.prod, total: o.total, when: '38 min ago' }))
];

// Daily revenue for this period and the one before (deterministic per range).
export function series(n, today) {
  reseed(97 + n);
  const cur = [], prev = [];
  for (let i = 0; i < n; i++) {
    const wk = [0.8, 0.9, 1, 1.05, 1.2, 1.35, 1.1][i % 7];
    cur.push(Math.round((380 + rnd() * 320) * wk * (1 + (i / n) * 0.25)));
    prev.push(Math.round((360 + rnd() * 300) * wk));
  }
  cur[n - 1] = Math.round(today);
  return { cur, prev };
}

// A nice round step for chart gridlines.
export function niceScale(max) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v >= raw);
  return { step, top: Math.ceil(max / step) * step };
}
