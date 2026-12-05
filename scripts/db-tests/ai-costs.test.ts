/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/ai-costs.test.ts
 * AI cost visibility (Dec 5, 2026): each request is logged with account, organization, provider, model, tokens,
 * estimated cost and status, never its words, and the owner's panel groups paid, trial and free accounts.
 */
import assert from "node:assert/strict";
import { query, queryOne } from "@/lib/db/client";
import { logAiRequest } from "@/lib/ai/usage-log";
import { aiCostStats } from "@/lib/ai/cost-stats";

async function main() {
  await query("select 1"); // creates the schema
  const [paid, trial, member] = (
    await query<{ id: string }>(
      `insert into users (email, name) values ('ac1@example.com','Paid'),('ac2@example.com','Trial'),('ac3@example.com','Member') returning id`,
    )
  ).map((u) => u.id);
  const [org] = await query<{ id: string }>(`insert into organizations (name) values ('Paid Shop') returning id`);
  await query(`insert into memberships (org_id, user_id, role) values ($1, $2, 'case_manager')`, [org.id, member]);
  await query(`insert into billing_accounts (user_id, plan, status, stripe_subscription_id, paid_at) values ($1, 'individual', 'active', 'sub_a', now())`, [paid]);
  await query(`insert into billing_accounts (user_id, plan, status, stripe_subscription_id) values ($1, 'individual', 'trialing', 'sub_b')`, [trial]);
  await query(`insert into billing_accounts (org_id, plan, status, stripe_subscription_id, paid_at) values ($1, 'org', 'active', 'sub_c', now())`, [org.id]);

  await logAiRequest({ provider: "openai", model: "gpt-4o-mini", meta: { kind: "ai.command", userId: paid }, usage: { inputTokens: 1_000_000, outputTokens: 0 }, ok: true, httpStatus: 200, ms: 800 });
  await logAiRequest({ provider: "anthropic", model: "claude-haiku-4-5-20251001", meta: { kind: "ai.note", userId: trial }, usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 }, ok: true, httpStatus: 200, ms: 900 });
  await logAiRequest({ provider: "openai", model: "gpt-4o-mini", meta: { kind: "ai.writeup", userId: member }, usage: { inputTokens: 2_000_000, outputTokens: 0 }, ok: true, httpStatus: 200, ms: 700 });
  await logAiRequest({ provider: "openai", model: "gpt-4o-mini", meta: { kind: "ai.command", userId: trial }, ok: false, httpStatus: 429, ms: 100 });
  await logAiRequest({ provider: "openai", model: "mystery-model", meta: { kind: "transcribe", userId: trial }, usage: { inputTokens: 10 }, ok: true, ms: 50 });

  const row = await queryOne<{ org_id: string | null; cost_usd: string }>(`select org_id, cost_usd from ai_requests where user_id = $1`, [member]);
  assert.equal(row?.org_id, org.id, "a member's request is tagged with their organization");
  assert.equal(Number(row?.cost_usd), 0.3, "2M input tokens on gpt-4o-mini ≈ $0.30");
  const cols = (await query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'ai_requests'`)).map((c) => c.column_name);
  assert.ok(!cols.some((c) => /prompt|content|text|body|input$|output$/.test(c)), `no column for words: ${cols.join(", ")}`);

  const s = await aiCostStats();
  assert.equal(s.today.requests, 5);
  assert.equal(s.today.errors, 1);
  assert.equal(s.month.unpriced, 1, "unknown model counted as unpriced");
  assert.equal(Math.round(s.month.cost * 100) / 100, 6.45, "0.15 + 6.00 + 0.30");
  const g = (k: string) => s.groups.find((x) => x.grp === k);
  assert.equal(g("paid")?.users, 2, "an individual who paid and a member of a paid organization");
  assert.equal(Math.round((g("paid")!.cost / g("paid")!.users) * 1000) / 1000, 0.225);
  assert.equal(g("trial")?.users, 1, "a card-on-file trial isn't paid");
  assert.equal(s.heaviest[0].email, "ac2@example.com", "heaviest first");
  assert.equal(s.heaviest[0].grp, "trial");
  console.log("ai-costs: all checks passed");
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
