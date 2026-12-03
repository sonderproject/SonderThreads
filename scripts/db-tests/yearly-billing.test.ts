/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st NODE_OPTIONS="--require ./react-cache-shim.cjs" npx tsx --tsconfig tsconfig.json scripts/db-tests/yearly-billing.test.ts
 *   (lib/billing uses React's cache(); outside Next the shim makes it a pass-through: const r = require("<repo>/node_modules/react"); r.cache ??= (f) => f;)
 * Yearly billing (Dec 3, 2026): saveSubscription records the interval, the yearly renewal reminder goes out
 * once per renewal 16–35 days ahead (California), never for monthly or cancelled plans, and the
 * "$5 for 2 months" offer isn't offered on yearly plans.
 */
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { query, queryOne } from "@/lib/db/client";
import { saveOfferEligible, saveSubscription, type Access, type BillingRow } from "@/lib/billing";
import { sendYearlyRenewalReminders } from "@/lib/lifecycle";

const day = 86_400_000;
const sub = (id: string, owner: string, interval: "month" | "year", endsInDays: number, extra: Partial<Stripe.Subscription> = {}) =>
  ({
    id,
    customer: `cus_${id}`,
    status: "active",
    metadata: { kind: "user", owner_id: owner, plan: "individual" },
    items: { data: [{ quantity: 1, price: { unit_amount: interval === "year" ? 9000 : 900, recurring: { interval } } }] },
    current_period_end: Math.floor((Date.now() + endsInDays * day) / 1000),
    cancel_at_period_end: false,
    ...extra,
  }) as unknown as Stripe.Subscription;

async function main() {
  await query("select 1"); // creates the schema
  await query(`create table if not exists auth.users (id uuid primary key, email_confirmed_at timestamptz)`).catch(() => undefined);
  const users = await query<{ id: string }>(
    `insert into users (email, name) values ('y1@example.com','Yearly'),('m1@example.com','Monthly'),('c1@example.com','Cancelled'),('f1@example.com','Far')
     returning id`,
  );
  for (const u of users) await query(`insert into auth.users (id, email_confirmed_at) values ($1, now()) on conflict do nothing`, [u.id]);
  const [yearly, monthly, cancelled, far] = users.map((u) => u.id);

  await saveSubscription(sub("sub_y", yearly, "year", 30));
  await saveSubscription(sub("sub_m", monthly, "month", 30));
  await saveSubscription(sub("sub_c", cancelled, "year", 30, { cancel_at_period_end: true }));
  await saveSubscription(sub("sub_f", far, "year", 200));

  const row = await queryOne<BillingRow>(`select * from billing_accounts where user_id = $1`, [yearly]);
  assert.equal(row!.billing_interval, "year");
  assert.equal((await queryOne<{ billing_interval: string }>(`select billing_interval from billing_accounts where user_id = $1`, [monthly]))!.billing_interval, "month");

  // Only the active, renewing yearly plan due in ~30 days gets the reminder, and only once.
  assert.equal(await sendYearlyRenewalReminders(), 1);
  assert.equal(await sendYearlyRenewalReminders(), 0);
  const sent = await query<{ user_id: string; kind: string }>(`select user_id, kind from lifecycle_emails where kind = 'yearly_renewal'`);
  assert.deepEqual(sent.map((s) => s.user_id), [yearly]);

  // The save offer is for monthly plans only.
  const access = (r: BillingRow) => ({ scope: "individual", row: r }) as unknown as Access;
  assert.equal(saveOfferEligible(access(row!)), false);
  const m = await queryOne<BillingRow>(`select * from billing_accounts where user_id = $1`, [monthly]);
  assert.equal(saveOfferEligible(access(m!)), true);

  console.log("yearly billing: all checks passed");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
