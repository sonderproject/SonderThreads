/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st NODE_OPTIONS="--require ./react-cache-shim.cjs" npx tsx --tsconfig tsconfig.json scripts/db-tests/paid-imports.test.ts
 *   (lib/billing uses React's cache(); outside Next the shim makes it a pass-through: const r = require("<repo>/node_modules/react"); r.cache ??= (f) => f;)
 * Imports need a paid subscription (Dec 5, 2026): saveSubscription stamps billing_accounts.paid_at only when
 * Stripe reports the subscription active, keeps it through later states, and a card-on-file trial never gets it.
 */
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { query, queryOne } from "@/lib/db/client";
import { importsUnlockedFor, saveSubscription, type Access, type BillingRow } from "@/lib/billing";

const sub = (id: string, owner: string, status: string) =>
  ({
    id,
    customer: `cus_${id}`,
    status,
    metadata: { kind: "user", owner_id: owner, plan: "individual" },
    items: { data: [{ quantity: 1, price: { unit_amount: 900, recurring: { interval: "month" } } }] },
    current_period_end: Math.floor(Date.now() / 1000) + 86_400 * 30,
    cancel_at_period_end: false,
  }) as unknown as Stripe.Subscription;

const row = (owner: string) => queryOne<BillingRow>(`select * from billing_accounts where user_id = $1`, [owner]);
const access = (r: BillingRow | null, state: Access["state"]): Access =>
  ({ state, scope: "individual", orgId: null, orgName: null, canManage: true, plan: r?.plan ?? null, status: r?.status ?? null, endsAt: null, seats: 1, row: r });

async function main() {
  await query("select 1"); // creates the schema
  const users = await query<{ id: string }>(
    `insert into users (email, name) values ('pi1@example.com','Trial card'),('pi2@example.com','Payer'),('pi3@example.com','Old payer') returning id`,
  );
  const [trialing, payer, old] = users.map((u) => u.id);

  await saveSubscription(sub("sub_t", trialing, "trialing"));
  const t = await row(trialing);
  assert.equal(t?.paid_at, null, "a card-on-file trial isn't paid");
  assert.equal(importsUnlockedFor(access(t, "ok"), true), false, "so imports stay locked");

  await saveSubscription(sub("sub_t", trialing, "active"));
  const t2 = await row(trialing);
  assert.ok(t2?.paid_at, "first active from Stripe stamps paid_at");
  assert.equal(t2?.paid_welcomed_at, null, "and the one-time welcome is due");
  assert.equal(importsUnlockedFor(access(t2, "ok"), true), true, "imports open");

  await saveSubscription(sub("sub_t", trialing, "past_due"));
  const t3 = await row(trialing);
  assert.equal(t3?.paid_at?.toString(), t2?.paid_at?.toString(), "a later failed payment keeps the first paid time");

  await saveSubscription(sub("sub_p", payer, "active"));
  assert.ok((await row(payer))?.paid_at, "skip-the-trial (active at once) is paid");

  // Accounts already paying before this shipped: the schema's backfill marks them paid and welcomed.
  await query(`insert into billing_accounts (user_id, plan, status, stripe_subscription_id) values ($1, 'individual', 'active', 'sub_old')`, [old]);
  await query(`update billing_accounts set paid_at = now(), paid_welcomed_at = now() where paid_at is null and status = 'active' and stripe_subscription_id is not null`);
  const o = await row(old);
  assert.ok(o?.paid_at && o.paid_welcomed_at, "backfill: paid, no welcome banner");
  console.log("paid-imports: all checks passed");
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
