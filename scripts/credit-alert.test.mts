import { test } from "node:test";
import assert from "node:assert/strict";
import { isBillingProblem } from "../lib/ai/billing-problem.ts";

test("recognizes provider billing problems, and only those", () => {
  assert.equal(isBillingProblem(429, '{"error":{"code":"credit_balance_exhausted","type":"insufficient_quota"}}'), true);
  assert.equal(isBillingProblem(429, '{"error":{"message":"Rate limit reached for requests"}}'), false, "a busy minute isn't a billing problem");
  assert.equal(isBillingProblem(401, ""), true, "refused key");
  assert.equal(isBillingProblem(400, '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}'), true);
  assert.equal(isBillingProblem(400, '{"error":{"message":"max_tokens too large"}}'), false);
  assert.equal(isBillingProblem(500, "server error"), false);
});
