import { buildPlanPrompt, coercePlan, type PlanAction, type PlanContext } from "./planner-shared";

/**
 * Asks the configured AI provider (AI_PROVIDER = "openai" | "anthropic") to turn a sentence into
 * actions. Returns null when AI is off or the call fails, so the caller uses the built-in rules.
 */
export async function planWithAi(input: string, ctx: PlanContext): Promise<PlanAction[] | null> {
  const provider = process.env.AI_PROVIDER;
  if (provider !== "openai" && provider !== "anthropic") return null;
  const { system, user } = buildPlanPrompt(input, ctx);
  try {
    const raw =
      provider === "openai"
        ? await (await import("./providers/openai")).chatJson(system, user, { kind: "ai.command" })
        : await (await import("./providers/anthropic")).completeJson(system, user, { kind: "ai.command" });
    const actions = coercePlan(raw, ctx);
    return actions.length ? actions : null;
  } catch (err) {
    console.error("[planner] AI plan failed, using built-in rules", err instanceof Error ? err.message : err);
    return null;
  }
}
