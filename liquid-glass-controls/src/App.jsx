import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, Copy, LayoutGrid } from 'lucide-react';
import { GooDefs } from './shared.jsx';
import LiquidCopy from './ideas/LiquidCopy.jsx';
import HoldToDelete from './ideas/HoldToDelete.jsx';
import SlideToPay from './ideas/SlideToPay.jsx';
import VoiceNote from './ideas/VoiceNote.jsx';
import ElasticVolume from './ideas/ElasticVolume.jsx';
import ShareBloom from './ideas/ShareBloom.jsx';
import LiveSearch from './ideas/LiveSearch.jsx';
import CartStepper from './ideas/CartStepper.jsx';
import ThemeSwitch from './ideas/ThemeSwitch.jsx';

const SOURCES = import.meta.glob('./ideas/*.jsx', { query: '?raw', import: 'default', eager: true });

export const IDEAS = [
  ['copy', 'Liquid Copy', 'Tap it. A chip splits off like a cell.', LiquidCopy, 'LiquidCopy.jsx'],
  ['hold', 'Hold to Delete', 'Press and hold. Let go early to cancel.', HoldToDelete, 'HoldToDelete.jsx'],
  ['slide', 'Slide to Pay', 'Drag the puck all the way, then let go.', SlideToPay, 'SlideToPay.jsx'],
  ['voice', 'Voice Note', 'Tap to record, tap again to send.', VoiceNote, 'VoiceNote.jsx'],
  ['volume', 'Elastic Volume', 'Drag. Pull past either end to stretch it.', ElasticVolume, 'ElasticVolume.jsx'],
  ['share', 'Share Bloom', 'Tap Share, then pick an orb.', ShareBloom, 'ShareBloom.jsx'],
  ['search', 'Live Search', 'Open it and type, e.g. "glass". Enter to search.', LiveSearch, 'LiveSearch.jsx'],
  ['cart', 'Cart Stepper', 'Add, step up and down, tap the total.', CartStepper, 'CartStepper.jsx'],
  ['theme', 'Theme Switch', 'Flip between moon and sun.', ThemeSwitch, 'ThemeSwitch.jsx']
];

const readHash = () => {
  const h = location.hash.slice(1);
  return h === 'all' || IDEAS.some(([id]) => id === h) ? h : 'copy';
};

export default function App() {
  const [route, setRoute] = useState(readHash);
  useEffect(() => {
    const on = () => setRoute(readHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  const index = IDEAS.findIndex(([id]) => id === route);
  const go = i => { location.hash = IDEAS[(i + IDEAS.length) % IDEAS.length][0]; };
  useEffect(() => {
    const k = e => {
      if (e.target !== document.body || index < 0) return;
      if (e.key === 'ArrowRight') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  useEffect(() => { document.title = `${index < 0 ? 'All 9' : IDEAS[index][1]} · Smoked Glass`; scrollTo(0, 0); }, [index]);

  return (
    <MotionConfig reducedMotion="user">
      <GooDefs />
      <header className="top">
        <a href="#copy" className="brand"><span className="logo" />Smoked Glass</a>
        <nav className="dots" aria-label="Controls">
          {IDEAS.map(([id, name], i) => (
            <a key={id} href={`#${id}`} aria-label={name} aria-current={id === route ? 'page' : undefined} className={i <= index ? 'on' : ''} />
          ))}
        </nav>
        <a href="#all" className={`all ${route === 'all' ? 'on' : ''}`} aria-current={route === 'all' ? 'page' : undefined}><LayoutGrid size={15} />All 9</a>
      </header>

      <AnimatePresence mode="wait">
        <motion.main key={route} initial={{ opacity: 0, y: 12, filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -8, filter: 'blur(6px)' }} transition={{ duration: 0.3 }}>
          {route === 'all' ? <Grid /> : <Single i={index} go={go} />}
        </motion.main>
      </AnimatePresence>
    </MotionConfig>
  );
}

function Single({ i, go }) {
  const [id, name, hint, Comp, file] = IDEAS[i];
  return (
    <>
      <p className="count">{String(i + 1).padStart(2, '0')} / 09</p>
      <h1>{name}</h1>
      <p className="sub">{hint}</p>
      <section className="stage" aria-label={`${name} demo`}>
        <button className="nav prev" onClick={() => go(i - 1)} aria-label="Previous control"><ArrowLeft size={18} /></button>
        <Comp key={id} />
        <button className="nav next" onClick={() => go(i + 1)} aria-label="Next control"><ArrowRight size={18} /></button>
      </section>
      <Code file={file} />
    </>
  );
}

function Grid() {
  return (
    <>
      <h1>Smoked Optical Glass</h1>
      <p className="sub">All nine, live. Open one to see its code.</p>
      <div className="grid">
        {IDEAS.map(([id, name, , Comp]) => (
          <section key={id} className="cell" aria-label={name}>
            <a href={`#${id}`} className="cell-title">{name}<ArrowRight size={14} /></a>
            <div className="cell-stage"><Comp /></div>
          </section>
        ))}
      </div>
    </>
  );
}

/* ---------- code panel with a tiny highlighter ---------- */
const TOKENS = /(\/\/.*$|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b(import|from|export|default|const|let|return|if|else|function|new|true|false|null|undefined)\b|(\b\d+(?:\.\d+)?\b)|(<\/?[A-Za-z][\w.]*)/gm;
const CLS = ['c', 's', 'k', 'n', 't'];

function highlight(src) {
  const out = [];
  let last = 0, m;
  TOKENS.lastIndex = 0;
  while ((m = TOKENS.exec(src))) {
    if (m.index > last) out.push(src.slice(last, m.index));
    const g = m.slice(1).findIndex(Boolean);
    out.push(<span key={m.index} className={`tk-${CLS[g]}`}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(src.slice(last));
  return out;
}

function Code({ file }) {
  const src = SOURCES[`./ideas/${file}`] || '';
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(src).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => {});
  };
  return (
    <section className="code" aria-label={`${file} source`}>
      <header>
        <span className="lights" aria-hidden="true"><i /><i /><i /></span>
        <span className="file">{file}</span>
        <span className="meta">React · framer-motion · {src.split('\n').length} lines</span>
        <button onClick={copy} className="copy-code">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy code'}</button>
      </header>
      <pre tabIndex={0}><code>{highlight(src)}</code></pre>
    </section>
  );
}
