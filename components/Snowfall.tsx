"use client";

import { useEffect, useRef } from "react";

// Light snowfall over the map while it's snowing (or in storm demo mode).
// Off when the person prefers reduced motion.
export default function Snowfall({ active, heavy = false }: { active: boolean; heavy?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !active) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const count = Math.round(((width * height) / 9000) * (heavy ? 1.6 : 0.8));
    const flakes = Array.from({ length: Math.min(count, 420) }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 2.4,
      speed: 0.4 + Math.random() * 1.1,
      drift: Math.random() * Math.PI * 2,
    }));

    let frame = 0;
    let last = performance.now();
    const wind = heavy ? 0.9 : 0.3;
    const draw = (now: number) => {
      const dt = Math.min(3, (now - last) / 16.7);
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      for (const f of flakes) {
        f.drift += 0.01 * dt;
        f.y += f.speed * f.r * 0.6 * dt;
        f.x += (Math.sin(f.drift) * 0.4 + wind) * dt;
        if (f.y > height + 4) {
          f.y = -4;
          f.x = Math.random() * width;
        }
        if (f.x > width + 4) f.x = -4;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active, heavy]);

  return <canvas ref={ref} className={`snowfall${active ? " is-on" : ""}`} aria-hidden />;
}
