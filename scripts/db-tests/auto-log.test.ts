/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/auto-log.test.ts
 * Finished appointments become visits by themselves (lib/auto-log.ts).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { query, queryOne } from "@/lib/db/client";
import { autoLogFor, type VisitToLog } from "@/lib/auto-log";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: me }, { id: other }] = await query<{ id: string }>(
    "insert into users (email, name) values ('owner@example.com', 'Owner'), ('other@example.com', 'Other') returning id",
  );
  const people = await query<{ id: string; display_name: string }>(
    `insert into people (user_id, display_name, first_name, email, exited_on) values
       ($1, 'Maria Lopez', 'Maria', 'maria@example.com', null),
       ($1, 'Already Logged', 'Already', null, null),
       ($1, 'Former Client', 'Former', null, current_date),
       ($1, 'Too Recent', 'Too', null, null),
       ($1, 'Invite Guest', 'Invite', 'guest@example.com', null),
       ($2, 'Someone Else', 'Someone', null, null)
     returning id, display_name`,
    [me, other],
  );
  const id = (name: string) => people.find((p) => p.display_name === name)!.id;
  const [{ id: haircut }] = await query<{ id: string }>(
    "insert into services (user_id, name, price_cents) values ($1, 'Haircut', 4500) returning id", [me]);

  // Maria came in last month for a haircut, so that's her usual service.
  await query(
    "insert into check_ins (user_id, person_id, checked_in_at, reason, service_id, amount_cents) values ($1, $2, now() - interval '30 days', 'Haircut', $3, 4500)",
    [me, id("Maria Lopez"), haircut],
  );
  // Already Logged has a visit an hour after the booking: not logged again.
  await query("insert into check_ins (user_id, person_id, checked_in_at) values ($1, $2, now() - interval '2 hours')", [me, id("Already Logged")]);

  const booking = (user: string, person: string, ago: string) => query(
    `insert into bookings (user_id, person_id, name, starts_at) values ($1, $2, 'Booked', now() - $3::interval)`, [user, person, ago]);
  await booking(me, id("Maria Lopez"), "3 hours");
  await booking(me, id("Already Logged"), "3 hours");
  await booking(me, id("Former Client"), "3 hours");
  await booking(me, id("Too Recent"), "20 minutes");
  await booking(other, id("Someone Else"), "3 hours");
  await query(`insert into bookings (user_id, person_id, name, starts_at, canceled_at) values ($1, $2, 'Cancelled', now() - interval '5 hours', now())`,
    [me, id("Maria Lopez")]);
  await booking(me, id("Maria Lopez"), "9 days"); // older than a week

  const [{ id: invite }] = await query<{ id: string }>(
    `insert into calendar_invites (organizer_user_id, title, starts_at, ends_at, timezone)
     values ($1, 'Strategy session', now() - interval '3 days 2 hours', now() - interval '3 days 1 hour', 'America/Los_Angeles') returning id`, [me]);
  await query(
    `insert into calendar_invite_attendees (invite_id, attendee_type, person_id, guest_name, guest_email, rsvp_token)
     values ($1, 'external_person', $2, 'Invite Guest', 'guest@example.com', $3)`,
    [invite, id("Invite Guest"), randomBytes(32).toString("base64url")]);

  const saved: VisitToLog[] = [];
  const logVisit = async (visit: VisitToLog) => {
    saved.push(visit);
    const row = await queryOne<{ id: string }>(
      "insert into check_ins (user_id, person_id, checked_in_at, reason, service_id) values ($1, $2, $3, $4, $5) returning id",
      [me, visit.personId, visit.checkedInAt, visit.reason, visit.serviceId]);
    return row!.id;
  };

  assert.equal(await autoLogFor(me, logVisit), 2, "Maria's booking and the invitation");
  const byPerson = new Map(saved.map((v) => [v.personId, v]));
  assert.equal(byPerson.get(id("Maria Lopez"))?.serviceId, haircut, "a repeat client gets their usual service");
  assert.equal(byPerson.get(id("Invite Guest"))?.reason, "Strategy session");
  assert.equal(byPerson.get(id("Invite Guest"))?.serviceId, null);
  for (const skipped of ["Already Logged", "Former Client", "Too Recent", "Someone Else"]) {
    assert.ok(!byPerson.has(id(skipped)), `${skipped} isn't logged`);
  }
  const outcomes = await query<{ auto_logged: boolean; check_in_id: string | null }>(
    "select auto_logged, check_in_id from appointment_outcomes where user_id = $1", [me]);
  assert.equal(outcomes.length, 2);
  assert.ok(outcomes.every((o) => o.auto_logged && o.check_in_id));
  console.log("PASS logs finished appointments once, with the usual service, and skips the rest");

  assert.equal(await autoLogFor(me, logVisit), 0, "running again (another tab) logs nothing twice");
  const [a, b] = await Promise.all([autoLogFor(me, logVisit), autoLogFor(me, logVisit)]);
  assert.equal(a + b, 0);
  console.log("PASS never logs the same appointment twice");

  await booking(me, id("Too Recent"), "2 hours 30 minutes");
  await query("delete from bookings where person_id = $1 and starts_at > now() - interval '1 hour'", [id("Too Recent")]);
  assert.equal(await autoLogFor(me, async () => { throw new Error("view-only account"); }), 0);
  assert.equal((await queryOne<{ n: number }>(
    "select count(*)::int as n from appointment_outcomes where person_id = $1", [id("Too Recent")]))?.n, 0, "a failed save releases the claim");
  assert.equal(await autoLogFor(me, logVisit), 1, "and it's logged on the next try");
  console.log("PASS a failed save is retried later");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
