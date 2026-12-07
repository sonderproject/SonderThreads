/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/remove-command.test.ts
 * Spoken deletes (Dec 6, 2026): "erase Adam" finds only the user's own Adam, "scratch that" the newest thing
 * from the last 15 minutes, and nothing of another account is ever found. Older or loosely matched things ask
 * first (deletesWithoutAsking, Dec 7, 2026).
 */
import assert from "node:assert/strict";
import { query } from "@/lib/db/client";
import { deletesWithoutAsking, findRemovable, lastRemovable, peopleNamed, personChoiceLabel, removalStakes } from "@/lib/remove-core";
import { parseRemoveRequest } from "@/lib/ai/remove-request";

async function main() {
  await query("select 1");
  const [me, other] = (await query<{ id: string }>(`insert into users (email, name) values ('rm1@example.com','Me'),('rm2@example.com','Other') returning id`)).map((u) => u.id);
  await query(
    `insert into people (user_id, display_name, first_name, last_name, created_at) values
       ($1, 'Andrew', 'Andrew', null, now() - interval '1 minute'),
       ($1, 'Adam', 'Adam', null, now() - interval '1 minute'),
       ($1, 'Adam Smith', 'Adam', 'Smith', now() - interval '90 days'),
       ($1, 'Adamson Lee', 'Adamson', 'Lee', now() - interval '9 days'),
       ($2, 'Adam', 'Adam', null, now())`,
    [me, other],
  );
  await query(`insert into tasks (user_id, title, created_at) values ($1, 'Call the landlord', now() - interval '2 days'), ($2, 'Call the landlord', now())`, [me, other]);
  await query(`insert into lists (user_id, name, created_at) values ($1, 'VIP', now() - interval '3 days')`, [me]);

  const adam = await findRemovable(me, parseRemoveRequest("No, erase Adam. Thank you.")!);
  assert.deepEqual(adam.map((a) => a.label).sort(), ["Adam", "Adam Smith"], "exact name or first name; never Adamson; never another account's Adam");

  const task = await findRemovable(me, parseRemoveRequest("delete the task call the landlord")!);
  assert.equal(task.length, 1);
  const loose = await findRemovable(me, parseRemoveRequest("delete the task landlord")!);
  assert.equal(loose.length, 1, "a task named loosely when 'task' is said");
  assert.equal((await findRemovable(me, parseRemoveRequest("erase landlord")!)).length, 0, "no kind said: no loose task match");
  assert.equal((await findRemovable(me, parseRemoveRequest("get rid of the VIP list")!))[0]?.what, "list");
  assert.equal((await findRemovable(me, { what: "any", name: "50%_off" })).length, 0, "wildcards are literal");

  // Two Andrews: both found (never one picked quietly), each with something to tell them apart.
  await query(`update people set email = 'andrew@bayside.example' where user_id = $1 and display_name = 'Andrew'`, [me]);
  await query(`insert into people (user_id, display_name, first_name, last_name, created_at) values ($1, 'Andrew Park', 'Andrew', 'Park', '2026-11-03T12:00:00Z')`, [me]);
  const andrews = await peopleNamed(me, "andrew");
  assert.deepEqual(andrews.map((a) => a.display_name).sort(), ["Andrew", "Andrew Park"]);
  assert.deepEqual(andrews.map(personChoiceLabel).sort(), ["Andrew Park · added Nov 3, 2026", "Andrew · andrew@bayside.example"]);
  assert.equal((await peopleNamed(other, "andrew")).length, 0, "never another account's people");
  assert.equal((await peopleNamed(me, "andrew park")).length, 1, "a full name narrows it to one");

  assert.equal((await lastRemovable(me))?.label, "Adam", "scratch that: newest in 15 minutes");
  await query(`update people set created_at = now() - interval '1 hour' where user_id = $1`, [me]);
  assert.equal(await lastRemovable(me), null, "nothing recent: nothing taken");

  // When a spoken delete may go ahead without a tap (Dec 7, 2026).
  const any = (name: string) => ({ what: "any" as const, name });
  const now = Date.now(), old = new Date(now - 2 * 86_400_000).toISOString(), fresh = new Date(now - 60_000).toISOString();
  assert.equal(deletesWithoutAsking({ what: "person", label: "Adam", created_at: fresh }, any("adam"), now), true, "just added: a mistake being corrected");
  assert.equal(deletesWithoutAsking({ what: "person", label: "Adam Smith", created_at: old }, any("adam"), now), false, "an older contact always asks");
  assert.equal(deletesWithoutAsking({ what: "list", label: "VIP", created_at: old }, any("vip"), now), false, "an older list asks");
  assert.equal(deletesWithoutAsking({ what: "task", label: "Call the landlord", created_at: old }, any("call the landlord"), now), true, "a task named exactly");
  assert.equal(deletesWithoutAsking({ what: "task", label: "Call the landlord", created_at: old }, { what: "task", name: "landlord" }, now), false, "a loose task match asks");
  assert.equal(deletesWithoutAsking({ what: "note", label: "Buy milk", created_at: fresh }, any("milk"), now), false, "a note found by its text asks");
  assert.equal(deletesWithoutAsking({ what: "note", label: "Andrew call", created_at: fresh }, { what: "note", name: "andrew" }, now), true);

  const [smith] = await query<{ id: string }>(`select id from people where display_name = 'Adam Smith'`);
  await query(`insert into notes (user_id, person_id, content) values ($1, $2, 'one'), ($1, $2, 'two')`, [me, smith.id]);
  assert.equal(await removalStakes({ what: "person", id: smith.id }), "2 notes", "the confirm line says what goes with them");

  console.log("remove-command: all checks passed");
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
