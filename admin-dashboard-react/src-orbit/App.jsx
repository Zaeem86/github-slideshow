import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Activity as ActivityIcon, LayoutGrid, Moon, Settings, Sun, Users, Wallet, X } from 'lucide-react';
import { makeEvent, rnd } from './data.js';
import { Dock, ToastProvider } from './ui.jsx';
import { Activity, Customers, Expanded, Home, Revenue, SettingsView } from './views.jsx';

const ROUTES = ['home', 'revenue', 'customers', 'activity', 'settings'];
const TITLES = { mrr: 'Monthly recurring revenue', funnel: 'Signup funnel · 30 days', cohort: 'Retention by signup week' };
const readHash = () => (ROUTES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home');

function useLive(on) {
  const [live, setLive] = useState(() => ({ now: 284, bars: Array.from({ length: 24 }, () => 200 + Math.round(rnd() * 120)) }));
  const [events, setEvents] = useState(() => Array.from({ length: 12 }, (_, i) => makeEvent(i, 2 + i * 7)));
  const key = useRef(100);
  useEffect(() => {
    if (!on) return;
    const a = setInterval(() => setLive(l => {
      const now = Math.max(120, l.now + Math.round((rnd() - 0.45) * 18));
      return { now, bars: [...l.bars.slice(1), now] };
    }), 2000);
    const b = setInterval(() => setEvents(e => [makeEvent(key.current++), ...e].slice(0, 40)), 4500);
    return () => { clearInterval(a); clearInterval(b); };
  }, [on]);
  return { live, events };
}

export default function App() {
  const [route, setRoute] = useState(readHash);
  const [expanded, setExpanded] = useState(null);
  const [isLive, setIsLive] = useState(true);
  const [light, setLight] = useState(() => {
    try { const s = localStorage.getItem('orbit-theme'); if (s) return s === 'light'; } catch { /* blocked */ }
    return matchMedia('(prefers-color-scheme: light)').matches;
  });
  const { live, events } = useLive(isLive);

  useEffect(() => {
    const on = () => setRoute(readHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('light', light);
    try { localStorage.setItem('orbit-theme', light ? 'light' : 'dark'); } catch { /* blocked */ }
  }, [light]);
  useEffect(() => { scrollTo(0, 0); setExpanded(null); document.title = `${route[0].toUpperCase() + route.slice(1)} · Orbit`; }, [route]);
  useEffect(() => {
    const k = e => {
      if (e.key === 'Escape') setExpanded(null);
      if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      const n = +e.key;
      if (n >= 1 && n <= ROUTES.length) location.hash = ROUTES[n - 1];
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  const go = id => { location.hash = id; };
  const view = {
    home: <Home live={live} events={events} expand={setExpanded} go={go} />,
    revenue: <Revenue />,
    customers: <Customers />,
    activity: <Activity events={events} live={isLive} setLive={setIsLive} />,
    settings: <SettingsView light={light} setLight={setLight} />
  }[route];

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <div className="aurora" aria-hidden="true">
          <i style={{ left: '8%', top: '4%', width: '46vmax', height: '36vmax', background: 'radial-gradient(closest-side, #5b3cff, transparent)' }} />
          <i style={{ right: '0%', top: '10%', width: '40vmax', height: '34vmax', background: 'radial-gradient(closest-side, #0fb5ae, transparent)', animationDelay: '-9s' }} />
          <i style={{ left: '30%', bottom: '0%', width: '44vmax', height: '30vmax', background: 'radial-gradient(closest-side, #c2410c, transparent)', animationDelay: '-17s', opacity: 0.6 }} />
        </div>

        <header className="mx-auto flex max-w-[1320px] items-center gap-3 px-4 pt-5 sm:px-6">
          <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: 'conic-gradient(from 200deg, #9b87ff, #0fb5ae, #f59e0b, #9b87ff)' }}>
            <span className="h-3.5 w-3.5 rounded-full" style={{ background: 'var(--bg)' }} />
          </span>
          <b className="text-[15px] font-semibold tracking-tight">Orbit</b>
          <span className="chip ml-1 hidden sm:inline-flex">Acme workspace</span>
          <span className="ml-auto hidden text-xs text-dim md:block">Press <kbd className="mono rounded bg-[var(--soft)] px-1.5 py-0.5">1</kbd>–<kbd className="mono rounded bg-[var(--soft)] px-1.5 py-0.5">5</kbd> to switch pages</span>
        </header>

        <main className="mx-auto max-w-[1320px] px-4 pb-32 pt-6 sm:px-6">
          <AnimatePresence mode="wait">
            <motion.div key={route} initial={{ opacity: 0, y: 14, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.99 }} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}>
              {view}
            </motion.div>
          </AnimatePresence>
        </main>

        <AnimatePresence>
          {expanded && (
            <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-3 sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={e => e.target === e.currentTarget && setExpanded(null)}>
              <motion.section layoutId={`tile-${expanded}`} role="dialog" aria-modal="true" aria-label={TITLES[expanded]}
                className="tile max-h-[calc(100vh-24px)] w-[min(920px,100%)] overflow-y-auto p-6">
                <header className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="m-0 text-xl font-semibold tracking-tight">{TITLES[expanded]}</h2>
                  <button className="obtn !h-8 !w-8 justify-center !p-0" onClick={() => setExpanded(null)} aria-label="Close" autoFocus><X size={16} /></button>
                </header>
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.15 } }}><Expanded id={expanded} /></motion.div>
              </motion.section>
            </motion.div>
          )}
        </AnimatePresence>

        <Dock route={route} onPick={go}
          items={[['home', 'Home', LayoutGrid], ['revenue', 'Revenue', Wallet], ['customers', 'Customers', Users], ['activity', 'Activity', ActivityIcon, isLive ? null : null], ['settings', 'Settings', Settings]]}
          extras={[['theme', light ? 'Dark theme' : 'Light theme', light ? Moon : Sun, () => setLight(l => !l)]]} />
      </ToastProvider>
    </MotionConfig>
  );
}
