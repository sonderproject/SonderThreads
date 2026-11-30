/**
 * Database test for payment links on visits (lib/payments.ts, lib/payments-core.ts).
 * A paid event only ever marks a visit whose link was made on that same connected Stripe account,
 * and Insights splits paid and unpaid. Runs against a THROWAWAY local Postgres only:
 *   1. Start Postgres, create an empty database, run scripts/db-tests/supabase-stub.sql in it.
 *   2. POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/payments.test.ts
 */
import { query, queryOne } from "@/lib/db/client";
import { asUser } from "@/lib/db/as-user";
import { markPaidFromStripe, saveAccountStatus } from "@/lib/payments-core";
import { computeMetrics } from "@/lib/metrics";

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const u = (n: number) => `00000000-0000-0000-0000-0000000007${String(n).padStart(2, "0")}`;
const [SHOP_ADMIN, OTHER_ADMIN, SOLO] = [1, 2, 3].map(u);
const today = new Date().toISOString().slice(0, 10);

async function main() {
  await query(`select 1`); // builds the schema
  for (const [i, id] of [SHOP_ADMIN, OTHER_ADMIN, SOLO].entries()) await query(`insert into users (id, email, name) values ($1, $2, $3)`, [id, `p${i}@t.dev`, `Owner ${i}`]);
  const [shop] = await query<{ id: string }>(`insert into organizations (name, kind) values ('Ana Salon', 'business') returning id`);
  const [other] = await query<{ id: string }>(`insert into organizations (name, kind) values ('Other Shop', 'business') returning id`);
  await query(`insert into memberships (org_id, user_id, role) values ($1, $2, 'admin'), ($3, $4, 'admin')`, [shop.id, SHOP_ADMIN, other.id, OTHER_ADMIN]);
  for (const [o, i] of [[shop.id, 1], [other.id, 2]] as const)
    await query(`insert into billing_accounts (org_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'org', 'active', $2, $3)`, [o, `cus_p${i}`, `sub_p${i}`]);

  await query(`insert into stripe_connections (org_id, stripe_account_id, created_by) values ($1, 'acct_shop', $2), ($3, 'acct_other', $4)`, [shop.id, SHOP_ADMIN, other.id, OTHER_ADMIN]);
  await query(`insert into stripe_connections (user_id, stripe_account_id, created_by) values ($1, 'acct_solo', $1)`, [SOLO]);
  check("one connection per organization", (await query(`insert into stripe_connections (org_id, stripe_account_id) values ($1, 'acct_dupe')`, [shop.id]).then(() => false, () => true)));
  check("a connection belongs to an organization or a person, not both", (await query(`insert into stripe_connections (org_id, user_id, stripe_account_id) values ($1, $2, 'acct_both')`, [shop.id, SHOP_ADMIN]).then(() => false, () => true)));

  const person = (owner: string, name: string) => queryOne<{ id: string }>(`insert into people (user_id, first_name, display_name) values ($1, $2, $2) returning id`, [owner, name]).then((r) => r!.id);
  const ana = await person(SHOP_ADMIN, "Ana");
  const sam = await person(SOLO, "Sam");
  const visit = (owner: string, who: string, cents: number, status: string | null, link: string | null) =>
    queryOne<{ id: string }>(
      `insert into check_ins (user_id, person_id, reason, amount_cents, payment_status, payment_link_id, payment_link_url) values ($1, $2, 'Haircut', $3, $4, $5, $6) returning id`,
      [owner, who, cents, status, link, link ? `https://buy.stripe.com/${link}` : null],
    ).then((r) => r!.id);
  const v1 = await visit(SHOP_ADMIN, ana, 4500, "link_sent", "plink_shop_1");
  const v2 = await visit(SHOP_ADMIN, ana, 12000, "unpaid", null);
  await visit(SHOP_ADMIN, ana, 3000, null, null); // not tracked
  const v4 = await visit(SOLO, sam, 15000, "link_sent", "plink_solo_1");

  check("a payment link id is unique", (await query(`update check_ins set payment_link_id = 'plink_shop_1' where id = $1`, [v2]).then(() => false, () => true)));
  check("payment status only takes known values", (await query(`update check_ins set payment_status = 'refunded' where id = $1`, [v2]).then(() => false, () => true)));

  // Isolation: an event from another connected account never touches this visit.
  check("another organization's Stripe account can't mark our visit paid", !(await markPaidFromStripe("acct_other", "plink_shop_1", 4500)));
  check("…nor an individual's", !(await markPaidFromStripe("acct_solo", "plink_shop_1", 4500)));
  check("an unknown account changes nothing", !(await markPaidFromStripe("acct_forged", "plink_shop_1", 4500)));
  check("the visit is still waiting", (await queryOne<{ s: string }>(`select payment_status as s from check_ins where id = $1`, [v1]))?.s === "link_sent");
  check("the right account marks it paid", await markPaidFromStripe("acct_shop", "plink_shop_1", 4500));
  const paid = await queryOne<{ s: string; paid_cents: number; paid_at: string | null }>(`select payment_status as s, paid_cents, paid_at from check_ins where id = $1`, [v1]);
  check("…with the amount and time", paid?.s === "paid" && paid.paid_cents === 4500 && paid.paid_at !== null, paid);
  const again = await markPaidFromStripe("acct_shop", "plink_shop_1", 4500);
  check("a repeated event is harmless (time kept)", again && (await queryOne<{ paid_at: string }>(`select paid_at from check_ins where id = $1`, [v1]))?.paid_at?.toString() === paid?.paid_at?.toString());
  check("an individual's own account marks their visit", await markPaidFromStripe("acct_solo", "plink_solo_1", 15000));

  // Account status from Stripe.
  await saveAccountStatus("acct_shop", true, true);
  check("account.updated turns payments on", (await queryOne<{ c: boolean }>(`select charges_enabled as c from stripe_connections where stripe_account_id = 'acct_shop'`))?.c === true);

  // Nobody can read connections through the API (server only).
  check("connections are never readable through the API", (await asUser(SHOP_ADMIN, (q) => q(`select * from stripe_connections`))).length === 0);

  // Insights: paid vs unpaid (untracked visits count in neither).
  const m = await computeMetrics(SHOP_ADMIN, "UTC", today, today, { id: shop.id, name: "Ana Salon" });
  check("Insights shows paid and unpaid revenue", m.extra.paidCents === 4500 && m.extra.unpaidCents === 12000 && m.extra.valueCents === 19500, m.extra);
  const solo = await computeMetrics(SOLO, "UTC", today, today, null);
  check("an individual's Insights has their own", solo.extra.paidCents === 15000 && solo.extra.unpaidCents === 0, solo.extra);
  void v4;

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
