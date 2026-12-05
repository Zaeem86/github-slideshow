import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { CommandPalette, PAGES, Sidebar, Topbar } from './components/shell.jsx';
import { Toast } from './components/ui.jsx';
import Overview from './pages/Overview.jsx';
import { Customers, Orders, Products } from './pages/Store.jsx';
import { Analytics, Coupons, Goals, Reviews, Subscriptions } from './pages/Grow.jsx';
import { CalendarPage, Roadmap, SettingsPage, Support, TeamRoles } from './pages/Team.jsx';

const VIEWS = {
  overview: Overview, orders: Orders, products: Products, customers: Customers,
  analytics: Analytics, subscriptions: Subscriptions, coupons: Coupons, reviews: Reviews, goals: Goals,
  support: Support, team: TeamRoles, roadmap: Roadmap, calendar: CalendarPage, settings: SettingsPage
};

const readHash = () => { const h = location.hash.slice(1); return VIEWS[h] ? h : 'overview'; };

function useRoute() {
  const [route, setRoute] = useState(readHash);
  useEffect(() => {
    const on = () => setRoute(readHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

function initialDark() {
  try { const s = localStorage.getItem('admin-theme'); if (s) return s === 'dark'; } catch { /* storage blocked */ }
  const attr = document.documentElement.dataset.theme;
  if (attr) return attr === 'dark';
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function App() {
  const route = useRoute();
  const navigate = id => { location.hash = id; };
  const [navOpen, setNavOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [dark, setDark] = useState(initialDark);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('admin-theme', dark ? 'dark' : 'light'); } catch { /* storage blocked */ }
  }, [dark]);

  useEffect(() => {
    const onKey = e => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setPalette(true); }
      else if (e.key === 'Escape') { setPalette(false); setNavOpen(false); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setNavOpen(false);
    scrollTo(0, 0);
    const name = PAGES.find(([id]) => id === route)?.[1] || 'Overview';
    document.title = `${name} · Halo Admin`;
  }, [route]);

  const Page = VIEWS[route];
  return (
    <MotionConfig reducedMotion="user">
      <div className="grid min-h-screen grid-rows-[auto_1fr] gap-3.5 p-3.5 nav:grid-cols-[250px_minmax(0,1fr)]">
        <Sidebar route={route} open={navOpen} onClose={() => setNavOpen(false)} />
        <Topbar onMenu={() => setNavOpen(true)} menuOpen={navOpen} onSearch={() => setPalette(true)}
          dark={dark} onTheme={() => setDark(d => !d)} go={navigate} />
        <main className="panel glass min-w-0 rounded-[24px] p-[clamp(16px,2.4vw,28px)]">
          <AnimatePresence mode="wait">
            <motion.div key={route}
              initial={{ opacity: 0, filter: 'blur(14px)', y: 10 }}
              animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
              exit={{ opacity: 0, filter: 'blur(10px)', y: -6 }}
              transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}>
              <Page go={navigate} />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} go={navigate} />
      <Toast />
    </MotionConfig>
  );
}
