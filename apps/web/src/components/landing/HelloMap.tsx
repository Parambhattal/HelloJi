import { useEffect, useRef } from "react";
import { COLS, LEFT, ROWS, STEP, TOP } from "../../assets/world";

/** How people say hello, and roughly where. Decoration only: these are never presented as users. */
const HELLOS: [string, number, number][] = [
  ["Hello", 40, -98], ["Hola", 23, -102], ["Olá", -10, -52], ["Hola", -34, -64], ["Bonjour", 47, 2], ["Hallo", 51, 10], ["Ciao", 43, 12], ["Hej", 62, 15], ["Привіт", 49, 31], ["Merhaba", 39, 35], ["مرحبا", 25, 45], ["Salaam", 33, 53],
  ["नमस्ते", 24, 78], ["নমস্কার", 24, 89], ["வணக்கம்", 11, 78], ["你好", 35, 103], ["안녕하세요", 37, 128], ["こんにちは", 37, 139], ["สวัสดี", 16, 101], ["Halo", -3, 114], ["G'day", -25, 134], ["Kia ora", -41, 174], ["Jambo", -3, 37], ["Sannu", 10, 8], ["Sawubona", -29, 25], ["Selam", 9, 39], ["Сәлем", 48, 67], ["Bonjour", 55, -90], ["Napaykullayki", -13, -73],
];
interface Ripple { x: number; y: number; at: number; power: number }
const LIFE = 2600, SPEED = 0.17, MAX = 7;

function wantsStill() {
  const n = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return matchMedia("(prefers-reduced-motion: reduce)").matches || !!n.connection?.saveData || (n.deviceMemory ?? 8) <= 2 || (matchMedia("(pointer: coarse)").matches && navigator.hardwareConcurrency <= 4);
}

/** Pond ripple over a dotted world: touch a place and it says hello in its own language. */
export function HelloMap({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), word = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = canvas.current!, label = word.current!, ctx = el.getContext("2d")!, root = document.documentElement;
    const dots: { u: number; v: number }[] = [];
    ROWS.forEach((runs, r) => { let c = 0; runs.split(",").forEach((n, i) => { for (let k = 0; k < +n; k++, c++) if (i % 2) dots.push({ u: (c + 0.5) / COLS, v: (r + 0.5) / ROWS.length }); }); });
    let w = 0, h = 0, raf = 0, visible = true, still = wantsStill(), lastAuto = -Infinity, lastWord = 0, frames = 0, probe = 0, colors = { base: "", glow: "", accent: "" };
    let ripples: Ripple[] = [];

    const place = (lat: number, lon: number) => ({ x: ((((lon < LEFT ? lon + 360 : lon) - LEFT) / (COLS * STEP)) * w), y: ((TOP - lat) / (ROWS.length * STEP)) * h });
    const readColors = () => { const s = getComputedStyle(root); colors = { base: s.getPropertyValue("--soft"), glow: s.getPropertyValue("--glow"), accent: s.getPropertyValue("--accent") }; };
    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      const unit = Math.max(1.05, (w / COLS) * 0.27);
      ripples = ripples.filter((r) => now - r.at < LIFE);
      const crest: [number, number, number][] = [], peak: [number, number, number][] = [];
      ctx.fillStyle = colors.base;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      for (const d of dots) {
        let x = d.u * w, y = d.v * h, lift = 0;
        const ox = x, oy = y;
        for (const r of ripples) {
          const age = now - r.at, dx = ox - r.x, dy = oy - r.y, dist = Math.hypot(dx, dy) || 1, off = dist - age * SPEED;
          if (Math.abs(off) > 46) continue;
          const wave = Math.cos((off / 46) * Math.PI * 1.5) * (1 - Math.abs(off) / 46) * (1 - age / LIFE) * r.power;
          x += (dx / dist) * wave * 7;
          y += (dy / dist) * wave * 7;
          lift = Math.max(lift, wave);
        }
        if (lift > 0.12) (lift > 0.5 ? peak : crest).push([x, y, unit * (1 + lift * 1.3)]);
        else { ctx.moveTo(x + unit, y); ctx.arc(x, y, unit, 0, 6.283); }
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      for (const [list, color] of [[crest, colors.glow], [peak, colors.accent]] as const) { ctx.fillStyle = color; ctx.beginPath(); for (const [x, y, s] of list) { ctx.moveTo(x + s, y); ctx.arc(x, y, s, 0, 6.283); } ctx.fill(); }
    };
    /** The still picture is one frozen moment of the ripple, so it looks finished rather than switched off. */
    const paint = () => {
      if (!still) return draw(performance.now());
      root.dataset.fx = "static";
      const p = place(24, 78);
      ripples = [{ ...p, at: 0, power: 1 }];
      draw(620);
      label.getAnimations().forEach((a) => a.cancel());
      Object.assign(label.style, { left: `${p.x}px`, top: `${p.y}px`, opacity: "1" });
      label.textContent = "नमस्ते";
    };
    const greet = (i: number) => {
      const [text, lat, lon] = HELLOS[i]!, p = place(lat, lon);
      label.textContent = text;
      label.style.left = `${Math.min(w - 60, Math.max(60, p.x))}px`;
      label.style.top = `${p.y}px`;
      label.getAnimations().forEach((a) => a.cancel());
      label.animate([{ opacity: 0, transform: "translate(-50%,-30%) scale(.92)" }, { opacity: 1, transform: "translate(-50%,-50%)", offset: 0.12 }, { opacity: 1, transform: "translate(-50%,-50%)", offset: 0.7 }, { opacity: 0, transform: "translate(-50%,-75%)" }], { duration: 2600, easing: "ease-out" });
      return p;
    };
    // Starts in India, then wanders. On wide screens it keeps to the half of the map the headline doesn't cover.
    let first = true;
    const next = () => {
      const open = HELLOS.map((_, i) => i).filter((i) => { const p = place(HELLOS[i]![1], HELLOS[i]![2]); return p.y < h - 20 && (w < 900 ? p.x > w * 0.25 && p.x < w * 0.8 : p.x > w * 0.5 && p.x < w * 0.86); });
      if (first) { first = false; return HELLOS.findIndex(([, lat, lon]) => lat === 24 && lon === 78); }
      return open[Math.floor(Math.random() * open.length)] ?? 0;
    };
    const drop = (x: number, y: number, power: number, now: number) => { ripples.push({ x, y, at: now, power }); if (ripples.length > MAX) ripples.shift(); };
    const loop = (now: number) => {
      if (!visible || document.hidden || still) { raf = 0; return; }
      if (!probe) probe = now;
      frames++;
      if (now - probe > 1200 && probe > 0) {
        if (frames / ((now - probe) / 1000) < 45) { still = true; paint(); raf = 0; return; }
        probe = Infinity;
      }
      if (now - lastAuto > 4200) { lastAuto = now; const p = greet(next()); drop(p.x, p.y, 1, now); }
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    const wake = () => { if (!raf && !still) raf = requestAnimationFrame(loop); };
    const resize = () => {
      const b = el.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio);
      w = b.width; h = b.height;
      el.width = w * dpr; el.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      readColors();
      paint();
    };
    let px = 0, py = 0, queued = false;
    const move = (e: PointerEvent) => {
      const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      if (queued || still || Math.hypot(x - px, y - py) < 58 || y > h || y < 0) return;
      queued = true;
      requestAnimationFrame((now) => {
        queued = false; px = x; py = y;
        drop(x, y, 0.5, now);
        if (now - lastWord < 700) return;
        let best = -1, near = 70;
        HELLOS.forEach(([, lat, lon], i) => { const p = place(lat, lon), d = Math.hypot(p.x - x, p.y - y); if (d < near) { near = d; best = i; } });
        if (best >= 0) { lastWord = lastAuto = now; greet(best); }
      });
    };
    const seen = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) wake(); });
    const size = new ResizeObserver(resize), theme = new MutationObserver(() => { readColors(); paint(); });
    seen.observe(el); size.observe(el); theme.observe(root, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    document.addEventListener("visibilitychange", wake);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); size.disconnect(); theme.disconnect(); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", move); document.removeEventListener("visibilitychange", wake); };
  }, []);
  return (
    <div aria-hidden className={className}>
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      <span ref={word} className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-brand px-4 py-1.5 text-lg font-bold text-white opacity-0" />
    </div>
  );
}
