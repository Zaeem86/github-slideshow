// Payment Checkout V3: Pay Now → the button folds into a square, flies to the centre and opens
// into a pulsing verification portal → green check, confetti, receipt.
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useMotionValueEvent, useTransform } from 'framer-motion';
import { Check, ChevronDown, CreditCard, FileText, Loader2, Lock, RotateCcw, ShieldCheck } from 'lucide-react';

const AMOUNT = 1299;
const inr = n => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHODS = [
  { id: 'visa', brand: 'VISA', label: '•••• •••• •••• 4242', short: 'Visa •••• 4242' },
  { id: 'mc', brand: 'MC', label: '•••• •••• •••• 8812', short: 'Mastercard •••• 8812' },
  { id: 'upi', brand: 'UPI', label: 'rae@okbank', short: 'UPI · rae@okbank' }
];
const ease = [0.22, 1, 0.36, 1];

export default function PaymentCheckout() {
  // idle → processing → fold → verify → success
  const [phase, setPhase] = useState('idle');
  const [method, setMethod] = useState(METHODS[0]);

  const pay = () => {
    if (phase !== 'idle') return;
    setPhase('processing');
    setTimeout(() => setPhase('fold'), 1100);
    setTimeout(() => setPhase('verify'), 1650);
  };
  const reset = () => setPhase('idle');

  return (
    <div className="card" aria-live="polite">
      <AnimatePresence>
        {['idle', 'processing', 'fold'].includes(phase) && (
          <CheckoutForm key="form" phase={phase} method={method} setMethod={setMethod} onPay={pay} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {phase === 'verify' && <Verify key="verify" onDone={() => setPhase('success')} />}
      </AnimatePresence>
      <AnimatePresence>
        {phase === 'success' && <Success key="success" method={method} onReset={reset} />}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- 1. the form ---------------- */
function CheckoutForm({ phase, method, setMethod, onPay }) {
  const [open, setOpen] = useState(false);
  const busy = phase !== 'idle';
  const folded = phase === 'fold';
  return (
    <motion.div className="form" exit={{ opacity: 0, transition: { duration: 0.2 } }}>
      <motion.div className="form-body" animate={{ opacity: folded ? 0 : 1, filter: folded ? 'blur(10px)' : 'blur(0px)', scale: folded ? 0.97 : 1 }}
        transition={{ duration: 0.45, ease }}>
        <header className="row between">
          <h2>Payment Checkout</h2>
          <Lock size={17} className="dim" aria-label="Secure" />
        </header>

        <p className="label">Pay with</p>
        <div className="method-wrap">
        <button className="method" onClick={() => setOpen(o => !o)} disabled={busy} aria-expanded={open} aria-controls="methods">
          <Brand b={method.brand} />
          <span className="mono">{method.label}</span>
          <motion.span className="chev" animate={{ rotate: open ? 180 : 0 }}><ChevronDown size={17} /></motion.span>
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.ul id="methods" className="methods" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease }}>
              {METHODS.map(m => (
                <li key={m.id}>
                  <button onClick={() => { setMethod(m); setOpen(false); }} aria-pressed={m.id === method.id}>
                    <Brand b={m.brand} /><span className="mono">{m.label}</span>{m.id === method.id && <Check size={16} className="tick" />}
                  </button>
                </li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>
        </div>

        <p className="label">Amount</p>
        <p className="amount">{inr(AMOUNT)}</p>

        <div className="summary">
          <p className="summary-title">Order Summary</p>
          <p className="row between"><span className="dim">Aurora headphones × 1</span><span>{inr(1199)}</span></p>
          <p className="row between"><span className="dim">Express delivery</span><span>{inr(100)}</span></p>
          <p className="row between total"><span>Total</span><span>{inr(AMOUNT)}</span></p>
        </div>
      </motion.div>

      {/* the button keeps the same layoutId as the portal's core tile, so it flies there */}
      <div className="pay-slot">
        <motion.button layoutId="core" className={`pay ${folded ? 'folded' : ''}`} onClick={onPay} disabled={busy}
          style={{ borderRadius: folded ? 16 : 14 }} transition={{ layout: { duration: 0.45, ease } }}
          aria-label={busy ? 'Processing payment' : `Pay ${inr(AMOUNT)} now`}>
          <AnimatePresence mode="popLayout" initial={false}>
            {phase === 'idle' && <motion.span key="a" className="row" {...swap}><Lock size={16} />Pay Now</motion.span>}
            {phase === 'processing' && <motion.span key="b" className="row" {...swap}><Loader2 size={16} className="spin" />Processing…</motion.span>}
          </AnimatePresence>
        </motion.button>
      </div>
    </motion.div>
  );
}
const swap = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -8 }, transition: { duration: 0.2 } };

function Brand({ b }) {
  if (b === 'MC') return <span className="brand mc" aria-label="Mastercard"><i /><i /></span>;
  return <span className={`brand ${b.toLowerCase()}`}>{b}</span>;
}

/* ---------------- 2. the verification portal ---------------- */
const RINGS = [300, 236, 176, 124];
const R = 52, C = 2 * Math.PI * R;

function Verify({ onDone }) {
  const progress = useMotionValue(0);
  const [pct, setPct] = useState(0);
  const [done, setDone] = useState(false);
  useMotionValueEvent(progress, 'change', v => setPct(Math.round(v)));
  const dash = useTransform(progress, v => C * (1 - v / 100));

  useEffect(() => {
    const ctl = animate(progress, 100, {
      duration: 3.4, ease: [0.4, 0, 0.3, 1], delay: 0.5,
      onComplete: () => { setDone(true); setTimeout(onDone, 900); }
    });
    return () => ctl.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const secure = pct >= 78;
  return (
    <motion.div className="portal" exit={{ opacity: 0, transition: { duration: 0.35 } }}>
      {RINGS.map((s, i) => (
        <motion.span key={s} className="ring" style={{ width: s, height: s, '--a': 0.1 + i * 0.07 }}
          initial={{ scale: 0, opacity: 0 }}
          animate={done ? { scale: 0.2, opacity: 0, transition: { duration: 0.6, delay: i * 0.05, ease: [0.7, 0, 0.84, 0] } }
            : { scale: [0, 1.06, 1], opacity: 1, transition: { duration: 0.9, delay: 0.15 + (RINGS.length - i) * 0.08, ease } }} />
      ))}
      {/* a slow breathing pulse travelling outwards */}
      {!done && <motion.span className="ring pulse" style={{ width: 124, height: 124 }} animate={{ scale: [1, 2.5], opacity: [0.5, 0] }}
        transition={{ duration: 2, repeat: Infinity, ease: 'easeOut', delay: 0.8 }} />}

      <svg className="arc" width="132" height="132" viewBox="0 0 132 132" aria-hidden="true">
        <circle cx="66" cy="66" r={R} className="arc-track" />
        <motion.circle cx="66" cy="66" r={R} className="arc-fill" strokeDasharray={C} style={{ strokeDashoffset: dash }}
          animate={{ stroke: secure ? '#22c55e' : '#7c5cff' }} transition={{ duration: 0.4 }} />
      </svg>

      <motion.div layoutId="core" className="core" style={{ borderRadius: 18 }} transition={{ layout: { duration: 0.55, ease } }}
        animate={{ backgroundColor: done ? '#16a34a' : secure ? '#4f46e5' : '#6d4aff' }}>
        <AnimatePresence mode="popLayout" initial={false}>
          {done ? <motion.span key="ok" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}><Check size={26} strokeWidth={3} /></motion.span>
            : secure ? <motion.span key="sh" {...swap}><ShieldCheck size={24} /></motion.span>
            : pct > 0 ? <motion.span key="lk" {...swap}><Lock size={22} /></motion.span>
            : <motion.span key="cc" {...swap}><CreditCard size={22} /></motion.span>}
        </AnimatePresence>
      </motion.div>

      <motion.div className="portal-text" initial={{ opacity: 0, y: 6 }} animate={{ opacity: done ? 0 : 1, y: 0 }} transition={{ delay: done ? 0 : 0.6 }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={secure ? 's' : 'v'} className={secure ? 'ok' : ''} {...swap}>{secure ? 'Secure connection' : 'Verifying payment'}</motion.p>
        </AnimatePresence>
        <p className="pct mono">{pct}%</p>
      </motion.div>
    </motion.div>
  );
}

/* ---------------- 3. success ---------------- */
const COLORS = ['#22c55e', '#7c5cff', '#38bdf8', '#f472b6', '#facc15', '#fb923c'];

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 42 }, (_, i) => {
    const a = Math.random() * Math.PI * 2, v = 70 + Math.random() * 120;
    return { i, x: Math.cos(a) * v, y: Math.sin(a) * v, c: COLORS[i % COLORS.length], s: 4 + Math.random() * 4, r: Math.random() * 540 - 270, round: i % 3 === 0 };
  }), []);
  return bits.map(b => (
    <motion.i key={b.i} className="bit" style={{ width: b.s, height: b.round ? b.s : b.s * 0.5, background: b.c, borderRadius: b.round ? '50%' : 2 }}
      initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
      animate={{ x: b.x * 1.2, y: [0, b.y, b.y + 90], opacity: [1, 1, 0], rotate: b.r }}
      transition={{ duration: 1.8, ease: [0.15, 0.6, 0.4, 1], times: [0, 0.45, 1] }} />
  ));
}

function Success({ method, onReset }) {
  const [details, setDetails] = useState(false);
  const shown = useMotionValue(0);
  const [amount, setAmount] = useState(0);
  useMotionValueEvent(shown, 'change', v => setAmount(v));
  useEffect(() => { const c = animate(shown, AMOUNT, { duration: 1.1, delay: 0.35, ease }); return () => c.stop(); }, [shown]);
  const order = useMemo(() => `ORD-${Math.floor(40000 + Math.random() * 9999)}`, []);
  const when = new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <motion.div className="success" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, filter: 'blur(8px)' }}>
      <div className="badge-wrap">
        <Confetti />
        <span className="orbit" aria-hidden="true"><i /><i /><i /><i /></span>
        <motion.span className="halo" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.6, ease }} />
        <motion.span className="halo two" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.6, delay: 0.08, ease }} />
        <motion.span className="badge" initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 16 }}>
          <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true">
            <motion.path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
              initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.15 }} />
          </svg>
        </motion.span>
      </div>

      <motion.div className="success-copy" initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.08, delayChildren: 0.25 } } }}>
        <motion.h2 variants={rise}>Payment Successful</motion.h2>
        <motion.p variants={rise} className="paid mono">{inr(Math.round(amount * 100) / 100)}</motion.p>
        <motion.p variants={rise} className="confirmed">Order Confirmed</motion.p>
        <motion.p variants={rise} className="dim small">Thank you for your purchase</motion.p>
      </motion.div>

      <AnimatePresence initial={false}>
        {details && (
          <motion.dl className="receipt" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease }}>
            {[['Order', order], ['Paid with', method.short], ['Date', when], ['Status', 'Paid']].map(([k, v]) => (
              <div key={k} className="row between"><dt className="dim">{k}</dt><dd className={k === 'Status' ? 'ok' : ''}>{v}</dd></div>
            ))}
          </motion.dl>
        )}
      </AnimatePresence>

      <motion.div className="success-actions" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }}>
        <button className="ghost" onClick={() => setDetails(d => !d)} aria-expanded={details}><FileText size={15} />{details ? 'Hide details' : 'View Order Details'}</button>
        <button className="link" onClick={onReset}><RotateCcw size={13} />New payment</button>
      </motion.div>
    </motion.div>
  );
}
const rise = { h: { opacity: 0, y: 12, filter: 'blur(6px)' }, s: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.45, ease } } };
