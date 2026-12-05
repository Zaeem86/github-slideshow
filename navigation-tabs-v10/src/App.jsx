import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, Copy, LayoutGrid } from 'lucide-react';
import SplitTabs from './ideas/SplitTabs.jsx';
import PillTabs from './ideas/PillTabs.jsx';
import NotchDock from './ideas/NotchDock.jsx';

const SOURCES = import.meta.glob('./ideas/*.jsx', { query: '?raw', import: 'default', eager: true });
const IDEAS = [
  ['split', 'Split Tabs', 'The active tab breaks away; the rest melt into groups.', SplitTabs, 'SplitTabs.jsx', 'tv'],
  ['pill', 'Pill Tabs', 'The active icon grows into a labelled pill. Tap the cart to add one.', PillTabs, 'PillTabs.jsx', 'tv'],
  ['notch', 'Notch Dock', 'The active icon floats up; the bar curves under it.', NotchDock, 'NotchDock.jsx', 'shelf']
];
const readHash = () => { const h = location.hash.slice(1); return h === 'all' || IDEAS.some(([id]) => id === h) ? h : 'split'; };

/* a warm living room, drawn in CSS, so the glass has something to blur */
function Scene({ children, tall }) {
  return (
    <div className={`scene ${tall ? 'tall' : ''}`}>
      <i className="shelf left" /><i className="shelf right" /><i className="tv" /><i className="cabinet" /><i className="speaker" /><i className="plant" />
      <div className="scene-ui">{children}</div>
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState(readHash);
  useEffect(() => { const on = () => setRoute(readHash()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  const index = IDEAS.findIndex(([id]) => id === route);
  const go = i => { location.hash = IDEAS[(i + IDEAS.length) % IDEAS.length][0]; };
  useEffect(() => { document.title = `${index < 0 ? 'All 3' : IDEAS[index][1]} · Navigation Tabs V10`; }, [index]);

  return (
    <MotionConfig reducedMotion="user">
      <header className="top">
        <a href="#split" className="brand">Navigation Tabs <b>V10</b></a>
        <nav className="dots" aria-label="Ideas">
          {IDEAS.map(([id, name], i) => <a key={id} href={`#${id}`} aria-label={name} aria-current={id === route ? 'page' : undefined} className={i <= index ? 'on' : ''} />)}
        </nav>
        <a href="#all" className={`all ${route === 'all' ? 'on' : ''}`}><LayoutGrid size={15} />All 3</a>
      </header>
      <AnimatePresence mode="wait">
        <motion.main key={route} initial={{ opacity: 0, y: 10, filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -6, filter: 'blur(6px)' }} transition={{ duration: 0.3 }}>
          {route === 'all' ? (
            <>
              <h1>All three, together</h1>
              <p className="sub">Like the video: on the screen and on the shelf.</p>
              <Scene tall><div className="stack"><SplitTabs /><PillTabs /><div className="on-shelf"><NotchDock /></div></div></Scene>
            </>
          ) : <Single i={index} go={go} />}
        </motion.main>
      </AnimatePresence>
    </MotionConfig>
  );
}

function Single({ i, go }) {
  const [id, name, hint, Comp, file, place] = IDEAS[i];
  return (
    <>
      <p className="count">{String(i + 1).padStart(2, '0')} / 03</p>
      <h1>{name}</h1>
      <p className="sub">{hint}</p>
      <div className="stage-wrap">
        <button className="nav prev" onClick={() => go(i - 1)} aria-label="Previous idea"><ArrowLeft size={18} /></button>
        <Scene><div className={place === 'shelf' ? 'on-shelf' : 'on-tv'}><Comp key={id} /></div></Scene>
        <button className="nav next" onClick={() => go(i + 1)} aria-label="Next idea"><ArrowRight size={18} /></button>
      </div>
      <Code file={file} />
    </>
  );
}

const TOKENS = /(\/\/.*$|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b(import|from|export|default|const|let|return|if|else|function|new|true|false|null|undefined)\b|(\b\d+(?:\.\d+)?\b)|(<\/?[A-Za-z][\w.]*)/gm;
const CLS = ['c', 's', 'k', 'n', 't'];
function highlight(src) {
  const out = []; let last = 0, m; TOKENS.lastIndex = 0;
  while ((m = TOKENS.exec(src))) {
    if (m.index > last) out.push(src.slice(last, m.index));
    out.push(<span key={m.index} className={`tk-${CLS[m.slice(1).findIndex(Boolean)]}`}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(src.slice(last));
  return out;
}
function Code({ file }) {
  const src = SOURCES[`./ideas/${file}`] || '';
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(src).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => {});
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
