/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/cancel-flow.test.ts
 * Cancel flow (Phase 5, Dec 7, 2026): reasons are only the listed ones, notes are short, and the owner's
 * Growth numbers count reasons, the $5 offer and comebacks.
 */
import assert from "node:assert/strict";
import { query } from "@/lib/db/client";
import { cancelInsights } from "@/lib/owner-stats";

async function main() {
  await query("select 1");
  const [{ id: u }] = await query<{ id: string }>(`insert into users (email, name) values ('c1@example.com','C') returning id`);
  await query(
    `insert into cancel_feedback (user_id, reason, note, offer_shown, offer_accepted) values
       ($1, 'too_expensive', 'Money is tight this month', true, false),
       ($1, 'too_expensive', null, false, false),
       ($1, null, null, false, false),
       ($1, 'missing_feature', 'Need invoices', true, true)`,
    [u],
  );
  await assert.rejects(query(`insert into cancel_feedback (user_id, reason) values ($1, 'made_up')`, [u]), "only listed reasons");
  await assert.rejects(query(`insert into cancel_feedback (user_id, note) values ($1, $2)`, [u, "x".repeat(501)]), "notes stay short");
  await query(
    `insert into app_events (kind, message, meta) values
       ('cancel.started', 'Opened cancel', '{"owner":"a"}'), ('cancel.started', 'Opened cancel', '{"owner":"a"}'),
       ('cancel.offer_shown', 'Saw', '{"owner":"a"}'), ('cancel.offer_accepted', 'Kept', '{"owner":"a"}'),
       ('billing.canceled', 'Canceled', null), ('billing.reactivated', 'Back', '{"owner":"b"}')`,
  );
  const c = await cancelInsights();
  assert.deepEqual(c.reasons[0], { reason: "too_expensive", n: 2 });
  assert.equal(c.reasons.find((r) => r.reason === null)?.n, 1, "skipped counted as skipped");
  assert.equal(c.notes.length, 2);
  assert.equal(c.started, 1, "one account opening it twice counts once");
  assert.equal(c.offerShown, 1);
  assert.equal(c.offerAccepted, 1);
  assert.equal(c.canceled, 1);
  assert.equal(c.reactivated, 1);
  console.log("cancel-flow: ok");
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
