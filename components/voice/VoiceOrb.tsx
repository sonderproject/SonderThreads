"use client";

import { useEffect, useRef } from "react";

/**
 * The voice orb (styles in app/globals.css "Voice orb"): a translucent glass sphere with drifting light
 * inside and fine particles. `level` (0–1, the speaker's loudness) makes it swell and the particles
 * quicken; "thinking" swirls faster. With reduced motion on, the particles are drawn once, standing still.
 */
export type OrbState = "idle" | "listening" | "thinking" | "done";

const PARTICLES = 46;

export function VoiceOrb({ state, level = 0 }: { state: OrbState; level?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ state, level });
  live.current = { state, level };

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = el.clientWidth;
    el.width = size * dpr;
    el.height = size * dpr;
    ctx.scale(dpr, dpr);
    const r = size / 2;
    const css = getComputedStyle(el);
    const colors = [css.getPropertyValue("--orb-hi"), css.getPropertyValue("--accent"), css.getPropertyValue("--new")].map((c) => c.trim() || "#eef7fd");
    // Each particle orbits the center on its own ring, drifting in and out a little.
    const dots = Array.from({ length: PARTICLES }, (_, i) => ({
      ring: 0.15 + Math.random() * 0.75,
      angle: Math.random() * Math.PI * 2,
      speed: (0.12 + Math.random() * 0.35) * (i % 2 ? 1 : -1),
      wobble: Math.random() * Math.PI * 2,
      size: 0.6 + Math.random() * 1.6,
      // Mostly soft white, a few violet: never dark specks that read as dust.
      color: colors[i % 6 === 0 ? 2 : 0],
      alpha: 0.25 + Math.random() * 0.55,
    }));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = performance.now();
    let pace = 0.4;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { state: s, level: l } = live.current;
      const target = s === "thinking" ? 2.4 : s === "listening" ? 0.8 + l * 3.5 : 0.4;
      pace += (target - pace) * Math.min(1, dt * 4);
      ctx.clearRect(0, 0, size, size);
      for (const d of dots) {
        d.angle += d.speed * pace * dt;
        d.wobble += dt * (0.6 + pace * 0.4);
        const ring = d.ring + Math.sin(d.wobble) * 0.05 * (1 + l);
        const x = r + Math.cos(d.angle) * ring * r * 0.92;
        const y = r + Math.sin(d.angle) * ring * r * 0.92;
        ctx.globalAlpha = d.alpha * (0.7 + 0.3 * Math.sin(d.wobble * 1.7));
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(x, y, d.size * (1 + l * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const scale = state === "listening" ? 1 + Math.min(1, level) * 0.16 : state === "thinking" ? 0.95 : 1;
  return (
    <div className="orb" data-state={state} style={{ transform: `scale(${scale})` }} aria-hidden>
      <div className="orb-glow" />
      <div className="orb-glass">
        <div className="orb-blob b1" />
        <div className="orb-blob b2" />
        <div className="orb-blob b3" />
        <canvas ref={canvas} className="orb-particles" />
        <div className="orb-shine" />
      </div>
    </div>
  );
}
