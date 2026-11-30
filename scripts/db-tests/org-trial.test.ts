/**
 * Database test for the no-card Business trial limits (lib/billing.ts, org_trial_limited in lib/db/schema.ts).
 * Runs against a THROWAWAY local Postgres only, never production:
 *   1. Start Postgres, create an empty database, run scripts/db-tests/supabase-stub.sql in it.
 *   2. POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/org-trial.test.ts
 */
import { query, queryOne } from "@/lib/db/client";
import { publicForm } from "@/lib/forms-intake";
import { ORG_TRIAL_FORM_LIMIT, ORG_TRIAL_PEOPLE_LIMIT, isTrialLimitError } from "@/lib/trial-limits";

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const u = (n: number) => `00000000-0000-0000-0000-0000000004${String(n).padStart(2, "0")}`;
const [ADMIN, MEMBER, OLD_ADMIN, COMP_ADMIN] = [1, 2, 3, 4].map(u);

const fails = (p: Promise<unknown>) => p.then(() => null, (e) => e);
const limited = async (org: string) => (await queryOne<{ l: boolean }>(`select org_trial_limited($1) as l`, [org]))!.l;
const addPerson = (owner: string, name: string, extra = "") =>
  query(`insert into people (user_id, first_name, display_name${extra ? ", is_sample" : ""}) values ($1, $2, $2${extra ? ", true" : ""})`, [owner, name]);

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

  check("a new organization without a card is limited", await limited(org.id));
  check("an organization from before card-first trials is not limited", !(await limited(old.id)));
  check("a free-for-life organization is not limited", !(await limited(comp.id)));

  // People: 25 across the whole organization, whoever adds them.
  for (let i = 0; i < ORG_TRIAL_PEOPLE_LIMIT; i++) await addPerson(i % 2 ? MEMBER : ADMIN, `Client ${i}`);
  const over = await fails(addPerson(MEMBER, "Client 26"));
  check(`person ${ORG_TRIAL_PEOPLE_LIMIT + 1} is refused with a clear message`, isTrialLimitError(over) && (over as { code?: string }).code === "P0001", String(over));
  check("sample people don't count and are still allowed", (await fails(addPerson(ADMIN, "Sample Sam", "sample"))) === null);
  const [privateOne] = await query<{ id: string }>(`insert into people (user_id, first_name, display_name, personal, org_id) values ($1, 'Mom', 'Mom', true, null) returning id`, [ADMIN]);
  const moved = await fails(query(`update people set org_id = $1, personal = false where id = $2`, [org.id, privateOne.id]));
  check("moving a private contact into a full trial organization is refused", isTrialLimitError(moved), String(moved));
  check("other organizations aren't limited by it", (await fails(addPerson(OLD_ADMIN, "Old client"))) === null);

  // Form responses: 10 per organization.
  const [form] = await query<{ id: string; code: string }>(
    `insert into forms (user_id, org_id, name, code, status) values ($1, $2, 'Intake', 'trialcode01', 'published') returning id, code`,
    [ADMIN, org.id],
  );
  const submitRaw = () =>
    query(`insert into form_submissions (form_id, user_id, org_id, answers, fields, status) values ($1, $2, $3, '{}', '[]', 'new')`, [form.id, ADMIN, org.id]);
  for (let i = 0; i < ORG_TRIAL_FORM_LIMIT; i++) await submitRaw();
  check(`response ${ORG_TRIAL_FORM_LIMIT + 1} is refused by the database`, isTrialLimitError(await fails(submitRaw())));
  check("the public form shows as full", (await publicForm(form.code))?.closed === "full", await publicForm(form.code));

  // A card on file (Stripe saved a subscription) lifts everything at once.
  await query(`insert into billing_accounts (org_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'org', 'trialing', 'cus_t', 'sub_t')`, [org.id]);
  check("with a subscription the organization is no longer limited", !(await limited(org.id)));
  check("adding people works again right away", (await fails(addPerson(MEMBER, "Client 26"))) === null);
  check("moving the private contact in works now", (await fails(query(`update people set org_id = $1, personal = false where id = $2`, [org.id, privateOne.id]))) === null);
  check("form responses are accepted again", (await fails(submitRaw())) === null);
  check("the public form reopens", (await publicForm(form.code))?.closed === null, await publicForm(form.code));

  // A canceled subscription still counts as having had a card: no limits (billing access decides view-only instead).
  await query(`update billing_accounts set status = 'canceled' where org_id = $1`, [org.id]);
  check("a canceled subscription doesn't bring the trial limits back", !(await limited(org.id)));

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
