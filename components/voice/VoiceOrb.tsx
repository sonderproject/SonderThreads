/** The voice orb (styles in app/globals.css "Voice orb"). `level` 0–1 swells it with the speaker's voice. */
export type OrbState = "idle" | "listening" | "thinking" | "done";

export function VoiceOrb({ state, level = 0 }: { state: OrbState; level?: number }) {
  const scale = state === "listening" ? 1 + Math.min(1, level) * 0.2 : state === "thinking" ? 0.94 : 1;
  return (
    <div className="orb" data-state={state} style={{ transform: `scale(${scale})` }} aria-hidden>
      <div className="orb-glow" />
      <div className="orb-core">
        <div className="orb-swirl" />
        <div className="orb-swirl orb-two" />
      </div>
    </div>
  );
}
