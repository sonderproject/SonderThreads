/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/morning-summary.test.ts
 * Morning summary buttons (app/api/push/task): Done and Tomorrow act on exactly one task, from the signed token.
 */
import assert from "node:assert/strict";
process.env.CRON_SECRET = "test-secret";
import { query, queryOne } from "@/lib/db/client";
import { makeTaskToken } from "@/lib/push-task-token";
import { POST } from "@/app/api/push/task/route";

const call = (token: string, action: string) =>
  POST(new Request("http://x/api/push/task", { method: "POST", body: JSON.stringify({ token, action }) }));

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: me }, { id: other }] = await query<{ id: string }>(
    "insert into users (email, name, timezone) values ('me@example.com', 'Me', 'America/Los_Angeles'), ('o@example.com', 'O', 'UTC') returning id",
  );
  const [a, b, c] = await query<{ id: string }>(
    `insert into tasks (user_id, title, due_at, recurrence) values
       ($1, 'Call the landlord', '2026-12-02T17:30:00Z', null),
       ($1, 'Weekly report', '2026-12-02T16:00:00Z', 'weekly'),
       ($2, 'Not mine', '2026-12-02T16:00:00Z', null)
     returning id`, [me, other]);

  assert.equal((await call(makeTaskToken(me, a.id), "done")).status, 200);
  assert.equal((await queryOne<{ completed: boolean }>("select completed from tasks where id = $1", [a.id]))!.completed, true);

  await call(makeTaskToken(me, b.id), "done");
  const next = await queryOne<{ due_at: Date }>("select due_at from tasks where recurs_from = $1 and deleted_at is null", [b.id]);
  assert.ok(next, "a repeating task gets its next one");

  const [d] = await query<{ id: string }>(`insert into tasks (user_id, title, due_at) values ($1, 'Send invoice', '2026-11-30T17:30:00Z') returning id`, [me]);
  await call(makeTaskToken(me, d.id), "tomorrow");
  const moved = await queryOne<{ local: string; day: string; tomorrow: string }>(
    `select to_char(due_at at time zone 'America/Los_Angeles', 'HH24:MI') as local,
            (due_at at time zone 'America/Los_Angeles')::date::text as day,
            ((now() at time zone 'America/Los_Angeles')::date + 1)::text as tomorrow
       from tasks where id = $1`, [d.id]);
  assert.equal(moved!.local, "09:30", "keeps its time of day");
  assert.equal(moved!.day, moved!.tomorrow, "moves to tomorrow in the user's time zone");

  // A token for my task can't be bent to someone else's.
  const mine = makeTaskToken(me, a.id).split(".");
  const forged = [mine[0], c.id, mine[2], mine[3]].join(".");
  assert.equal((await call(forged, "done")).status, 400);
  assert.equal((await queryOne<{ completed: boolean }>("select completed from tasks where id = $1", [c.id]))!.completed, false);
  assert.equal((await call(makeTaskToken(me, a.id), "delete")).status, 400, "only done or tomorrow");
  console.log("morning-summary: ok");
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
