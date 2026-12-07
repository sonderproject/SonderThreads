/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/task-reminders.test.ts
 * Task reminders follow Settings → Notifications: the chosen lead time, or none at all ("Don't remind me about tasks" = 0).
 */
import assert from "node:assert/strict";
process.env.CRON_SECRET = "test-secret";
import { query, queryOne } from "@/lib/db/client";
import { GET } from "@/app/api/cron/reminders/route";
import { NextRequest } from "next/server";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: on }, { id: off }, { id: hour }] = await query<{ id: string }>(
    "insert into users (email, name, timezone) values ('on@example.com', 'On', 'UTC'), ('off@example.com', 'Off', 'UTC'), ('hour@example.com', 'Hour', 'UTC') returning id",
  );
  await query(`insert into user_settings (user_id, reminder_lead_minutes) values ($1, 0), ($2, 60)`, [off, hour]);
  await assert.rejects(query(`update user_settings set reminder_lead_minutes = 15 where user_id = $1`, [off]), "only the listed choices");

  // Due in 5 minutes: default (10) and 1-hour users are reminded, the "off" user is not.
  // Due in 45 minutes: only the 1-hour user.
  const tasks = await query<{ id: string; title: string }>(
    `insert into tasks (user_id, title, due_at) values
       ($1, 'on-soon', now() + interval '5 minutes'),
       ($2, 'off-soon', now() + interval '5 minutes'),
       ($3, 'hour-soon', now() + interval '5 minutes'),
       ($1, 'on-later', now() + interval '45 minutes'),
       ($3, 'hour-later', now() + interval '45 minutes')
     returning id, title`, [on, off, hour]);

  const res = await GET(new NextRequest("http://x/api/cron/reminders", { headers: { authorization: "Bearer test-secret" } }));
  assert.equal(res.status, 200);
  const reminded = async (title: string) =>
    (await queryOne<{ r: boolean }>("select reminded_at is not null as r from tasks where id = $1", [tasks.find((t) => t.title === title)!.id]))!.r;
  assert.equal(await reminded("on-soon"), true, "default 10 minutes");
  assert.equal(await reminded("off-soon"), false, "off sends nothing");
  assert.equal(await reminded("hour-soon"), true);
  assert.equal(await reminded("on-later"), false, "not yet for 10 minutes");
  assert.equal(await reminded("hour-later"), true, "1 hour before");
  console.log("task-reminders: ok");
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
