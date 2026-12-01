"use client";

import { useEffect, useRef } from "react";

/**
 * The voice orb (styles in app/globals.css "Voice orb"): a small translucent sphere with drifting light
 * inside whose edge dissolves into very fine dust, so it's never a perfect circle. `level` (0–1, the
 * speaker's loudness) swells it and pushes the dust out; "thinking" swirls faster. With reduced motion
 * on, the dust is drawn once, standing still.
 */
export type OrbState = "idle" | "listening" | "thinking" | "done";

const GRAINS = 420;

/** A rough bell curve between -1 and 1, so most dust sits near the rim and a little strays further. */
function spread(): number {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
}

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
    const c = size / 2;
    // The sphere's own radius inside the larger canvas (the canvas is 136% of the orb).
    const r = size / 2 / 1.36;
    const css = getComputedStyle(el);
    const pick = (name: string) => css.getPropertyValue(name).trim() || "#7cbce4";
    // Dust that shows on the page: soft white on a dark background, the sphere's own blue on a light one.
    const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
    const dark = bg[0] * 0.3 + bg[1] * 0.59 + bg[2] * 0.11 < 128;
    const colors = dark ? [pick("--orb-hi"), pick("--orb-hi"), pick("--accent")] : [pick("--accent"), pick("--accent"), pick("--chart-1")];
    // Fine dust around the rim: each grain sits near the edge, drifts around it and breathes in and out,
    // so the outline is never a perfect circle. Grains are a fraction of a pixel to about one pixel.
    const grains = Array.from({ length: GRAINS }, (_, i) => ({
      ring: 0.9 + spread() * 0.2,
      angle: Math.random() * Math.PI * 2,
      speed: (0.04 + Math.random() * 0.12) * (i % 2 ? 1 : -1),
      phase: Math.random() * Math.PI * 2,
      size: 0.25 + Math.random() * 0.55,
      color: colors[i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0],
      alpha: 0.2 + Math.random() * 0.5,
    }));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = performance.now();
    let pace = 0.5;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { state: s, level: l } = live.current;
      const target = s === "thinking" ? 2.6 : s === "listening" ? 0.9 + l * 3.2 : 0.5;
      pace += (target - pace) * Math.min(1, dt * 4);
      ctx.clearRect(0, 0, size, size);
      for (const g of grains) {
        g.angle += g.speed * pace * dt;
        g.phase += dt * (0.5 + pace * 0.5);
        // Each grain breathes outward a little; louder speech pushes the dust further out.
        const ring = g.ring + Math.sin(g.phase) * 0.03 + l * 0.06 * (0.5 + Math.sin(g.phase * 1.3));
        ctx.globalAlpha = g.alpha * (0.65 + 0.35 * Math.sin(g.phase * 1.7));
        ctx.fillStyle = g.color;
        ctx.beginPath();
        ctx.arc(c + Math.cos(g.angle) * ring * r, c + Math.sin(g.angle) * ring * r, g.size, 0, Math.PI * 2);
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
        <div className="orb-shine" />
      </div>
      <canvas ref={canvas} className="orb-particles" />
    </div>
  );
}
