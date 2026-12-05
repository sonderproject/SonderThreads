/**
 * Estimated AI cost per request (Dec 5, 2026). Plain module, tested in scripts/ai-costs.test.mts.
 * Prices are the providers' list prices in US dollars per 1 million tokens (or per audio minute). They're an
 * estimate for the owner's cost panel, not billing: update this table when a provider changes its prices or
 * the app changes models. Unknown models cost 0 and show as "no price" in the panel.
 */
export const AI_PRICES: Record<string, { inputPerM: number; outputPerM: number; perMinute?: number }> = {
  "gpt-4o-mini": { inputPerM: 0.15, outputPerM: 0.6 },
  "claude-haiku-4-5-20251001": { inputPerM: 1, outputPerM: 5 },
  // Transcription: gpt-4o-mini-transcribe bills tokens (audio input $3/M, text output $5/M); whisper-1 bills minutes.
  "gpt-4o-mini-transcribe": { inputPerM: 3, outputPerM: 5 },
  "gpt-4o-transcribe": { inputPerM: 6, outputPerM: 10 },
  "whisper-1": { inputPerM: 0, outputPerM: 0, perMinute: 0.006 },
};

export type AiUsage = { inputTokens?: number | null; outputTokens?: number | null; audioSeconds?: number | null };

/** Estimated cost in US dollars, or null when the model has no price in the table. */
export function estimateCostUsd(model: string, usage: AiUsage): number | null {
  const p = AI_PRICES[model];
  if (!p) return null;
  const tokens = ((usage.inputTokens ?? 0) * p.inputPerM + (usage.outputTokens ?? 0) * p.outputPerM) / 1_000_000;
  const audio = p.perMinute ? ((usage.audioSeconds ?? 0) / 60) * p.perMinute : 0;
  return Math.round((tokens + audio) * 1_000_000) / 1_000_000;
}

/** Token counts from an OpenAI or Anthropic response body (chat, messages or transcription), never its content. */
export function usageFrom(body: unknown): AiUsage {
  const u = (body as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u || typeof u !== "object") return {};
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
  if (u.type === "duration") return { audioSeconds: typeof u.seconds === "number" ? u.seconds : null };
  return {
    inputTokens: n(u.prompt_tokens) ?? n(u.input_tokens),
    outputTokens: n(u.completion_tokens) ?? n(u.output_tokens),
  };
}
