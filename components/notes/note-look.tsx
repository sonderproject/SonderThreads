"use client";

/**
 * How notes read (Dec 3, 2026): a typeface and a text size, picked from "Aa" on the note page,
 * like iPhone Notes / writing apps. Three free (OFL) faces, self-hosted:
 *   Sans   the system face on Apple devices (SF Pro, what iPhone Notes uses), Inter elsewhere
 *   Serif  Newsreader (Production Type), for long reading
 *   Mono   JetBrains Mono, for lists and drafts
 * Kept per device in localStorage (a convenience: reading works the same without it).
 */

import localFont from "next/font/local";
import { useEffect, useRef, useState } from "react";

const serif = localFont({
  src: [
    { path: "../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2", style: "normal" },
    { path: "../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-italic.woff2", style: "italic" },
  ],
  weight: "200 800",
  display: "swap",
});

const mono = localFont({
  src: [
    { path: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2", style: "normal" },
    { path: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-italic.woff2", style: "italic" },
  ],
  weight: "100 800",
  display: "swap",
});

export type NoteFace = "sans" | "serif" | "mono";

export const NOTE_FACES: { id: NoteFace; label: string; family: string }[] = [
  { id: "sans", label: "Sans", family: `-apple-system, BlinkMacSystemFont, "SF Pro Text", var(--font-sans), system-ui, sans-serif` },
  { id: "serif", label: "Serif", family: `${serif.style.fontFamily}, Georgia, serif` },
  { id: "mono", label: "Mono", family: `${mono.style.fontFamily}, ui-monospace, monospace` },
];

/** Body sizes in px; the default (17) is iPhone's own reading size. */
export const NOTE_SIZES = [15, 17, 19, 22, 26] as const;
const DEFAULT_SIZE = 1;

const FACE_KEY = "sd_note_face";
const SIZE_KEY = "sd_note_size";
const EVENT = "sd-note-look";

function read(): { face: NoteFace; size: number } {
  try {
    const f = localStorage.getItem(FACE_KEY);
    const s = Number(localStorage.getItem(SIZE_KEY));
    return {
      face: f === "serif" || f === "mono" ? f : "sans",
      size: Number.isInteger(s) && s >= 0 && s < NOTE_SIZES.length && localStorage.getItem(SIZE_KEY) !== null ? s : DEFAULT_SIZE,
    };
  } catch {
    return { face: "sans", size: DEFAULT_SIZE };
  }
}

/** The reader's chosen face and size; every open note follows a change at once. */
export function useNoteLook() {
  const [look, setLook] = useState<{ face: NoteFace; size: number }>({ face: "sans", size: DEFAULT_SIZE });
  useEffect(() => {
    setLook(read());
    const sync = () => setLook(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  function save(next: { face: NoteFace; size: number }) {
    setLook(next);
    try {
      localStorage.setItem(FACE_KEY, next.face);
      localStorage.setItem(SIZE_KEY, String(next.size));
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  }
  const px = NOTE_SIZES[look.size];
  return {
    ...look,
    px,
    family: NOTE_FACES.find((f) => f.id === look.face)!.family,
    setFace: (face: NoteFace) => save({ ...look, face }),
    setSize: (size: number) => save({ ...look, size: Math.max(0, Math.min(NOTE_SIZES.length - 1, size)) }),
  };
}

/** The "Aa" button and its panel: typeface and text size. */
export function NoteLookMenu({ look, up = false }: { look: ReturnType<typeof useNoteLook>; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // The toolbar scrolls sideways (which would clip a dropdown), so the panel is placed on the screen itself.
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0 });
  function toggle() {
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 264));
      setPos(up ? { left, bottom: window.innerHeight - r.top + 8 } : { left, top: r.bottom + 8 });
    }
    setOpen((o) => !o);
  }
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        aria-expanded={open}
        aria-label="Font and text size"
        title="Font and text size"
        className={`flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-[15px] font-semibold hover:bg-bg-hover ${open ? "bg-bg-hover text-text" : "text-text-muted hover:text-text"}`}
      >
        A<span className="text-[11px]">a</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Font and text size"
          style={pos}
          className={`fixed z-50 w-64 space-y-3 font-sans rounded-2xl border border-border bg-bg-raised p-3 shadow-lg`}
        >
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-bg-hover p-1" role="radiogroup" aria-label="Font">
            {NOTE_FACES.map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={look.face === f.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => look.setFace(f.id)}
                style={{ fontFamily: f.family }}
                className={`rounded-lg py-2 text-sm ${look.face === f.id ? "bg-bg-raised font-semibold text-text shadow-sm" : "text-text-muted hover:text-text"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2" aria-label="Text size">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => look.setSize(look.size - 1)}
              disabled={look.size === 0}
              aria-label="Smaller text"
              className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold text-text-muted hover:bg-bg-hover disabled:opacity-40"
            >
              A
            </button>
            <input
              type="range"
              min={0}
              max={NOTE_SIZES.length - 1}
              step={1}
              value={look.size}
              onChange={(e) => look.setSize(Number(e.target.value))}
              aria-label="Text size"
              aria-valuetext={`${look.px} point`}
              className="h-1 flex-1 cursor-pointer accent-[var(--color-accent)]"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => look.setSize(look.size + 1)}
              disabled={look.size === NOTE_SIZES.length - 1}
              aria-label="Larger text"
              className="flex h-9 w-9 items-center justify-center rounded-full text-lg font-semibold text-text-muted hover:bg-bg-hover disabled:opacity-40"
            >
              A
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
