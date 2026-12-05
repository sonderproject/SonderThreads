import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_PRICES, estimateCostUsd, usageFrom } from "../lib/ai/costs.ts";

test("reads token counts from OpenAI and Anthropic responses, never content", () => {
  assert.deepEqual(usageFrom({ choices: [{ message: { content: "secret" } }], usage: { prompt_tokens: 1200, completion_tokens: 300 } }), {
    inputTokens: 1200,
    outputTokens: 300,
  });
  assert.deepEqual(usageFrom({ content: [{ text: "secret" }], usage: { input_tokens: 900, output_tokens: 150 } }), { inputTokens: 900, outputTokens: 150 });
  assert.deepEqual(usageFrom({ text: "hi", usage: { type: "tokens", input_tokens: 400, output_tokens: 20 } }), { inputTokens: 400, outputTokens: 20 });
  assert.deepEqual(usageFrom({ text: "hi", usage: { type: "duration", seconds: 12 } }), { audioSeconds: 12 });
  assert.deepEqual(usageFrom({ text: "hi" }), {}, "no usage block: nothing guessed");
  assert.deepEqual(usageFrom(null), {});
});

test("estimates cost from list prices", () => {
  // gpt-4o-mini: $0.15 in / $0.60 out per million tokens.
  assert.equal(estimateCostUsd("gpt-4o-mini", { inputTokens: 1_000_000, outputTokens: 1_000_000 }), 0.75);
  assert.equal(estimateCostUsd("gpt-4o-mini", { inputTokens: 1200, outputTokens: 300 }), 0.00036);
  // Haiku 4.5: $1 / $5.
  assert.equal(estimateCostUsd("claude-haiku-4-5-20251001", { inputTokens: 2000, outputTokens: 500 }), 0.0045);
  // whisper-1 bills by the minute.
  assert.equal(estimateCostUsd("whisper-1", { audioSeconds: 30 }), 0.003);
  assert.equal(estimateCostUsd("some-new-model", { inputTokens: 5 }), null, "unknown model: no price, not zero");
});

test("every model the app calls has a price", () => {
  for (const m of ["gpt-4o-mini", "claude-haiku-4-5-20251001", "gpt-4o-mini-transcribe"]) assert.ok(AI_PRICES[m], m);
});
