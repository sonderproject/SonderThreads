/**
 * Database test for no-card Business trials (lib/billing.ts, org_trial_limited in lib/db/schema.ts).
 * Since Dec 7, 2026 (owner's decision) there are no caps during a trial: any number of people and form
 * responses. org_trial_limited only marks "no card yet" for the trial emails.
 * Runs against a THROWAWAY local Postgres only, never production:
 *   1. Start Postgres, create an empty database, run scripts/db-tests/supabase-stub.sql in it.
 *   2. POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/org-trial.test.ts
 */
import { query, queryOne } from "@/lib/db/client";
import { publicForm } from "@/lib/forms-intake";

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const u = (n: number) => `00000000-0000-0000-0000-0000000004${String(n).padStart(2, "0")}`;
const [ADMIN, MEMBER, OLD_ADMIN, COMP_ADMIN] = [1, 2, 3, 4].map(u);

const fails = (p: Promise<unknown>) => p.then(() => null, (e) => e);
const noCard = async (org: string) => (await queryOne<{ l: boolean }>(`select org_trial_limited($1) as l`, [org]))!.l;
const addPerson = (owner: string, name: string) => query(`insert into people (user_id, first_name, display_name) values ($1, $2, $2)`, [owner, name]);

async function main() {
  await query(`select 1`); // builds the schema
  for (const [i, id] of [ADMIN, MEMBER, OLD_ADMIN, COMP_ADMIN].entries()) await query(`insert into users (id, email, name) values ($1, $2, $3)`, [id, `t${i}@t.dev`, `Staff ${i}`]);
  const [org] = await query<{ id: string }>(`insert into organizations (name) values ('New Shop') returning id`);
  const [old] = await query<{ id: string }>(`insert into organizations (name, created_at) values ('Old Shop', '2026-11-01') returning id`);
  const [comp] = await query<{ id: string }>(`insert into organizations (name) values ('Friends Shop') returning id`);
  await query(`insert into memberships (org_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'case_manager'), ($4, $5, 'admin'), ($6, $7, 'admin')`, [
    org.id, ADMIN, MEMBER, old.id, OLD_ADMIN, comp.id, COMP_ADMIN,
  ]);
  await query(`insert into billing_accounts (org_id, plan, status) values ($1, 'comp', 'comp')`, [comp.id]);

  check("a new organization without a card is marked no-card (trial emails)", await noCard(org.id));
  check("an organization from before card-first trials is not", !(await noCard(old.id)));
  check("a free-for-life organization is not", !(await noCard(comp.id)));

  // No cap on people during the trial.
  for (let i = 0; i < 40; i++) await addPerson(i % 2 ? MEMBER : ADMIN, `Client ${i}`);
  const n = (await queryOne<{ n: number }>(`select count(*)::int as n from people where org_id = $1`, [org.id]))!.n;
  check("40 people fit in a no-card trial", n === 40, n);
  const [privateOne] = await query<{ id: string }>(`insert into people (user_id, first_name, display_name, personal, org_id) values ($1, 'Mom', 'Mom', true, null) returning id`, [ADMIN]);
  check("moving a contact into the organization works", (await fails(query(`update people set org_id = $1, personal = false where id = $2`, [org.id, privateOne.id]))) === null);

  // No cap on form responses.
  const [form] = await query<{ id: string; code: string }>(
    `insert into forms (user_id, org_id, name, code, status) values ($1, $2, 'Intake', 'trialcode01', 'published') returning id, code`,
    [ADMIN, org.id],
  );
  for (let i = 0; i < 15; i++) await query(`insert into form_submissions (form_id, user_id, org_id, answers, fields, status) values ($1, $2, $3, '{}', '[]', 'new')`, [form.id, ADMIN, org.id]);
  check("15 form responses are accepted", true);
  check("the public form stays open", (await publicForm(form.code))?.closed === null, await publicForm(form.code));

  // A card on file clears the no-card mark.
  await query(`insert into billing_accounts (org_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'org', 'trialing', 'cus_t', 'sub_t')`, [org.id]);
  check("with a subscription the organization is no longer no-card", !(await noCard(org.id)));

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
