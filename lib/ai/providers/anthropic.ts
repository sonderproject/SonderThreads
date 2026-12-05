import { CommandProvider, ParsedCommand, ParserContext, SummaryInput, SummaryProvider, SummaryResult } from "./types";
import { buildParsePrompt, buildSummaryPrompt, coerceParsedCommand, coerceSummaryResult } from "./prompt";
import { usageFrom } from "../costs";
import type { AiMeta } from "../usage-log";

const MODEL = "claude-haiku-4-5-20251001";
const PROVIDER = "anthropic" as const;

/** Cost log (lib/ai/usage-log.ts), loaded lazily so plain tests never touch the database. Never throws. */
async function logRequest(entry: Omit<Parameters<typeof import("../usage-log").logAiRequest>[0], "provider" | "model">): Promise<void> {
  await import("../usage-log").then((m) => m.logAiRequest({ provider: PROVIDER, model: MODEL, ...entry })).catch(() => undefined);
}

export async function completeJson(systemPrompt: string, userPrompt: string, meta: AiMeta = {}): Promise<unknown> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

  const started = Date.now();
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      system: `${systemPrompt}\n\nRespond with ONLY valid JSON, no prose, no markdown fences.`,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    void import("../credit-alert").then((m) => m.reportProviderFailure("anthropic", res.status, body)).catch(() => undefined);
    await logRequest({ meta, ok: false, httpStatus: res.status, ms: Date.now() - started });
    throw new Error(`Anthropic request failed: ${res.status}`);
  }

  const data = await res.json();
  await logRequest({ meta, usage: usageFrom(data), ok: true, httpStatus: res.status, ms: Date.now() - started });
  const text = data.content?.[0]?.text;
  if (!text) throw new Error("Anthropic response missing content");

  const jsonText = text.trim().replace(/^```json\s*/i, "").replace(/```$/, "");
  return JSON.parse(jsonText);
}

export const anthropicCommandProvider: CommandProvider = {
  name: "anthropic",
  async parse(input: string, context: ParserContext): Promise<ParsedCommand> {
    const { system, user } = buildParsePrompt(input, context);
    const json = await completeJson(system, user, { kind: "ai.command" });
    return coerceParsedCommand(json, input);
  },
};

export const anthropicSummaryProvider: SummaryProvider = {
  name: "anthropic",
  async summarize(input: SummaryInput): Promise<SummaryResult> {
    const { system, user } = buildSummaryPrompt(input);
    const json = await completeJson(system, user, { kind: "ai.summary" });
    return coerceSummaryResult(json, "anthropic");
  },
};
