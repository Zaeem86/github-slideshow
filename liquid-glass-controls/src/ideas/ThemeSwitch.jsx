// Theme Switch: a liquid knob that stretches with its speed as it slides between moon and sun.
import { useEffect, useState } from 'react';
import { animate, motion, useMotionValue, useTransform, useVelocity } from 'framer-motion';

const W = 232, H = 84, K = 66, PAD = 9;
const SPAN = W - K - PAD * 2;
const STARS = [[30, 26, 2], [52, 54, 1.6], [70, 22, 1.4], [92, 44, 2.2], [40, 62, 1.2], [110, 30, 1.4]];

export default function ThemeSwitch() {
  const [lunar, setLunar] = useState(true);
  const x = useMotionValue(SPAN);
  const speed = useVelocity(x);
  const stretch = useTransform(speed, v => Math.min(Math.abs(v) / 45, 24)); // faster = longer knob
  const knobW = useTransform(stretch, s => K + s);
  const knobH = useTransform(stretch, s => K - s * 0.28);
  const knobX = useTransform([x, stretch], ([v, s]) => v - (speed.get() > 0 ? s : 0));
  const night = useTransform(x, [0, SPAN], [0, 1]);
  const day = useTransform(night, n => 1 - n);
  const spin = useTransform(night, n => (1 - n) * -135);

  useEffect(() => { animate(x, lunar ? SPAN : 0, { type: 'spring', stiffness: 210, damping: 22 }); }, [lunar, x]);

  return (
    <div className="rig">
      <div className="hint mode-title" style={{ transform: 'translateY(-78px)' }} aria-hidden="true">
        <motion.span style={{ opacity: night }}>Lunar Eclipse</motion.span>
        <motion.span style={{ opacity: day }}>Solar Quartz</motion.span>
      </div>
      <button className="glass center theme" style={{ width: W, height: H }} role="switch" aria-checked={lunar}
        aria-label="Dark theme" onClick={() => setLunar(l => !l)}>
        <motion.span className="sky night" style={{ opacity: night }} />
        <motion.span className="sky day" style={{ opacity: day }} />
        <motion.span className="stars" style={{ opacity: night }} aria-hidden="true">
          {STARS.map(([l, t, s], i) => <i key={i} style={{ left: l, top: t, width: s * 2, height: s * 2, animationDelay: `${i * 0.4}s` }} />)}
        </motion.span>
        <motion.b className="mode-word" style={{ opacity: night, left: 34 }}>Lunar</motion.b>
        <motion.b className="mode-word gold" style={{ opacity: day, right: 30 }}>Solar</motion.b>

        <motion.span className="knob" style={{ x: knobX, width: knobW, height: knobH, left: PAD }}>
          <motion.svg viewBox="0 0 40 40" width="36" height="36" style={{ opacity: night, rotate: spin }} className="celestial" aria-hidden="true">
            <defs><mask id="crescent"><rect width="40" height="40" fill="#fff" /><circle cx="27" cy="15" r="11" fill="#000" /></mask></defs>
            <circle cx="20" cy="20" r="13" fill="#f3efe2" mask="url(#crescent)" />
          </motion.svg>
          <motion.svg viewBox="0 0 40 40" width="40" height="40" style={{ opacity: day }} className="celestial sun" aria-hidden="true">
            <g stroke="#ffc53d" strokeWidth="2.4" strokeLinecap="round">
              {Array.from({ length: 8 }, (_, i) => <line key={i} x1="20" y1="3.5" x2="20" y2="8" transform={`rotate(${i * 45} 20 20)`} />)}
            </g>
            <circle cx="20" cy="20" r="8.5" fill="url(#sunfill)" />
            <defs><radialGradient id="sunfill" cx=".38" cy=".35"><stop offset="0" stopColor="#fff3b8" /><stop offset=".55" stopColor="#ffc53d" /><stop offset="1" stopColor="#f08c00" /></radialGradient></defs>
          </motion.svg>
        </motion.span>
      </button>
    </div>
  );
}
