/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/smart-features.test.ts
 * "Smart features" (Settings → Organization): on by default; off = nothing goes to an AI provider for that team.
 */
import assert from "node:assert/strict";
import { query } from "@/lib/db/client";
import { smartFeaturesOff, takeQuota } from "@/lib/usage";

async function main() {
  await query("select 1"); // creates the schema
  const [{ id: member }, { id: solo }] = await query<{ id: string }>(
    "insert into users (email, name) values ('m@example.com', 'M'), ('s@example.com', 'S') returning id",
  );
  const [{ id: org }] = await query<{ id: string }>("insert into organizations (name) values ('Shelter') returning id");
  await query("insert into memberships (org_id, user_id, role) values ($1, $2, 'case_manager')", [org, member]);

  assert.equal(await smartFeaturesOff(member), false, "on by default");
  assert.equal(await takeQuota(member, "ai.note"), true);

  await query("update organizations set smart_features = false where id = $1", [org]);
  assert.equal(await smartFeaturesOff(member), true);
  for (const kind of ["ai.note", "ai.command", "ai.summary", "ai.writeup", "transcribe"] as const) {
    assert.equal(await takeQuota(member, kind), false, `${kind} refused when off`);
  }
  assert.equal(await takeQuota(member, "export"), true, "non-AI limits unaffected");
  assert.equal(await smartFeaturesOff(solo), false, "individuals keep their own");

  await query("update memberships set active = false where user_id = $1", [member]);
  assert.equal(await smartFeaturesOff(member), false, "a former member isn't bound by the old team's choice");
  console.log("smart-features: ok");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
