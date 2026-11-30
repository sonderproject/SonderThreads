"use client";

import { useEffect, useRef, useState } from "react";
import { signatureImageKey, SIGNATURE_LIMITS, type FormField } from "@/lib/forms-shared";

/**
 * Smart forms' signature field: draw with a finger, pen or mouse (optional), and type your full
 * name (the signature itself, always required to sign). The drawing travels in the same form
 * post as a small PNG (`<field id>~s`); the server adds the time. Nothing is stored in the
 * browser, and it's never put in a URL.
 */
export function SignatureField({ f, error, disabled = false }: { f: FormField; error?: string; disabled?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [image, setImage] = useState("");
  const [drawn, setDrawn] = useState(false);
  const describedBy = [`${f.id}-how`, f.description ? `${f.id}-d` : "", error ? `${f.id}-e` : ""].filter(Boolean).join(" ");

  // Crisp lines on high-density screens. The box is white paper with dark ink in both themes on purpose: the saved drawing must read the same everywhere.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const { width, height } = c.getBoundingClientRect();
    c.width = Math.round(width * ratio);
    c.height = Math.round(height * ratio);
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1a1a1a";
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const save = () => {
    const c = canvas.current;
    if (!c) return;
    // A smaller copy keeps the saved drawing light (well under the size limit).
    const out = document.createElement("canvas");
    out.width = 480;
    out.height = Math.round((480 * c.height) / c.width);
    const o = out.getContext("2d")!;
    o.fillStyle = "#ffffff";
    o.fillRect(0, 0, out.width, out.height);
    o.drawImage(c, 0, 0, out.width, out.height);
    const url = out.toDataURL("image/png");
    setImage(url.length <= SIGNATURE_LIMITS.imageMaxChars ? url : "");
  };

  const clear = () => {
    const c = canvas.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setImage("");
    setDrawn(false);
  };

  return (
    <fieldset className="space-y-2" aria-describedby={describedBy} aria-invalid={error ? true : undefined}>
      <legend className="mb-1 text-sm font-medium text-text">
        {f.label}
        {f.required && <span className="text-urgent" aria-hidden> *</span>}
      </legend>
      {f.description && (
        <span id={`${f.id}-d`} className="block whitespace-pre-line text-xs text-text-muted">
          {f.description}
        </span>
      )}
      <div className="relative">
        <canvas
          ref={canvas}
          aria-label="Signature box: draw your signature here (optional)"
          className="h-32 w-full touch-none rounded-xl border border-border bg-white"
          onPointerDown={(e) => {
            if (disabled) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            const ctx = e.currentTarget.getContext("2d")!;
            const p = point(e);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x + 0.1, p.y + 0.1);
            ctx.stroke();
            setDrawn(true);
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const ctx = e.currentTarget.getContext("2d")!;
            const p = point(e);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }}
          onPointerUp={() => {
            if (!drawing.current) return;
            drawing.current = false;
            save();
          }}
          onPointerCancel={() => {
            drawing.current = false;
            save();
          }}
        />
        {!drawn && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-text-faint">Sign here</span>
        )}
        <span className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-border" aria-hidden />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span id={`${f.id}-how`} className="text-xs text-text-muted">
          Draw above (optional), then type your full name to sign.
        </span>
        {drawn && (
          <button type="button" onClick={clear} disabled={disabled} className="text-xs text-text-muted underline hover:text-text">
            Clear
          </button>
        )}
      </div>
      <input type="hidden" name={signatureImageKey(f.id)} value={image} />
      <label htmlFor={f.id} className="block space-y-1">
        <span className="text-xs text-text-muted">Full name</span>
        <input
          id={f.id}
          name={f.id}
          type="text"
          required={f.required}
          disabled={disabled}
          autoComplete="name"
          minLength={SIGNATURE_LIMITS.nameMin}
          maxLength={SIGNATURE_LIMITS.nameMax}
          aria-invalid={error ? true : undefined}
          className="input font-display text-lg italic"
        />
      </label>
      <span className="block text-[11px] text-text-faint">By typing your name, you agree this is your electronic signature. The date and time are recorded.</span>
      {error && (
        <span id={`${f.id}-e`} className="block text-xs font-medium text-urgent">
          {error}
        </span>
      )}
    </fieldset>
  );
}
