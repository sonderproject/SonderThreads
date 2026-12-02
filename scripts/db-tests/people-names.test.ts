/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/people-names.test.ts
 * Speed (Dec 2, 2026): the app frame gets only recent people; anyone else is found by name.
 */
import assert from "node:assert/strict";
import { query } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: me }, { id: other }] = await query<{ id: string }>(
    "insert into users (email, name) values ('me@example.com', 'Me'), ('o@example.com', 'O') returning id",
  );
  for (let i = 0; i < 30; i++) {
    await query(`insert into people (user_id, display_name, first_name, last_activity_at) values ($1, $2, $3, now() - ($4 || ' minutes')::interval)`,
      [me, `Person ${i}`, `Person${i}`, String(i)]);
  }
  await query(`insert into people (user_id, display_name, first_name) values ($1, '100% Sure_Thing', 'Odd'), ($2, 'Person Elsewhere', 'X')`, [me, other]);
  // The same SQL as recentPeopleNames / findPeopleNames (lib/actions/people.ts).
  const recent = await query<{ display_name: string }>(
    `select id, display_name from people where ${mineOrOrg("$1")} and deleted_at is null and exited_on is null
      order by last_activity_at desc nulls last limit $2`, [me, 10]);
  assert.equal(recent.length, 10);
  assert.equal(recent[0].display_name, "100% Sure_Thing", "newest first");
  const find = async (q: string) => (await query<{ display_name: string }>(
    `select id, display_name from people where ${mineOrOrg("$1")} and deleted_at is null and display_name ilike $2
      order by (exited_on is not null), last_activity_at desc nulls last limit 8`,
    [me, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`])).map((r) => r.display_name);
  assert.deepEqual(await find("Person 29"), ["Person 29"], "finds people beyond the recent 10");
  assert.ok(!(await find("Elsewhere")).length, "never another account's people");
  assert.deepEqual(await find("%"), ["100% Sure_Thing"], "a typed % is literal, not a wildcard");
  assert.deepEqual(await find("_"), ["100% Sure_Thing"], "a typed _ is literal too");
  console.log("people-names: ok");
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
