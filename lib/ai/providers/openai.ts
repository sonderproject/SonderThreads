import { CommandProvider, ParsedCommand, ParserContext, SummaryInput, SummaryProvider, SummaryResult } from "./types";
import { buildParsePrompt, buildSummaryPrompt, coerceParsedCommand, coerceSummaryResult } from "./prompt";
import { usageFrom } from "../costs";
import type { AiMeta } from "../usage-log";

const MODEL = "gpt-4o-mini";
const PROVIDER = "openai" as const;

/** Cost log (lib/ai/usage-log.ts), loaded lazily so plain tests never touch the database. Never throws. */
async function logRequest(entry: Omit<Parameters<typeof import("../usage-log").logAiRequest>[0], "provider" | "model">): Promise<void> {
  await import("../usage-log").then((m) => m.logAiRequest({ provider: PROVIDER, model: MODEL, ...entry })).catch(() => undefined);
}

export async function chatJson(systemPrompt: string, userPrompt: string, meta: AiMeta = {}): Promise<unknown> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");

  const started = Date.now();
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      response_format: { type: "json_object" },
      temperature: 0.2,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // Out of credit or a refused key: tell the owner (lib/ai/credit-alert.ts). Loaded lazily so plain tests skip the database.
    void import("../credit-alert").then((m) => m.reportProviderFailure("openai", res.status, body)).catch(() => undefined);
    await logRequest({ meta, ok: false, httpStatus: res.status, ms: Date.now() - started });
    throw new Error(`OpenAI request failed: ${res.status}`);
  }

  const data = await res.json();
  await logRequest({ meta, usage: usageFrom(data), ok: true, httpStatus: res.status, ms: Date.now() - started });
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI response missing content");
  return JSON.parse(content);
}

export const openaiCommandProvider: CommandProvider = {
  name: "openai",
  async parse(input: string, context: ParserContext): Promise<ParsedCommand> {
    const { system, user } = buildParsePrompt(input, context);
    const json = await chatJson(system, user, { kind: "ai.command" });
    return coerceParsedCommand(json, input);
  },
};

export const openaiSummaryProvider: SummaryProvider = {
  name: "openai",
  async summarize(input: SummaryInput): Promise<SummaryResult> {
    const { system, user } = buildSummaryPrompt(input);
    const json = await chatJson(system, user, { kind: "ai.summary" });
    return coerceSummaryResult(json, "openai");
  },
};
