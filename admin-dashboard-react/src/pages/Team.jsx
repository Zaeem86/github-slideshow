import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Send } from 'lucide-react';
import { ROADMAP } from '../data.js';
import { useStore } from '../store.jsx';
import { Card, PageHead, Switch, Who } from '../components/ui.jsx';

export function Support() {
  const { tickets, counts, sendTicket, solveTicket } = useStore();
  const [active, setActive] = useState(1);
  const [text, setText] = useState('');
  const t = tickets.find(x => x.id === active) || tickets[0];
  const send = e => {
    e.preventDefault();
    if (!text.trim()) return;
    sendTicket(t.id, text.trim());
    setText('');
  };
  return (
    <>
      <PageHead title="Support" sub={`${counts.support} open tickets · median first reply 47 min`} />
      <div className="grid min-h-[460px] gap-3.5 nav:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <div className="grid content-start gap-1.5" role="list">
          {tickets.map(x => {
            const last = x.msgs[x.msgs.length - 1];
            return (
              <button key={x.id} role="listitem" aria-current={x.id === t.id} onClick={() => setActive(x.id)}
                className={`rounded-[14px] border px-3 py-[11px] text-left ${x.id === t.id ? 'border-acc bg-card' : 'border-transparent bg-soft'}`}>
                <b className="block text-[13.5px]">{x.subj}</b>
                <small className="text-xs text-dim">{x.who} · {last[2]}</small>{' '}
                {x.status === 'Solved' ? <span className="tag tag-green">Solved</span> : last[1] ? <span className="tag">Waiting</span> : <span className="tag tag-blue">New</span>}
              </button>
            );
          })}
        </div>
        <Card className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <Who name={t.who} sub={t.subj} />
            {t.status === 'Open' ? <button className="btn btn-sm" onClick={() => solveTicket(t.id)}>Mark solved</button> : <span className="tag tag-green">Solved</span>}
          </div>
          <div className="flex flex-1 flex-col gap-2.5 py-3">
            <AnimatePresence initial={false}>
              {t.msgs.map(([m, mine, when], i) => (
                <motion.div key={`${t.id}-${i}`} initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                  className={`max-w-[78%] rounded-2xl px-[13px] py-2.5 text-sm ${mine ? 'self-end rounded-br-[5px] bg-acc text-white' : 'rounded-bl-[5px] bg-soft'}`}>
                  {m}<small className="mt-0.5 block text-[11.5px] opacity-70">{when}</small>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          <form className="flex gap-2" onSubmit={send}>
            <input className="field flex-1" placeholder="Write a reply…" aria-label="Reply" value={text} onChange={e => setText(e.target.value)} />
            <button className="btn btn-pri"><Send size={16} />Send</button>
          </form>
        </Card>
      </div>
    </>
  );
}

export function TeamRoles() {
  const { team, setRole, toast } = useStore();
  return (
    <>
      <PageHead title="Team & roles" sub={`${team.length} people · ${team.filter(m => m.role === 'Admin').length} admins`}>
        <button className="btn btn-pri" onClick={() => toast('Invite link copied (demo)')}><Plus size={18} />Invite</button>
      </PageHead>
      <Card className="!p-1.5">
        <table className="tbl">
          <thead><tr><th>Person</th><th>Role</th><th>Last active</th></tr></thead>
          <tbody>
            {team.map(m => (
              <tr key={m.name}>
                <td data-l="Person"><Who name={m.name} sub={`${m.name.split(' ')[0].toLowerCase()}@example.com`} /></td>
                <td data-l="Role">
                  {m.role === 'Owner' ? <span className="tag tag-blue">Owner</span> : (
                    <select className="field h-[38px] text-sm" value={m.role} aria-label={`Role for ${m.name}`} onChange={e => setRole(m.name, e.target.value)}>
                      {['Admin', 'Staff', 'Viewer'].map(r => <option key={r}>{r}</option>)}
                    </select>
                  )}
                </td>
                <td data-l="Last active">{m.last}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="mt-[18px] text-[12.5px] text-dim">Admins can change settings and payouts. Staff can manage orders and products. Viewers can only look.</p>
    </>
  );
}

export function Roadmap() {
  return (
    <>
      <PageHead title="Roadmap" sub="What the team is working on." />
      <div className="grid gap-3.5 nav:grid-cols-3">
        {Object.entries(ROADMAP).map(([col, items]) => (
          <section key={col}>
            <h3 className="mb-2.5 mt-0 flex justify-between text-sm">{col}<span className="tag">{items.length}</span></h3>
            {items.map(([title, tag]) => (
              <Card key={title} lift className="mb-2.5 !p-3.5">
                <b className="mb-1.5 block text-sm">{title}</b>
                <span className={`tag ${tag === 'Bug' ? 'tag-red' : tag === 'Launch' ? 'tag-blue' : ''}`}>{tag}</span>
              </Card>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

const EVENTS = { 3: 'Photo shoot', 8: 'Newsletter', 12: 'Gift bundles live', 15: 'Payroll', 19: 'Stock count', 22: 'Last UK post', 27: 'Year review' };

export function CalendarPage() {
  const { toast } = useStore();
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const start = (new Date(y, m, 1).getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(y, m, i - start + 1));
  return (
    <>
      <PageHead title={now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} sub={`${Object.keys(EVENTS).length} launches and reminders this month.`}>
        <button className="btn btn-pri" onClick={() => toast('New event draft started')}><Plus size={18} />Add event</button>
      </PageHead>
      <Card>
        <div className="grid grid-cols-7 gap-1.5">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="py-1 text-center text-xs font-bold text-dim">{d}</div>)}
          {cells.map(d => {
            const inMonth = d.getMonth() === m, n = d.getDate(), ev = inMonth && EVENTS[n];
            return (
              <div key={d.toDateString()} className={`min-h-[58px] rounded-xl bg-soft p-1 text-xs sm:min-h-[86px] sm:p-1.5 ${inMonth ? '' : 'opacity-35'} ${inMonth && n === now.getDate() ? 'outline outline-2 outline-acc' : ''}`}>
                <b className="mb-0.5 block text-[12.5px]">{n}</b>
                {ev && <span title={ev} className="mt-0.5 block h-1.5 truncate rounded-md bg-acc text-[0px] font-semibold text-white sm:h-auto sm:px-1.5 sm:py-0.5 sm:text-[11.5px]">{ev}</span>}
              </div>
            );
          })}
        </div>
      </Card>
    </>
  );
}

function SettingRow({ title, hint, children }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-3.5 last:border-0">
      <p className="m-0"><b>{title}</b>{hint && <small className="block text-dim">{hint}</small>}</p>
      {children}
    </div>
  );
}

export function SettingsPage() {
  const { toast } = useStore();
  const [sw, setSw] = useState({ open: true, orders: true, stock: true, weekly: true, reviews: false });
  const flip = k => v => setSw(s => ({ ...s, [k]: v }));
  return (
    <>
      <PageHead title="Settings" sub="Store details and notifications." />
      <div className="grid gap-3.5 lg:grid-cols-2">
        <Card>
          <p className="lab">Store</p>
          <SettingRow title="Store name" hint="Shown on receipts"><input className="field w-[min(220px,50%)]" defaultValue="Nightjar Goods" aria-label="Store name" /></SettingRow>
          <SettingRow title="Currency" hint="For prices and reports"><select className="field" aria-label="Currency"><option>USD $</option><option>EUR €</option><option>GBP £</option></select></SettingRow>
          <SettingRow title="Store open" hint="Pause to stop new orders"><Switch checked={sw.open} onChange={flip('open')} label="Store open" /></SettingRow>
        </Card>
        <Card>
          <p className="lab">Notifications</p>
          {[['orders', 'New order emails'], ['stock', 'Low-stock alerts'], ['weekly', 'Weekly report'], ['reviews', 'Review notifications']].map(([k, t]) => (
            <SettingRow key={k} title={t}><Switch checked={sw[k]} onChange={flip(k)} label={t} /></SettingRow>
          ))}
        </Card>
      </div>
      <button className="btn btn-pri mt-3.5" onClick={() => toast('Settings saved (demo)')}>Save changes</button>
    </>
  );
}
