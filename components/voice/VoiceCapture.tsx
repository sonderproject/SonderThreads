"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Keyboard, Mic, Undo2, X } from "lucide-react";
import { executeCommand, undoCommand, type CommandResult, type UndoItem } from "@/lib/actions/command";
import { OPEN_COMMAND_EVENT } from "@/components/command/Directory";
import { useVoiceInput } from "@/components/voice/useVoiceInput";
import { VoiceOrb, type OrbState } from "@/components/voice/VoiceOrb";

type Line = { message: string; href?: string; error?: boolean; choose?: { input: string; options: { label: string; picks: Record<string, string> }[] } };

/** Everything a command made, for the one Undo button. */
function undoItems(result: CommandResult): UndoItem[] {
  if (result.kind === "batch") return result.results.flatMap(undoItems);
  return result.kind === "confirmation" ? result.undo ?? [] : [];
}

/** Flattens what a command did into short lines for the voice screen. */
function lines(result: CommandResult): Line[] {
  if (result.kind === "batch") return result.results.flatMap(lines);
  if (result.kind === "confirmation") return [{ message: result.message, href: result.href }];
  if (result.kind === "error") return [{ message: result.message, error: true }];
  if (result.kind === "choose") return [{ message: result.message, choose: { input: result.input, options: result.options } }];
  return [{ message: `Searched for "${result.query}". Use the search box to see the results.` }];
}

/**
 * The phone's middle button and the voice screen it opens (Dec 1, 2026). Tap, talk ("Log a visit with
 * Maria, haircut, she's back in two weeks"), and it's filed by the same engine as the command box,
 * with a card for each thing it did. Stops by itself when you pause, or tap the orb. Recording starts
 * inside the tap itself, because phones only allow the microphone right after a tap. On desktop the
 * same screen opens from the "Talk" button in the top bar (variant "header", Dec 2, 2026).
 */
export function VoiceCapture({ variant = "tab" }: { variant?: "tab" | "header" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Line[] | null>(null);
  const [undo, setUndo] = useState<UndoItem[]>([]);
  const [working, start] = useTransition();
  const cancelled = useRef(false);

  const voice = useVoiceInput({
    onPartial: (t) => setText(t),
    onLevel: (l) => setLevel(l),
    onError: (m) => setError(m),
    onFinal: (t) => {
      if (cancelled.current) return;
      setText(t);
      start(async () => {
        const res = await executeCommand(t, new Date().getTimezoneOffset()).catch(() => ({ kind: "error", message: "Couldn't do that. Try again." }) as CommandResult);
        show(res);
      });
    },
  });

  function show(res: CommandResult) {
    setDone(lines(res));
    setUndo(undoItems(res));
    router.refresh();
  }

  function takeBack() {
    const items = undo;
    setUndo([]);
    start(async () => {
      const res = await undoCommand(items).catch(() => ({ error: "Couldn't undo that. Try again." }));
      setDone([{ message: "ok" in res ? "Undone. Nothing from that was kept." : res.error, error: !("ok" in res) }]);
      router.refresh();
    });
  }

  function listen() {
    cancelled.current = false;
    setText("");
    setError(null);
    setDone(null);
    setUndo([]);
    setLevel(0);
    voice.start({ hold: false });
  }

  function close() {
    cancelled.current = true;
    voice.stop();
    setOpen(false);
  }

  // Back button or Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const state: OrbState = voice.state === "listening" ? "listening" : voice.state === "transcribing" || working ? "thinking" : done ? "done" : "idle";
  const status =
    state === "listening" ? "Listening…" : state === "thinking" ? "On it…" : done ? "Done" : error ? "" : "Tap the circle and say what you need";

  return (
    <>
      {variant === "header" ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            listen();
          }}
          title="Speak, and I'll handle it"
          aria-label="Speak, and I'll handle it: a task, note, visit or reminder"
          className="orb orb-mini ml-1 shrink-0 focus-visible:outline-none"
        >
          {/* A tiny live orb (CSS only, no dust canvas, so it costs nothing on every page). */}
          <span className="orb-glow" aria-hidden />
          <span className="orb-glass" aria-hidden>
            <span className="orb-blob b1" />
            <span className="orb-blob b2" />
            <span className="orb-blob b3" />
            <span className="orb-shine" />
          </span>
        </button>
      ) : (
      <div className="flex h-16 items-start justify-center">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            listen();
          }}
          aria-label="Talk to Surfdesk: say a task, note, visit or reminder"
          className="-mt-5 flex h-16 w-16 items-center justify-center rounded-full bg-accent text-bg shadow-lg shadow-black/25 ring-4 ring-bg transition-transform active:scale-95"
        >
          <Mic className="h-7 w-7" strokeWidth={1.8} aria-hidden />
        </button>
      </div>
      )}

      {/* Rendered on the page body: the tab bar's frosted glass would otherwise trap this full-screen layer inside it. */}
      {open && typeof document !== "undefined" && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Voice" className="voice-in pt-safe pb-safe fixed inset-0 z-50 flex flex-col backdrop-blur-xl"
          style={{ background: "color-mix(in srgb, var(--bg) 94%, transparent)" }}
        >
          <div className="flex justify-end p-4">
            <button type="button" onClick={close} aria-label="Close" className="rounded-full p-2 text-text-muted hover:bg-bg-hover hover:text-text">
              <X className="h-6 w-6" strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 text-center">
            <button
              type="button"
              onClick={() => (voice.state === "listening" ? voice.stop() : state === "thinking" ? undefined : listen())}
              aria-label={voice.state === "listening" ? "Stop listening" : "Talk again"}
              className="rounded-full focus-visible:outline-none"
            >
              <VoiceOrb state={state} level={level} />
            </button>

            <div className="min-h-[7rem] w-full max-w-sm space-y-3" aria-live="polite">
              {status && <p className="eyebrow">{status}</p>}
              {text && <p className="font-display text-xl leading-snug text-text">{text}</p>}
              {error && <p className="text-sm text-danger">{error}</p>}
              {done && (
                <ul className="space-y-2 text-left">
                  {done.map((l, i) => (
                    <li key={i} className={`card px-4 py-3 text-sm ${l.error ? "text-danger" : "text-text"}`}>
                      {l.choose ? (
                        <div className="space-y-2">
                          <p>{l.message}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {l.choose.options.map((o) => (
                              <button key={o.label} type="button" disabled={working}
                                onClick={() => {
                                  const choice = l.choose!;
                                  setDone(null);
                                  start(async () => {
                                    const res = await executeCommand(choice.input, new Date().getTimezoneOffset(), o.picks)
                                      .catch(() => ({ kind: "error", message: "Couldn't do that. Try again." }) as CommandResult);
                                    show(res);
                                  });
                                }}
                                className="rounded-full border border-accent/40 bg-accent-soft px-3 py-1.5 text-accent">
                                {o.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : l.href ? (
                        <Link href={l.href} onClick={close} className="block hover:text-accent">
                          {l.message}
                        </Link>
                      ) : (
                        l.message
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center gap-6 p-6 text-sm">
            {variant === "tab" && (
            <button
              type="button"
              onClick={() => {
                close();
                window.dispatchEvent(new Event(OPEN_COMMAND_EVENT));
              }}
              className="inline-flex items-center gap-2 text-text-muted hover:text-text"
            >
              <Keyboard className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Type instead
            </button>
            )}
            {undo.length > 0 && !working && (
              <button type="button" onClick={takeBack} className="inline-flex items-center gap-2 text-text-muted hover:text-text">
                <Undo2 className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Undo
              </button>
            )}
            {(done || error) && (
              <button type="button" onClick={listen} className="inline-flex items-center gap-2 font-semibold text-accent">
                <Mic className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Talk again
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
