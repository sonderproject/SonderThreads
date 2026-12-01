/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/note-learning.test.ts
 * Notes that learn (lib/note-learning-db.ts): patterns come back, client details never do.
 */
import assert from "node:assert/strict";
import { query } from "@/lib/db/client";
import { learnFromNote, learnedFor } from "@/lib/note-learning-db";
import { offerLearned } from "@/lib/note-learning";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: me }, { id: other }] = await query<{ id: string }>(
    "insert into users (email, name) values ('me@example.com', 'Me'), ('other@example.com', 'Other') returning id",
  );
  const people = await query<{ id: string; first_name: string; display_name: string }>(
    `insert into people (user_id, display_name, first_name) values
       ($1, 'Maria Lopez', 'Maria'), ($1, 'Tom Becker', 'Tom'), ($1, 'Aisha Khan', 'Aisha'), ($1, 'Cristian Figueroa', 'Cristian')
     returning id, first_name, display_name`, [me]);
  const [maria, tom, aisha, cristian] = people;

  // The same habit for three people, plus one detail only about Maria.
  for (const p of [maria, tom, aisha]) {
    await learnFromNote(me, p.id, [
      { role: "did", text: "Discussed next steps for the job search." },
      { role: "plan", text: "Check in again in two weeks" },
    ]);
  }
  await learnFromNote(me, maria.id, [{ role: "did", text: "Helped Maria fill out the housing form" }]);
  await learnFromNote(me, maria.id, [{ role: "did", text: "Talked about her custody hearing next month" }]);
  await learnFromNote(other, maria.id, [{ role: "did", text: "Discussed next steps for the job search" }]);

  const rows = await query<{ phrase: string; people: number; uses: number }>(
    "select phrase, cardinality(people)::int as people, uses from learned_phrases where user_id = $1 order by phrase", [me]);
  assert.equal(rows.find((r) => r.phrase === "Discussed next steps for the job search")?.people, 3);
  assert.equal(rows.find((r) => r.phrase === "Talked about her custody hearing next month")?.people, 1);

  const learned = await learnedFor(me, cristian);
  const offered = offerLearned(learned.rows, learned.names, new Set());
  assert.deepEqual(offered.did, ["Discussed next steps for the job search"], "Maria's own details never come back for Cristian");
  assert.deepEqual(offered.plan, ["Check in again in two weeks"]);
  assert.ok(learned.names.has("maria") && learned.names.has("figueroa"));
  console.log("PASS learns writing patterns across 3+ people and never offers one client's details");

  // Usual follow-ups come from this user's own tasks only.
  const task = (user: string, person: string, title: string, days: number) => query(
    `insert into tasks (user_id, person_id, title, due_at, created_at) values ($1, $2, $3, now() + ($4 || ' days')::interval, now())`,
    [user, person, title, String(days)]);
  await task(me, maria.id, "Check in with Maria", 14);
  await task(me, tom.id, "Check in with Tom", 14);
  await task(me, aisha.id, "Check in with Aisha", 13);
  await task(other, cristian.id, "Secret task from someone else", 3);
  await task(me, cristian.id, "Get Cristian's new phone number", 1);
  const forCristian = await learnedFor(me, cristian);
  assert.deepEqual(forCristian.usual.map((u) => [u.title, u.days]), [["Check in with Cristian", 14]]);
  assert.deepEqual(forCristian.openTasks, ["Get Cristian's new phone number"]);
  assert.deepEqual((await learnedFor(other, cristian)).openTasks, ["Secret task from someone else"], "each user sees only their own tasks");
  console.log("PASS usual follow-ups and open tasks come only from the user's own tasks");

  // Phrases that never reached 3 people are purged after 180 days.
  await query("update learned_phrases set last_used_at = now() - interval '200 days' where user_id = $1", [me]);
  const before = (await query("select 1 from learned_phrases where user_id = $1", [me])).length;
  for (let i = 0; i < 200; i++) {
    await learnFromNote(me, tom.id, [{ role: "how", text: "Seemed in good spirits today" }]);
    if ((await query("select 1 from learned_phrases where user_id = $1 and cardinality(people) < 3 and last_used_at < now() - interval '180 days'", [me])).length === 0) break;
  }
  const left = await query<{ phrase: string }>("select phrase from learned_phrases where user_id = $1 order by phrase", [me]);
  assert.ok(left.length < before + 1);
  assert.ok(!left.some((r) => r.phrase.includes("custody")), "an old one-person detail is gone");
  assert.ok(left.some((r) => r.phrase === "Discussed next steps for the job search"), "patterns stay");
  console.log("PASS old one-person phrases are purged; patterns stay");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
