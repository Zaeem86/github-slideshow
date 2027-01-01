"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type CSSProperties } from "react";
import "@fontsource/orbitron/900.css";
import { HOLO_THEMES, type HoloTheme } from "@/lib/backdrop";
import type { Scene } from "@/lib/hologram-scene";

/**
 * The hologram behind a page. Where the page has a `[data-holo-anchor]` area, the sphere sits there with
 * the assistant's name in it (click for a pulse, drag to turn it); elsewhere it is dimmed and unnamed.
 */
export function Hologram({ theme, name, className }: { theme: HoloTheme; name: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLSpanElement>(null);
  const relayout = useRef<() => void>(() => {});
  const path = usePathname();

  useEffect(() => {
    const el = box.current!, label = word.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canvas = document.createElement("canvas");
    el.prepend(canvas);
    let scene: Scene | null = null, gone = false, frame = 0, last = performance.now();
    const rot = { x: 0.12, y: 0, tx: 0, ty: 0, cx: 0, cy: 0 };
    let down: { id: number; x: number; y: number; moved: boolean } | null = null;

    const draw = (dt: number) => scene?.render(dt, rot.x + rot.cx, rot.y + rot.cy);

    function layout() {
      const width = el.clientWidth, height = el.clientHeight;
      if (!width || !height) return;
      const anchor = document.querySelector("[data-holo-anchor]");
      let cx = width / 2, cy = height / 2, unit = Math.min(width / 5.5, height / 5.1, 170);
      if (anchor) {
        const a = anchor.getBoundingClientRect(), b = el.getBoundingClientRect();
        // a fixed background keeps the sphere where the anchor is before any scrolling
        const scrolled = getComputedStyle(el).position === "fixed" ? window.scrollY : 0;
        cx = a.left + a.width / 2 - b.left;
        cy = a.top + a.height / 2 - b.top + scrolled;
        unit = Math.min(width / 4.2, a.height / 2.6, 150);
      }
      el.toggleAttribute("data-dim", !anchor);
      const radius = unit * 1.02;
      label.style.left = `${cx}px`;
      label.style.top = `${cy}px`;
      label.style.fontSize = `${radius * 0.72}px`;
      const wide = label.scrollWidth;
      if (wide > radius * 1.8) label.style.fontSize = `${(radius * 0.72 * radius * 1.8) / wide}px`;
      scene?.resize(width, height, cx, cy, unit);
      if (still) draw(0);
    }

    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (now - last < 31) return; // about 30 frames a second is plenty behind a page
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const ease = 1 - Math.exp(-dt * 5);
      rot.cx += (rot.tx - rot.cx) * ease;
      rot.cy += (rot.ty - rot.cy) * ease;
      if (!down) rot.x += (0.12 - rot.x) * (1 - Math.exp(-dt * 0.8));
      draw(dt);
    }

    const onAnchor = (e: PointerEvent) => e.target instanceof Element && !!e.target.closest("[data-holo-anchor]");
    const pointerdown = (e: PointerEvent) => {
      if (!still && !down && !e.button && onAnchor(e)) down = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    };
    const pointermove = (e: PointerEvent) => {
      if (!still && e.pointerType === "mouse") {
        rot.tx = (e.clientY / innerHeight - 0.5) * 0.3;
        rot.ty = (e.clientX / innerWidth - 0.5) * 0.4;
      }
      if (!down || e.pointerId !== down.id) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) < 8) return;
      down.moved = true;
      down.x = e.clientX;
      down.y = e.clientY;
      rot.y += dx * 0.007;
      rot.x = Math.max(-1.2, Math.min(1.2, rot.x + dy * 0.007));
    };
    const pointerup = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      if (!down.moved) scene?.pulse();
      down = null;
    };
    const pointercancel = () => { down = null; };

    window.addEventListener("pointerdown", pointerdown);
    window.addEventListener("pointermove", pointermove);
    window.addEventListener("pointerup", pointerup);
    window.addEventListener("pointercancel", pointercancel);
    const sizes = new ResizeObserver(layout);
    sizes.observe(el);
    sizes.observe(document.body);
    relayout.current = layout;
    layout();
    document.fonts.ready.then(() => { if (!gone) layout(); });

    import("@/lib/hologram-scene").then(({ createScene }) => {
      if (gone) return;
      try {
        scene = createScene(canvas, theme);
      } catch (e) {
        console.warn("3D is not available in this browser", e); // the CSS background and the name stay
        return;
      }
      layout();
      if (!still) frame = requestAnimationFrame(tick);
    });

    return () => {
      gone = true;
      relayout.current = () => {};
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener("pointerdown", pointerdown);
      window.removeEventListener("pointermove", pointermove);
      window.removeEventListener("pointerup", pointerup);
      window.removeEventListener("pointercancel", pointercancel);
      scene?.dispose();
      canvas.remove();
    };
  }, [theme]);

  // another page or another name: place the sphere and fit the name again
  useEffect(() => { relayout.current(); }, [path, name]);

  const c = HOLO_THEMES[theme];
  return (
    <div ref={box} className={`holo ${className ?? ""}`} style={{ "--holo-p": c.p, "--holo-s": c.s, "--holo-mid": c.mid, "--holo-edge": c.edge } as CSSProperties} aria-hidden="true">
      <span ref={word} className="holo-word" dir="auto">{name}</span>
    </div>
  );
}
