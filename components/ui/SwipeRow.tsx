"use client";

import { ReactNode, useRef, useState } from "react";

export interface SwipeAction {
  label: string;
  icon?: ReactNode;
  /** Token name for the color: accent, warn, danger, new. */
  tone?: "accent" | "warn" | "danger" | "new";
  onTrigger: () => void;
}

/** How far (px) a swipe must travel to count; the row stops following at MAX. */
const TRIGGER = 80;
const MAX = 120;

/**
 * A row that slides sideways on touch (phones only; mouse and pen ignore it).
 * `right` runs on a swipe to the right, `left` on a swipe to the left. Vertical
 * drags are left to page scrolling, and the tap that ends a swipe never opens the row.
 */
export function SwipeRow({
  left,
  right,
  children,
  className = "",
}: {
  left?: SwipeAction | null;
  right?: SwipeAction | null;
  children: ReactNode;
  className?: string;
}) {
  const [x, setX] = useState(0);
  const drag = useRef<{ x: number; y: number; locked: boolean | null; dx: number } | null>(null);
  const suppressClick = useRef(false);

  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType !== "touch" || (!left && !right)) return;
    drag.current = { x: e.clientX, y: e.clientY, locked: null, dx: 0 };
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    let dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (d.locked === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) d.locked = Math.abs(dx) > Math.abs(dy);
    if (!d.locked) return;
    if (!right && dx > 0) dx = 0;
    if (!left && dx < 0) dx = 0;
    d.dx = Math.max(-MAX, Math.min(MAX, dx));
    setX(d.dx);
  }

  function onPointerEnd() {
    const d = drag.current;
    drag.current = null;
    if (!d?.locked) return;
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 50);
    setX(0);
    const action = d.dx >= TRIGGER ? right : d.dx <= -TRIGGER ? left : null;
    if (action) {
      navigator.vibrate?.(10);
      action.onTrigger();
    }
  }

  const action = x > 0 ? right : x < 0 ? left : null;
  const tone = action?.tone ?? "accent";
  const armed = Math.abs(x) >= TRIGGER;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {action && (
        <div
          aria-hidden
          className={`absolute inset-0 flex items-center gap-2 px-5 text-sm font-medium ${x > 0 ? "justify-start" : "justify-end"}`}
          style={{
            color: `var(--color-${tone})`,
            backgroundColor: `color-mix(in srgb, var(--color-${tone}) ${armed ? 24 : 14}%, transparent)`,
          }}
        >
          {action.icon}
          {action.label}
        </div>
      )}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        style={{
          transform: x ? `translateX(${x}px)` : undefined,
          transition: drag.current ? "none" : "transform 150ms ease-out",
          touchAction: "pan-y",
        }}
      >
        {children}
      </div>
    </div>
  );
}
