import { useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Check, Copy } from 'lucide-react';
import PaymentCheckout from './PaymentCheckout.jsx';
import source from './PaymentCheckout.jsx?raw';

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <main>
        <h1>Payment Checkout <span>V3</span></h1>
        <p className="sub">Press Pay Now. Nothing is charged; it is a demo.</p>
        <PaymentCheckout />
        <Code src={source} file="PaymentCheckout.jsx" />
      </main>
    </MotionConfig>
  );
}

/* code panel with a tiny highlighter */
const TOKENS = /(\/\/.*$|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b(import|from|export|default|const|let|return|if|else|function|new|true|false|null|undefined)\b|(\b\d+(?:\.\d+)?\b)|(<\/?[A-Za-z][\w.]*)/gm;
const CLS = ['c', 's', 'k', 'n', 't'];
function highlight(src) {
  const out = [];
  let last = 0, m;
  TOKENS.lastIndex = 0;
  while ((m = TOKENS.exec(src))) {
    if (m.index > last) out.push(src.slice(last, m.index));
    out.push(<span key={m.index} className={`tk-${CLS[m.slice(1).findIndex(Boolean)]}`}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(src.slice(last));
  return out;
}

function Code({ src, file }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(src).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => {});
  return (
    <section className="code" aria-label={`${file} source`}>
      <header>
        <span className="lights" aria-hidden="true"><i /><i /><i /></span>
        <span className="file">{file}</span>
        <span className="meta">React · framer-motion · lucide-react</span>
        <button onClick={copy} className="copy-code">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy code'}</button>
      </header>
      <pre tabIndex={0}><code>{highlight(src)}</code></pre>
    </section>
  );
}
