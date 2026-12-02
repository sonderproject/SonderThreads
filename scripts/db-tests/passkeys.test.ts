/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/passkeys.test.ts
 * Passkeys (lib/actions/passkeys.ts, lib/session.ts): a passkey counts as the team's sign-in code, and a session that
 * began with one stands in for the authenticator-app step, for that account only.
 */
import assert from "node:assert/strict";
import { query, queryOne } from "@/lib/db/client";
import { sessionIdOf } from "@/lib/passkeys";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: me }, { id: other }] = await query<{ id: string }>(
    "insert into users (email, name) values ('me@example.com', 'Me'), ('o@example.com', 'O') returning id",
  );
  const [{ id: org }] = await query<{ id: string }>("insert into organizations (name, require_sign_in_code) values ('Clinic', true) returning id");
  await query("insert into memberships (org_id, user_id, role) values ($1, $2, 'case_manager')", [org, me]);
  // The same expression as lib/session.ts and app/(app)/layout.tsx.
  const must = async () => (await queryOne<{ must: boolean }>(
    `select (not u.mfa_enabled and u.passkey_count = 0 and exists (select 1 from memberships m join organizations o on o.id = m.org_id
              where m.user_id = u.id and m.active and o.require_sign_in_code)) as must from users u where u.id = $1`, [me]))!.must;
  assert.equal(await must(), true, "team requires a code and they have none");
  await query("update users set passkey_count = 1 where id = $1", [me]);
  assert.equal(await must(), false, "a passkey counts as the sign-in code");

  // A passkey session stands in for the code step only for its own account.
  const sid = "5b0e1f7a-8c2d-4e3f-9a1b-2c3d4e5f6a7b";
  await query("insert into passkey_sessions (session_id, user_id) values ($1, $2)", [sid, me]);
  const ok = async (user: string) => Boolean(await queryOne("select 1 from passkey_sessions where session_id = $1 and user_id = $2", [sid, user]));
  assert.equal(await ok(me), true);
  assert.equal(await ok(other), false, "someone else's session id is no use");

  const token = ["x", Buffer.from(JSON.stringify({ session_id: sid })).toString("base64url"), "sig"].join(".");
  assert.equal(sessionIdOf(token), sid);
  assert.equal(sessionIdOf("garbage"), null);
  console.log("passkeys: ok");
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
