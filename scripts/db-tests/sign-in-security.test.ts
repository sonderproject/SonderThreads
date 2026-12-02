/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/sign-in-security.test.ts
 * New sign-in alerts (lib/sign-in-alerts.ts) and the team-wide sign-in code requirement.
 */
import assert from "node:assert/strict";
import { query, queryOne } from "@/lib/db/client";
import { shouldAlert } from "@/lib/sign-in-alerts";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: me }, { id: mate }] = await query<{ id: string }>(
    "insert into users (email, name) values ('me@example.com', 'Me'), ('mate@example.com', 'Mate') returning id",
  );
  const laptop = "a".repeat(43);
  const phone = "b".repeat(43);

  assert.equal(await shouldAlert(me, laptop), false, "the first device never alerts");
  assert.equal(await shouldAlert(me, laptop), false, "the same device again is known");
  assert.equal(await shouldAlert(me, phone), true, "a new device alerts");
  assert.equal(await shouldAlert(me, phone), false);
  assert.equal(await shouldAlert(mate, laptop), false, "devices are per account: someone else's first sign-in on it");
  const stored = await query<{ device_hash: string }>("select device_hash from known_devices where user_id = $1", [me]);
  assert.ok(stored.every((r) => r.device_hash.length === 64 && r.device_hash !== laptop), "only hashes are kept");
  for (let i = 0; i < 6; i++) await shouldAlert(me, String(i).repeat(43));
  assert.equal(await shouldAlert(me, "z".repeat(43)), false, "at most 5 alerts a day");

  // Team-wide sign-in code: members without a code must add one; the layout reads this flag.
  const [{ id: org }] = await query<{ id: string }>("insert into organizations (name) values ('Clinic') returning id");
  await query("insert into memberships (org_id, user_id, role) values ($1, $2, 'case_manager')", [org, mate]);
  const must = async () => (await queryOne<{ must: boolean }>(
    `select (not mfa_enabled and exists (select 1 from memberships m join organizations o on o.id = m.org_id
              where m.user_id = users.id and m.active and o.require_sign_in_code)) as must from users where id = $1`, [mate]))!.must;
  assert.equal(await must(), false, "off by default");
  await query("update organizations set require_sign_in_code = true where id = $1", [org]);
  assert.equal(await must(), true);
  await query("update users set mfa_enabled = true where id = $1", [mate]);
  assert.equal(await must(), false, "satisfied once they have a code");
  console.log("sign-in-security: ok");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
