"use client";
import "./mode-dial.css";

import { Chakra_Petch } from "next/font/google";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const chakra = Chakra_Petch({ subsets: ["latin"], weight: ["500", "600", "700"], style: ["normal", "italic"], variable: "--font-chakra", display: "swap" });

export type DialItem = {
  /** Short label on the dial's display (upper case). */
  short: string;
  title: string;
  desc: string;
  /** "#id" scrolls to a section of the page; anything else is a route. */
  href: string;
};

type Lang = "fi" | "en";
const TEXT = {
  fi: { kicker: "Valitse kohde", list: "Kohteet", open: "Avaa", hint: "Kierrä kiekkoa valitaksesi · paina avataksesi", aria: "Kohdevalitsin: ", keys: ". Nuolet vaihtavat, Enter avaa.", stage: "Pikavalinta" },
  en: { kicker: "Choose a destination", list: "Destinations", open: "Open", hint: "Turn the dial to choose · press it to open", aria: "Destination dial: ", keys: ". Arrows change, Enter opens.", stage: "Quick pick" }
} as const;

const STEP = 30;          // degrees per detent
const SP = 34;            // degrees between labels on the display drum
const SLICES = 16;        // slices that make the cylinder wall
const POLISHED = 5;       // upper slices are polished, the rest knurled

const pad = (n: number) => String(n).padStart(2, "0");

type Engine = { goTo: (i: number) => void; press: () => void; wake: () => void; destroy: () => void };

/**
 * The knob's mechanics, outside React: turning (drag with momentum, wheel, arrow keys), detent clicks,
 * the press, and the pointer-following tilt. React only renders; this reports the detent count.
 */
function attachDial(dial: HTMLElement, stage: HTMLElement, n: number, onStep: (k: number) => void, onPress: (k: number) => void): Engine {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rot = Array.from(dial.querySelectorAll<HTMLElement>(".dial-rot"));
  const mod = (i: number) => ((i % n) + n) % n;
  let angle = 0, k = 0, spin = 0, ac: AudioContext | null = null, pressTimer = 0;
  let drag: { a: number; x: number; y: number; t: number; moved: number; hist: [number, number][] } | null = null;
  const wheel = { acc: 0, t: 0 };

  const wake = () => {
    if (ac) return;
    try { ac = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)(); } catch { /* no audio */ }
  };
  // A soft mechanical click and a tiny vibration on every detent.
  const click = () => {
    try { navigator.vibrate?.(5); } catch { /* not supported */ }
    if (!ac) return;
    try {
      const now = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = "square"; o.frequency.setValueAtTime(2600, now); o.frequency.exponentialRampToValueAtTime(500, now + 0.014);
      f.type = "highpass"; f.frequency.value = 900;
      g.gain.setValueAtTime(0.03, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
      o.connect(f).connect(g).connect(ac.destination); o.start(now); o.stop(now + 0.035);
    } catch { /* ignore */ }
  };
  const setAngle = (a: number) => {
    angle = a;
    for (const el of rot) el.style.transform = `rotate(${a}deg)`;
    const nk = Math.round(a / STEP);
    if (nk !== k) { k = nk; onStep(k); click(); }
  };
  const snap = () => setAngle(Math.round(angle / STEP) * STEP);
  const step = (d: number) => setAngle(Math.round(angle / STEP) * STEP + d * STEP);
  const goTo = (i: number) => { let d = mod(i - mod(k)); if (d > n / 2) d -= n; step(d); };
  const press = () => {
    dial.classList.add("pressed");
    window.clearTimeout(pressTimer);
    pressTimer = window.setTimeout(() => { dial.classList.remove("pressed"); onPress(k); }, reduce ? 0 : 240);
  };
  const stopSpin = () => { if (spin) { cancelAnimationFrame(spin); spin = 0; dial.classList.remove("spinning"); } };
  const pointerAngle = (e: PointerEvent) => {
    const r = dial.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    wake(); stopSpin();
    drag = { a: pointerAngle(e), x: e.clientX, y: e.clientY, t: Date.now(), moved: 0, hist: [] };
    dial.setPointerCapture(e.pointerId);
    dial.classList.add("dragging");
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const a = pointerAngle(e);
    let d = a - drag.a; if (d > 180) d -= 360; if (d < -180) d += 360;
    drag.a = a;
    drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
    if (drag.moved > 6) {
      setAngle(angle + d);
      const now = performance.now();
      drag.hist.push([now, d]);
      while (drag.hist.length && now - drag.hist[0][0] > 90) drag.hist.shift();
    }
  };
  // Let go fast and it keeps spinning, then settles on a detent. A short tap presses.
  const up = () => {
    if (!drag) return;
    const g = drag; drag = null;
    dial.classList.remove("dragging");
    if (g.moved <= 6 && Date.now() - g.t < 600) return press();
    const t0 = performance.now();                                         // held still before letting go: no fling
    const h = g.hist.filter(x => t0 - x[0] <= 90), span = h.length > 1 ? h[h.length - 1][0] - h[0][0] : 0;
    let v = span > 10 ? h.reduce((s, x) => s + x[1], 0) / span : 0;          // degrees per ms
    v = Math.max(-2.2, Math.min(2.2, v));
    if (reduce || Math.abs(v) < 0.25) return snap();
    dial.classList.add("spinning");
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(40, now - last); last = now;
      setAngle(angle + v * dt);
      v *= Math.pow(0.994, dt);
      if (Math.abs(v) < 0.04) { stopSpin(); snap(); return; }
      spin = requestAnimationFrame(loop);
    };
    spin = requestAnimationFrame(loop);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault(); stopSpin();
    wheel.acc += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const now = Date.now();
    if (Math.abs(wheel.acc) >= 40 && now - wheel.t > 90) { step(Math.sign(wheel.acc)); wheel.acc = 0; wheel.t = now; }
  };
  const key = (e: KeyboardEvent) => {
    wake(); stopSpin();
    if (e.key === "ArrowRight" || e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") step(-1);
    else if (e.key === "Home") goTo(0);
    else if (e.key === "End") goTo(n - 1);
    else if (e.key === "Enter" || e.key === " ") press();
    else return;
    e.preventDefault();
  };
  // The knob tilts towards the mouse and the light slides across the brushed metal.
  const tilt = (e: PointerEvent) => {
    if (drag || reduce || e.pointerType !== "mouse") return;
    const r = dial.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / r.width));
    const y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / r.height));
    dial.style.setProperty("--ry", (x * 9).toFixed(2) + "deg");
    dial.style.setProperty("--rx", (-y * 7).toFixed(2) + "deg");
    dial.style.setProperty("--glint", (200 + x * 35).toFixed(1) + "deg");
  };
  const untilt = () => { for (const p of ["--ry", "--rx", "--glint"]) dial.style.removeProperty(p); };

  dial.addEventListener("pointerdown", down);
  dial.addEventListener("pointermove", move);
  dial.addEventListener("pointerup", up);
  dial.addEventListener("pointercancel", up);
  dial.addEventListener("wheel", onWheel, { passive: false });
  dial.addEventListener("keydown", key);
  stage.addEventListener("pointermove", tilt);
  stage.addEventListener("pointerleave", untilt);
  return {
    goTo, press, wake,
    destroy() {
      stopSpin(); window.clearTimeout(pressTimer);
      dial.removeEventListener("pointerdown", down);
      dial.removeEventListener("pointermove", move);
      dial.removeEventListener("pointerup", up);
      dial.removeEventListener("pointercancel", up);
      dial.removeEventListener("wheel", onWheel);
      dial.removeEventListener("keydown", key);
      stage.removeEventListener("pointermove", tilt);
      stage.removeEventListener("pointerleave", untilt);
      ac?.close().catch(() => {});
    }
  };
}

/**
 * A large 3D rotary knob (machined aluminium, knurled side, glass display) set in a carbon-fibre console.
 * Turn it (drag with momentum, wheel, arrow keys) to choose an item; press it (tap, Enter, the Open button) to open it.
 */
export function ModeDial({ items, lang, onSection }: { items: DialItem[]; lang: Lang; onSection: (id: string) => void }) {
  const router = useRouter();
  const N = items.length;
  const mod = (i: number) => ((i % N) + N) % N;
  const t = TEXT[lang];
  const stageRef = useRef<HTMLElement>(null);
  const dialRef = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [k, setK] = useState(0);              // detent count (not wrapped): drives the display drum
  const index = mod(k);

  // Opening goes through a ref so the engine always sees the current items and handlers.
  const openRef = useRef<(k: number) => void>(() => {});
  useEffect(() => {
    openRef.current = (kk: number) => {
      const href = items[((kk % N) + N) % N].href;
      if (href.startsWith("#")) onSection(href.slice(1));
      else router.push(href);
    };
  });
  useEffect(() => {
    const e = attachDial(dialRef.current!, stageRef.current!, N, setK, kk => openRef.current(kk));
    engine.current = e;
    return () => { e.destroy(); engine.current = null; };
  }, [N]);

  const item = items[index];
  const slots = [];
  for (let s = k - 3; s <= k + 3; s++) slots.push(s);

  return <section ref={stageRef} className={`dial-stage ${chakra.variable}`} aria-label={t.stage}>
    <div className="home-wrap dial-grid">
      <p className="dial-kicker">{t.kicker}</p>
      <nav className="dial-list" id="dialList" aria-label={t.list}>
        {items.map((it, i) => <a key={i} href={it.href} className={i === index ? "on" : ""} aria-current={i === index ? "true" : "false"}
          onClick={e => {
            e.preventDefault();
            const en = engine.current;
            if (!en) return;
            en.wake();
            if (i === index) return en.press();
            en.goTo(i);
            window.setTimeout(() => en.press(), 450);
          }}><span className="n">{pad(i + 1)}</span><span>{it.title}</span></a>)}
      </nav>
      <div className="dial-scene">
        {/* className stays fixed: the engine adds dragging / spinning / pressed itself */}
        <div ref={dialRef} id="dial" className="dial"
          tabIndex={0} role="slider" aria-valuemin={1} aria-valuemax={N} aria-valuenow={index + 1} aria-valuetext={item.title} aria-label={t.aria + item.title + t.keys}>
          <div className="dial-plate" />
          <div className="dial-shadow" />
          {Array.from({ length: SLICES }, (_, n) => {
            const s = SLICES - n, f = s / SLICES;
            return <div key={s} className={`dial-slice${s <= POLISHED ? " polish" : ""}`}
              style={{ transform: `translateZ(calc(var(--dd) * -${f.toFixed(4)}))`, filter: `brightness(${(1 - f * 0.45).toFixed(3)})` }}>
              <div className="knurl dial-rot" />
            </div>;
          })}
          <div className="dial-top">
            <div className="dial-ticks dial-rot" />
            <div className="dial-glass">
              <div className="dial-dots">{items.map((_, i) => <i key={i} className={i === index ? "on" : ""} />)}</div>
              <div className="dial-screen" id="dialScreen">
                <div className="dial-drum" style={{ transform: `translateZ(calc(var(--ds) * -.2)) rotateX(${k * SP}deg)` }}>
                  {slots.map(s => <span key={s} className={s === k ? "cur" : ""}
                    style={{ transform: `rotateX(${-s * SP}deg) translateZ(calc(var(--ds) * .2))`, opacity: Math.abs(s - k) > 1 ? 0.28 : undefined }}>{items[mod(s)].short}</span>)}
                </div>
              </div>
              <div className="dial-line" />
              <div className="dial-num">{pad(index + 1)} / {pad(N)}</div>
            </div>
          </div>
          <div className="dial-mark" />
        </div>
      </div>
      <div className="dial-info" aria-live="polite">
        <h2 id="dialTitle">{item.title}</h2>
        <p>{item.desc}</p>
        <button className="dial-open" type="button" id="dialOpen" onClick={() => { engine.current?.wake(); engine.current?.press(); }}><i /><span>{t.open}</span></button>
      </div>
      <p className="dial-hint">{t.hint}</p>
    </div>
  </section>;
}
