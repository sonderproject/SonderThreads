"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { reportVoiceIssue } from "@/lib/actions/report-voice";

/** Shows the message and quietly reports it (message + browser only) so voice problems can be fixed. */
function fail(c: { onError: (m: string) => void }, message: string, report = true) {
  c.onError(message);
  if (!report) return;
  try {
    void reportVoiceIssue(message, navigator.userAgent).catch(() => undefined);
  } catch {
    // reporting is best-effort
  }
}

export type VoiceState = "idle" | "listening" | "transcribing";
export type VoiceMode = "speech" | "record" | "none";

/* Minimal typing for the (still prefixed in Safari) Web Speech API. */
type SpeechResultList = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

export const NO_KEY_TIP =
  "Voice on the home-screen app needs setup. For now, tap the 🎤 on your keyboard to dictate.";

/** Set when the server has no transcription key (501): from then on use the browser's own recognition. */
let serverUnavailable = false;

function detectMode(): VoiceMode {
  if (typeof window === "undefined") return "none";
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;
  // Browsers' built-in recognition is unreliable: often silent on iPhone, in home-screen apps, and in
  // Chrome on many Windows/Mac setups (Nov 30, 2026: dictation in notes heard nothing). So every device
  // records and transcribes on the server; the browser's own recognition is only the fallback.
  void ios;
  void standalone;
  const canRecord = typeof navigator.mediaDevices !== "undefined" && typeof MediaRecorder !== "undefined";
  if (canRecord && !serverUnavailable) return "record";
  if (w.SpeechRecognition || w.webkitSpeechRecognition) return "speech";
  if (typeof navigator.mediaDevices !== "undefined" && typeof MediaRecorder !== "undefined") return "record";
  return "none";
}

/**
 * Microphone input for the command bar. Uses the browser's built-in speech
 * recognition when available (free, words appear live); otherwise records
 * audio and sends it to /api/transcribe. Recording stops by itself after
 * ~1.5s of silence, or when stop() is called (e.g. releasing hold-to-talk).
 */
export function useVoiceInput(opts: {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  /** How loud the speaker is right now, 0 to 1, about ten times a second (drives the voice orb). */
  onLevel?: (level: number) => void;
}) {
  const [mode, setMode] = useState<VoiceMode>("none");
  const [state, setStateRaw] = useState<VoiceState>("idle");
  // Mirrored in a ref so start() sees the live state even when called from a
  // stale closure (e.g. re-listening right after the previous result).
  const stateRef = useRef<VoiceState>("idle");
  const setState = useCallback((next: VoiceState) => {
    stateRef.current = next;
    setStateRaw(next);
  }, []);
  const cb = useRef(opts);
  cb.current = opts;
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<{ stop: () => void } | null>(null);

  useEffect(() => setMode(detectMode()), []);

  const startSpeech = useCallback((hold: boolean) => {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition)!;
    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    // Hold-to-talk keeps listening through pauses until the finger lifts.
    rec.continuous = hold;
    let text = "";
    let failed = false;
    rec.onresult = (e) => {
      text = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      cb.current.onPartial(text);
    };
    rec.onerror = (e) => {
      failed = true;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        fail(cb.current, "Microphone access is blocked — allow it in your browser settings.");
      } else if (e.error === "no-speech") {
        fail(cb.current, "Didn't catch that — try again.");
      } else if (e.error !== "aborted") {
        fail(cb.current, "Voice input stopped unexpectedly — try again.");
      }
    };
    rec.onend = () => {
      recognition.current = null;
      setState("idle");
      if (!failed && text) cb.current.onFinal(text);
    };
    recognition.current = rec;
    setState("listening");
    try {
      rec.start();
    } catch {
      setState("idle");
      fail(cb.current, "Couldn't start the microphone — tap the mic to try again.");
    }
  }, [setState]);

  const startRecording = useCallback(async (hold: boolean) => {
    // The audio meter (for "stop when I stop talking") must start inside the tap itself, or
    // iPhone keeps it paused and every recording looks silent.
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
      void ctx.resume().catch(() => {});
    } catch {
      ctx = null;
    }
    setState("listening");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      ctx?.close().catch(() => {});
      setState("idle");
      fail(cb.current, "Microphone access is blocked — allow it for this site in your phone's settings.");
      return;
    }
    const mimeType = ["audio/webm", "audio/mp4", "audio/aac"].find((t) => MediaRecorder.isTypeSupported?.(t));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    // Silence detection so a tap-to-talk recording ends on its own. If the meter can't run (some
    // phones keep it paused), recording still works: tap the mic to stop, or it stops after 20 seconds.
    let analyser: AnalyserNode | null = null;
    try {
      if (ctx) {
        analyser = ctx.createAnalyser();
        ctx.createMediaStreamSource(stream).connect(analyser);
      }
    } catch {
      analyser = null;
    }
    const buf = new Uint8Array(analyser?.fftSize ?? 32);
    const startedAt = Date.now();
    let heardSpeech = false;
    let meterWorks = false;
    let lastLoud = Date.now();
    // Speech = loud for 3 ticks in a row (300 ms), so a click or bump doesn't count as talking
    // and end the recording 2 seconds later (desktop, Dec 2, 2026).
    let loudTicks = 0;
    // The room's own level, so "speech" means louder than the background, not a fixed loudness
    // (a fixed bar of 6 missed normal speaking voices on laptop mics, Nov 30, 2026).
    let floor = Infinity;
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if (analyser && ctx?.state === "running") {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += (v - 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        if (rms > 0.5) meterWorks = true;
        cb.current.onLevel?.(Math.min(1, rms / 24));
        if (elapsed < 400) floor = Math.min(floor, rms);
        const bar = Math.max(2, (Number.isFinite(floor) ? floor : 1) * 2.5);
        if (elapsed >= 400 && rms > bar) {
          loudTicks += 1;
          if (loudTicks >= 3) heardSpeech = true;
          lastLoud = Date.now();
        } else loudTicks = 0;
      }
      const quietFor = Date.now() - lastLoud;
      const limit = hold ? 60_000 : meterWorks ? 60_000 : 20_000;
      if (elapsed > limit || (meterWorks && !hold && heardSpeech && quietFor > 1800) || (meterWorks && !hold && !heardSpeech && quietFor > 8000)) {
        stop();
      }
    }, 100);

    function stop() {
      clearInterval(timer);
      if (rec.state !== "inactive") rec.stop();
    }

    rec.onstop = async () => {
      clearInterval(timer);
      cb.current.onLevel?.(0);
      stream.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
      recorder.current = null;
      // Always send what was recorded (unless it was a stray tap): the transcriber decides whether
      // anything was said. The meter only decides when to stop.
      if (chunks.length === 0 || Date.now() - startedAt < 600) {
        setState("idle");
        fail(cb.current, "Didn't catch that. Tap the mic, talk, then tap it again.");
        return;
      }
      setState("transcribing");
      try {
        const body = new FormData();
        body.append("audio", new Blob(chunks, { type: rec.mimeType || "audio/webm" }), "voice");
        const res = await fetch("/api/transcribe", { method: "POST", body });
        const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
        if (res.status === 501) {
          // No transcription on this server: switch to the browser's own recognition.
          serverUnavailable = true;
          const next = detectMode();
          setMode(next);
          fail(cb.current, next === "speech" ? "Tap the mic again to talk." : NO_KEY_TIP);
        }
        else if (res.ok && !data.text?.trim()) fail(cb.current, "Didn't catch that. Tap and speak again.", false);
        else if (!res.ok || !data.text) fail(cb.current, data.error ?? "Couldn't transcribe that — try again.");
        else cb.current.onFinal(data.text.trim());
      } catch {
        fail(cb.current, "Couldn't reach the server — check your connection.");
      } finally {
        setState("idle");
      }
    };

    recorder.current = { stop };
    rec.start();
  }, [setState]);

  const start = useCallback(
    (options?: { hold?: boolean }) => {
      if (stateRef.current !== "idle") return;
      const hold = options?.hold ?? false;
      if (mode === "speech") startSpeech(hold);
      else if (mode === "record") void startRecording(hold);
      else fail(cb.current, "Voice input isn't supported in this browser — use your keyboard's mic key.");
    },
    [mode, startSpeech, startRecording],
  );

  const stop = useCallback(() => {
    recognition.current?.stop();
    recorder.current?.stop();
  }, []);

  useEffect(
    () => () => {
      recognition.current?.abort();
      recorder.current?.stop();
    },
    [],
  );

  return { mode, state, start, stop };
}
