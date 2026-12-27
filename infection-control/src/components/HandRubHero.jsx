import { useEffect, useRef } from "react";

// Login hero: a microscope field of germs. The pointer (or, on touch screens
// and before any movement, an automatic sweep) works like a hand rub: germs
// near it break up and fade, foam marks the cleaned path, and they drift back
// slowly. The counter reads how many are left. One canvas, one rAF loop.
// Under reduced motion the field is drawn once and nothing moves.
const COLORS = ["#CB8660", "#DDA886", "#9FBFB0", "#E9E0D4"];

function makeGerm(w, h) {
  const kind = Math.random();
  return {
    x: Math.random() * w,
    y: Math.random() * h,
    r: 3 + Math.random() * 6,
    kind: kind < 0.45 ? "coccus" : kind < 0.85 ? "rod" : "spiral",
    rot: Math.random() * Math.PI * 2,
    vx: (Math.random() - 0.5) * 8,
    vy: (Math.random() - 0.5) * 8,
    spin: (Math.random() - 0.5) * 0.6,
    life: 1, // 1 = present, 0 = cleaned
    c: COLORS[(Math.random() * COLORS.length) | 0],
    wob: Math.random() * 10,
  };
}

export default function HandRubHero({ onCount }) {
  const ref = useRef(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return undefined;
    const ctx = cv.getContext("2d");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, germs = [], foam = [], raf = 0, last = performance.now();
    const pointer = { x: -999, y: -999, active: false, idle: 0 };

    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = cv.clientWidth;
      h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(260, Math.max(90, (w * h) / 5200)));
      germs = Array.from({ length: n }, () => makeGerm(w, h));
      if (reduced) draw(0);
    }

    function drawGerm(g) {
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      ctx.globalAlpha = 0.25 + 0.75 * g.life;
      const s = 0.4 + 0.6 * g.life;
      ctx.scale(s, s);
      ctx.fillStyle = g.c;
      ctx.strokeStyle = g.c;
      if (g.kind === "coccus") {
        ctx.beginPath();
        ctx.arc(0, 0, g.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(g.r * 1.7, 0, g.r * 0.85, 0, Math.PI * 2);
        ctx.fill();
      } else if (g.kind === "rod") {
        const L = g.r * 2.4;
        ctx.lineWidth = g.r * 1.3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-L / 2, 0);
        ctx.lineTo(L / 2, 0);
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.globalAlpha *= 0.6;
        ctx.beginPath();
        ctx.moveTo(L / 2 + g.r * 0.6, 0);
        ctx.quadraticCurveTo(L / 2 + g.r * 2, -g.r, L / 2 + g.r * 3.2, g.r * 0.4);
        ctx.stroke();
      } else {
        ctx.lineWidth = g.r * 0.55;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          const x = (t - 0.5) * g.r * 6;
          const y = Math.sin(t * Math.PI * 3 + g.wob) * g.r * 0.7;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    function draw(dt) {
      // lens field
      const grd = ctx.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      grd.addColorStop(0, "#2A211B");
      grd.addColorStop(1, "#120D0A");
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
      // faint grid of the slide
      ctx.strokeStyle = "rgba(233,224,212,0.05)";
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y < h; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

      // automatic sweep when nobody is moving the pointer (and on touch screens)
      if (!pointer.active || pointer.idle > 2.5) {
        const t = performance.now() / 1000;
        pointer.x = w * (0.5 + 0.34 * Math.sin(t * 0.55));
        pointer.y = h * (0.5 + 0.28 * Math.sin(t * 0.9 + 1.2));
      }
      pointer.idle += dt;

      // foam trail
      if (dt) foam.push({ x: pointer.x, y: pointer.y, a: 1, r: 18 + Math.random() * 16 });
      foam = foam.filter((f) => (f.a -= dt * 0.55) > 0);
      for (const f of foam) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * (1.4 - f.a * 0.4), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,253,249,${0.05 * f.a})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255,253,249,${0.18 * f.a})`;
        ctx.stroke();
      }

      let alive = 0;
      for (const g of germs) {
        if (dt) {
          const dx = g.x - pointer.x, dy = g.y - pointer.y, d = Math.hypot(dx, dy);
          if (d < 90) {
            g.life = Math.max(0, g.life - dt * 3.2);
            g.vx += (dx / (d || 1)) * 60 * dt;
            g.vy += (dy / (d || 1)) * 60 * dt;
          } else {
            g.life = Math.min(1, g.life + dt * 0.05); // slowly recolonise
          }
          g.vx *= 0.98; g.vy *= 0.98;
          g.x += g.vx * dt; g.y += g.vy * dt; g.rot += g.spin * dt; g.wob += dt;
          if (g.x < -20) g.x = w + 20; if (g.x > w + 20) g.x = -20;
          if (g.y < -20) g.y = h + 20; if (g.y > h + 20) g.y = -20;
        }
        if (g.life > 0.5) alive++;
        drawGerm(g);
      }
      // lens vignette
      const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
      v.addColorStop(0, "rgba(0,0,0,0)");
      v.addColorStop(1, "rgba(0,0,0,0.55)");
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, w, h);
      onCount?.(alive, germs.length);
    }

    function loop(now) {
      const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
      last = now;
      draw(dt);
      raf = requestAnimationFrame(loop);
    }

    const move = (e) => {
      const r = cv.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.active = true;
      pointer.idle = 0;
    };
    const leave = () => { pointer.active = false; };
    const ro = new ResizeObserver(size);
    ro.observe(cv);
    size();
    if (!reduced) {
      cv.addEventListener("pointermove", move);
      cv.addEventListener("pointerleave", leave);
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerleave", leave);
    };
  }, [onCount]);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full touch-none" aria-hidden="true" />;
}
