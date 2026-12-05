// Pill Tabs: the active icon grows into a green glass pill with its label.
// The pill slides between tabs; the cart sits in its own glass bubble.
import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, useAnimate } from 'framer-motion';
import { Bell, Heart, House, Search, ShoppingCart } from 'lucide-react';

const TABS = [
  ['home', 'Home', House],
  ['search', 'Search', Search],
  ['saved', 'Saved', Heart],
  ['alerts', 'Alerts', Bell]
];
const spring = { type: 'spring', stiffness: 460, damping: 36 };

export default function PillTabs() {
  const [active, setActive] = useState('home');
  const [items, setItems] = useState(3);
  const [cart, animateCart] = useAnimate();

  const addToCart = () => {
    setItems(n => (n >= 9 ? 1 : n + 1));
    animateCart(cart.current, { rotate: [0, -14, 10, -6, 0], scale: [1, 1.08, 1] }, { duration: 0.5 });
  };
  const onKey = e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = TABS.findIndex(([id]) => id === active);
    const next = TABS[(i + d + TABS.length) % TABS.length][0];
    setActive(next);
    requestAnimationFrame(() => document.getElementById(`pill-${next}`)?.focus());
  };

  return (
    <div className="pill-row">
      <LayoutGroup id="pill">
        <motion.nav layout className="glass pill-bar" style={{ borderRadius: 999 }} aria-label="Main" onKeyDown={onKey} transition={spring}>
          {TABS.map(([id, label, Icon]) => {
            const on = id === active;
            return (
              <motion.button key={id} id={`pill-${id}`} layout transition={spring} className={`pill-tab ${on ? 'on' : ''}`}
                onClick={() => setActive(id)} aria-current={on ? 'page' : undefined} aria-label={label} tabIndex={on ? 0 : -1}>
                {on && <motion.span layoutId="pill-bg" className="pill-bg" style={{ borderRadius: 999 }} transition={spring} />}
                <Icon size={20} fill={on ? 'currentColor' : 'none'} className="pill-icon" />
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.span className="pill-label" initial={{ width: 0, opacity: 0, filter: 'blur(4px)' }}
                      animate={{ width: 'auto', opacity: 1, filter: 'blur(0px)' }} exit={{ width: 0, opacity: 0, filter: 'blur(4px)' }} transition={spring}>
                      {label}
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            );
          })}
        </motion.nav>
      </LayoutGroup>

      <button className="glass cart" onClick={addToCart} aria-label={`Cart, ${items} items. Add one.`}>
        <span ref={cart} className="cart-icon"><ShoppingCart size={22} /></span>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={items} className="badge" initial={{ scale: 0, y: 4 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0 }}
            transition={{ type: 'spring', stiffness: 600, damping: 18 }}>{items}</motion.span>
        </AnimatePresence>
      </button>
    </div>
  );
}
