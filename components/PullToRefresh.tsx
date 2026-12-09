"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";

const TRIGGER = 64;
const MAX = 96;

/**
 * Pull down at the top of a page to refresh it, in the Home Screen app only
 * (browsers already do this themselves). Never starts inside a sheet, a text
 * box or the note editor, and only for a mostly vertical pull.
 */
export function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [refreshing, startRefresh] = useTransition();
  const start = useRef<{ x: number; y: number; on: boolean | null; dy: number } | null>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone) return;

    function onStart(e: TouchEvent) {
      const t = e.target as HTMLElement;
      if (window.scrollY > 0 || e.touches.length !== 1) return;
      if (t.closest('[role="dialog"],input,textarea,select,[contenteditable="true"],.ProseMirror')) return;
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: null, dy: 0 };
    }
    function onMove(e: TouchEvent) {
      const s = start.current;
      if (!s) return;
      const dx = e.touches[0].clientX - s.x;
      const dy = e.touches[0].clientY - s.y;
      if (s.on === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) s.on = dy > 0 && dy > Math.abs(dx) * 1.5;
      if (!s.on) {
        if (s.on === false) start.current = null;
        return;
      }
      s.dy = Math.min(MAX, dy * 0.5);
      setPull(s.dy);
    }
    function onEnd() {
      const s = start.current;
      start.current = null;
      if (!s?.on) return;
      setPull(0);
      if (s.dy >= TRIGGER) {
        navigator.vibrate?.(10);
        startRefresh(() => router.refresh());
      }
    }
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  if (!pull && !refreshing) return null;
  const shown = refreshing ? TRIGGER : pull;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center pt-safe"
      style={{ transform: `translateY(${shown - 24}px)`, transition: pull ? "none" : "transform 180ms ease-out" }}
    >
      <span
        className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-bg-raised text-accent shadow-lg"
        style={{ opacity: Math.min(1, shown / TRIGGER) }}
      >
        <RotateCw
          className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
          style={refreshing ? undefined : { transform: `rotate(${(pull / TRIGGER) * 270}deg)` }}
          aria-hidden
        />
        <span className="sr-only">{refreshing ? "Refreshing" : pull >= TRIGGER ? "Release to refresh" : "Pull to refresh"}</span>
      </span>
    </div>
  );
}
