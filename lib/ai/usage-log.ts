import { query } from "@/lib/db/client";
import { estimateCostUsd, type AiUsage } from "@/lib/ai/costs";

export type AiMeta = {
  /** What the request was for: the usage kind (ai.command, ai.note, ai.summary, ai.writeup, transcribe). */
  kind?: string;
  /** Whose request it was; looked up from the session when not given. */
  userId?: string | null;
};

/**
 * One row per AI request for the owner's cost panel (Health tab): who, which provider and model, token counts,
 * estimated cost, status and time. Never the prompt, the reply or any words (owner's decision, Dec 5, 2026).
 * Never throws: a logging problem must not break the feature.
 */
export async function logAiRequest(entry: {
  provider: "openai" | "anthropic";
  model: string;
  meta?: AiMeta;
  usage?: AiUsage;
  ok: boolean;
  httpStatus?: number | null;
  ms: number;
}): Promise<void> {
  try {
    let userId = entry.meta?.userId ?? null;
    if (!userId) {
      // Outside a signed-in request (e.g. a background job) there's no session: logged without an account.
      const { getSessionUser } = await import("@/lib/session");
      userId = (await getSessionUser().catch(() => null))?.id ?? null;
    }
    const usage = entry.usage ?? {};
    const cost = entry.ok ? estimateCostUsd(entry.model, usage) : 0;
    await query(
      `insert into ai_requests (user_id, org_id, provider, model, kind, input_tokens, output_tokens, audio_seconds, cost_usd, priced, status, http_status, duration_ms)
       values ($1, (select org_id from memberships where user_id = $1 and active limit 1), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        userId,
        entry.provider,
        entry.model,
        entry.meta?.kind ?? "ai",
        usage.inputTokens ?? null,
        usage.outputTokens ?? null,
        usage.audioSeconds ?? null,
        cost ?? 0,
        cost !== null,
        entry.ok ? "ok" : "error",
        entry.httpStatus ?? null,
        Math.round(entry.ms),
      ],
    );
  } catch (err) {
    console.error("[ai cost log]", err instanceof Error ? err.message : err);
  }
}
