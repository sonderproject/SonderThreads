/**
 * Database test for Programs & grants (lib/programs.ts, the programs block in lib/db/schema.ts).
 * Cross-organization isolation, who can read and tag, the visit default, the activity log,
 * report filters and the Admin export. Runs against a THROWAWAY local Postgres only:
 *   1. Start Postgres, create an empty database, run scripts/db-tests/supabase-stub.sql in it.
 *   2. POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/programs.test.ts
 */
import { query, queryOne } from "@/lib/db/client";
import { asUser } from "@/lib/db/as-user";
import { computeMetrics } from "@/lib/metrics";
import { buildOrgExport } from "@/lib/export/org-export";

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const u = (n: number) => `00000000-0000-0000-0000-0000000006${String(n).padStart(2, "0")}`;
const [ADMIN, MANAGER, MEMBER, OTHER] = [1, 2, 3, 4].map(u);
const fails = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
const today = new Date().toISOString().slice(0, 10);

async function main() {
  await query(`select 1`); // builds the schema
  for (const [i, id] of [ADMIN, MANAGER, MEMBER, OTHER].entries()) await query(`insert into users (id, email, name) values ($1, $2, $3)`, [id, `g${i}@t.dev`, `Staff ${i}`]);
  const [org] = await query<{ id: string }>(`insert into organizations (name, members_can_keep_private) values ('Harbor House', true) returning id`);
  const [other] = await query<{ id: string }>(`insert into organizations (name) values ('Elsewhere') returning id`);
  await query(`insert into memberships (org_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'supervisor'), ($1, $4, 'case_manager'), ($5, $6, 'admin')`, [
    org.id, ADMIN, MANAGER, MEMBER, other.id, OTHER,
  ]);
  for (const [o, i] of [[org.id, 1], [other.id, 2]] as const)
    await query(`insert into billing_accounts (org_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'org', 'active', $2, $3)`, [o, `cus_g${i}`, `sub_g${i}`]);

  const [housing] = await query<{ id: string }>(`insert into programs (org_id, user_id, name, label) values ($1, $2, 'Housing First', 'City grant') returning id`, [org.id, ADMIN]);
  const [work] = await query<{ id: string }>(`insert into programs (org_id, user_id, name) values ($1, $2, 'Workforce') returning id`, [org.id, ADMIN]);
  const [theirs] = await query<{ id: string }>(`insert into programs (org_id, user_id, name) values ($1, $2, 'Their program') returning id`, [other.id, OTHER]);

  const person = (owner: string, name: string, extra = "") =>
    queryOne<{ id: string }>(`insert into people (user_id, first_name, display_name${extra ? ", personal" : ""}) values ($1, $2, $2${extra ? ", true" : ""}) returning id`, [owner, name]).then((r) => r!.id);
  const maria = await person(MEMBER, "Maria");
  const jo = await person(ADMIN, "Jo");
  const friend = await person(MEMBER, "Mom", "private");
  const stranger = await person(OTHER, "Stranger");

  // ---- Integrity: links never cross organizations ----
  await query(`insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3)`, [maria, housing.id, other.id]);
  check("a tag takes the program's organization, whatever is sent", (await queryOne<{ org_id: string }>(`select org_id from person_programs where person_id = $1`, [maria]))?.org_id === org.id);
  check("another organization's client can't join our program", (await fails(query(`insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3)`, [stranger, housing.id, org.id]))) !== null);
  check("our client can't join another organization's program", (await fails(query(`insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3)`, [jo, theirs.id, org.id]))) !== null);
  check("a private contact can't be tagged", (await fails(query(`insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3)`, [friend, housing.id, org.id]))) !== null);

  // ---- The visit default ----
  const visit = (owner: string, who: string, program: string | null = null) =>
    queryOne<{ id: string; program_id: string | null }>(`insert into check_ins (user_id, person_id, reason, amount_cents, program_id) values ($1, $2, 'Intake', 4500, $3) returning id, program_id`, [owner, who, program]).then((r) => r!);
  const v1 = await visit(MEMBER, maria);
  check("a visit takes the person's only program", v1.program_id === housing.id, v1);
  await query(`insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3)`, [maria, work.id, org.id]);
  const v2 = await visit(MEMBER, maria);
  check("with two programs it stays untagged (no guessing)", v2.program_id === null, v2);
  const v3 = await visit(MEMBER, maria, work.id);
  check("a chosen program is kept", v3.program_id === work.id);
  check("a visit can't carry another organization's program", (await fails(visit(MEMBER, maria, theirs.id))) !== null);
  await visit(ADMIN, jo); // Jo has no program

  // ---- Who can read and write through the API (row level security) ----
  const seeAs = (who: string, sql: string, params: unknown[] = []) => asUser(who, (q) => q<{ id: string }>(sql, params));
  check("another organization sees none of our programs", (await seeAs(OTHER, `select id from programs where org_id = $1`, [org.id])).length === 0);
  check("…or who is in them", (await seeAs(OTHER, `select id from person_programs where org_id = $1`, [org.id])).length === 0);
  check("a Member can read the organization's programs", (await seeAs(MEMBER, `select id from programs where org_id = $1`, [org.id])).length === 2);
  check("a Member can't create a program", (await fails(seeAs(MEMBER, `insert into programs (org_id, name) values ($1, 'Sneaky') returning id`, [org.id]))) !== null);
  check("a Manager can", (await fails(seeAs(MANAGER, `insert into programs (org_id, name) values ($1, 'Youth') returning id`, [org.id]))) === null);
  check("another organization's admin can't create one in ours", (await fails(seeAs(OTHER, `insert into programs (org_id, name) values ($1, 'Sneaky') returning id`, [org.id]))) !== null);
  await query(`delete from person_programs where person_id = $1 and program_id = $2`, [maria, work.id]);
  check("a Member can tag their own client", (await fails(seeAs(MEMBER, `insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3) returning id`, [maria, work.id, org.id]))) === null);
  check("…but not a colleague's", (await fails(seeAs(MEMBER, `insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3) returning id`, [jo, work.id, org.id]))) !== null);
  check("a Manager can tag anyone in the organization", (await fails(seeAs(MANAGER, `insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3) returning id`, [jo, work.id, org.id]))) === null);

  // ---- Activity log ----
  const logged = await queryOne<{ n: number }>(`select count(*)::int as n from audit_log where org_id = $1 and table_name = 'person_programs' and action = 'create'`, [org.id]);
  check("tagging people is in the activity log", (logged?.n ?? 0) >= 3, logged);
  const programLog = await queryOne<{ n: number }>(`select count(*)::int as n from audit_log where org_id = $1 and table_name = 'programs'`, [org.id]);
  check("creating programs is in the activity log", (programLog?.n ?? 0) >= 3, programLog);

  // ---- Leaving the organization leaves its programs ----
  await query(`update people set org_id = null, personal = true where id = $1`, [maria]);
  check("a client made private leaves every program", !(await queryOne(`select 1 from person_programs where person_id = $1`, [maria])));
  await query(`update people set org_id = $2, personal = false where id = $1`, [maria, org.id]);
  await query(`insert into person_programs (person_id, program_id, org_id) values ($1, $2, $3)`, [maria, housing.id, org.id]);

  // ---- Reports ----
  const all = await computeMetrics(ADMIN, "UTC", today, today, { id: org.id, name: "Harbor House" });
  check("the organization report counts every visit", all.kpis.checkIns === 4, all.kpis);
  const byName = Object.fromEntries(all.programs.map((p) => [p.name, p]));
  check("…with a breakdown by program", byName["Housing First"]?.checkIns === 1 && byName["Workforce"]?.checkIns === 1 && byName["No program"]?.checkIns === 2, all.programs);
  check("…including who's in each one now", byName["Housing First"]?.members === 1 && byName["Workforce"]?.members === 1, all.programs);
  const one = await computeMetrics(ADMIN, "UTC", today, today, { id: org.id, name: "Harbor House" }, { programId: housing.id });
  check("one program's report counts only its visits", one.kpis.checkIns === 1 && one.kpis.peopleServed === 1 && one.programFiltered, one.kpis);
  check("…and has no breakdown", one.programs.length === 0);
  const solo = await computeMetrics(ADMIN, "UTC", today, today, null, { programId: housing.id });
  check("a program filter never applies outside an organization report", !solo.programFiltered);
  const forged = await computeMetrics(ADMIN, "UTC", today, today, { id: org.id, name: "Harbor House" }, { programId: "x' or 1=1 --" });
  check("a malformed program id is ignored, not written into SQL", !forged.programFiltered && forged.kpis.checkIns === 4);

  // ---- Admin export ----
  const exported = await buildOrgExport(org.id);
  check("the export lists the programs", exported.programs.map((p) => p.name).sort().join(",") === "Housing First,Workforce,Youth", exported.programs);
  check("…who is in each one", exported.program_members.some((r) => r.client === "Maria" && r.program === "Housing First"));
  check("…and each visit's program", exported.visits.filter((v) => v.program === "Housing First").length === 1, exported.visits);
  const theirExport = await buildOrgExport(other.id);
  check("another organization's export has only its own program", theirExport.programs.length === 1 && theirExport.programs[0].name === "Their program" && theirExport.program_members.length === 0);

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
