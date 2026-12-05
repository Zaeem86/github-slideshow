// Split Tabs: the active tab breaks away into its own blue glass pill;
// the tabs before and after it melt together into glass groups.
import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';

const TABS = ['Home', 'Cart', 'About', 'Services'];
const spring = { type: 'spring', stiffness: 420, damping: 34 };

export default function SplitTabs() {
  const [active, setActive] = useState('Cart');
  const i = TABS.indexOf(active);
  // up to three groups: before the active tab, the active tab, after it
  const groups = [
    { key: 'before', items: TABS.slice(0, i) },
    { key: 'active', items: [active] },
    { key: 'after', items: TABS.slice(i + 1) }
  ].filter(g => g.items.length);

  const onKey = e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const next = TABS[(i + d + TABS.length) % TABS.length];
    setActive(next);
    requestAnimationFrame(() => document.getElementById(`split-${next}`)?.focus());
  };

  return (
    <LayoutGroup id="split">
      <nav className="split" aria-label="Main" onKeyDown={onKey}>
        <AnimatePresence mode="popLayout" initial={false}>
          {groups.map(g => (
            <motion.div key={g.key} layout className={`glass split-group ${g.key === 'active' ? 'blue' : ''}`}
              style={{ borderRadius: 16 }} transition={spring}
              initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
              {g.items.map(t => (
                <motion.button key={t} id={`split-${t}`} layoutId={`split-${t}`} layout="position" transition={spring}
                  className="split-tab" aria-current={t === active ? 'page' : undefined}
                  tabIndex={t === active ? 0 : -1} onClick={() => setActive(t)}>
                  {t}
                </motion.button>
              ))}
            </motion.div>
          ))}
        </AnimatePresence>
      </nav>
    </LayoutGroup>
  );
}
