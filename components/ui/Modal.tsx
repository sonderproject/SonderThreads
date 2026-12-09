"use client";

import { ReactNode, useEffect, useRef, useState } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/**
 * Dialog on desktop, bottom sheet on phones: it slides up from the bottom
 * edge so its buttons sit within thumb reach, and pads past the iPhone
 * home indicator.
 */
export function Modal({ open, onClose, title, children }: ModalProps) {
  // Phones: drag the sheet down by its top (handle or title row) to close it.
  const [dragY, setDragY] = useState(0);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  function onDragStart(e: React.PointerEvent) {
    if (e.pointerType !== "touch" || (e.target as HTMLElement).closest("button")) return;
    drag.current = { y: e.clientY, t: Date.now(), dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onDragMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    d.dy = Math.max(0, e.clientY - d.y);
    setDragY(d.dy);
  }
  function onDragEnd() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    // Far enough, or a quick flick down.
    const fast = d.dy > 30 && d.dy / Math.max(1, Date.now() - d.t) > 0.6;
    setDragY(0);
    if (d.dy > 110 || fast) onClose();
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-sm sm:items-start sm:px-4 sm:pt-[8vh]"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="sheet-in max-h-[88dvh] w-full overflow-y-auto overscroll-contain sm:max-h-[84dvh] rounded-t-3xl border border-border bg-bg-raised p-5 pb-safe-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:pb-5"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={dragY ? { transform: `translateY(${dragY}px)`, transition: "none" } : { transition: "transform 180ms ease-out" }}
      >
        <div
          className="-mx-5 -mt-5 mb-1 px-5 pt-5 max-sm:touch-none"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
        >
        <div className="mx-auto -mt-3 mb-3 h-1.5 w-10 rounded-full bg-border sm:hidden" aria-hidden />
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title text-text">{title}</h2>
          <button
            onClick={onClose}
            className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-text-muted hover:bg-bg-hover hover:text-text"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        </div>
        {children}
      </div>
    </div>
  );
}
