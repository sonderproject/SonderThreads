/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/conversion-offer.test.ts
 * Conversion offer (Dec 7, 2026): each discounted first month's card is recorded once, offer.converted is
 * counted once, and a card reused on another account is reported (nothing is charged or changed).
 */
import assert from "node:assert/strict";
process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
import type Stripe from "stripe";
import { query } from "@/lib/db/client";
import { recordOfferCard, stripe } from "@/lib/billing";
import { conversionOfferFunnel } from "@/lib/owner-stats";

const s = stripe()!;
(s.paymentMethods as unknown as { retrieve: () => Promise<unknown> }).retrieve = async () => ({ card: { fingerprint: "fp_same" } });

const sub = (id: string, owner: string, meta: Record<string, string>, status = "active") =>
  ({ id, status, default_payment_method: "pm_1", metadata: { kind: "user", owner_id: owner, plan: "individual", ...meta } }) as unknown as Stripe.Subscription;

async function main() {
  await query("select 1");
  const [a, b] = (await query<{ id: string }>(`insert into users (email, name) values ('o1@example.com','A'),('o2@example.com','B') returning id`)).map((u) => u.id);

  await recordOfferCard(sub("sub_trialing", a, { skipped_trial: "1", conversion_offer: "ending" }, "incomplete"));
  assert.equal((await query(`select 1 from offer_cards`)).length, 0, "only once the first payment went through");

  await recordOfferCard(sub("sub_a", a, { skipped_trial: "1", conversion_offer: "ending" }));
  await recordOfferCard(sub("sub_a", a, { skipped_trial: "1", conversion_offer: "ending" })); // webhook + after Checkout
  await recordOfferCard(sub("sub_plain", a, {}));
  assert.equal((await query(`select 1 from offer_cards`)).length, 1, "once per subscription, discounted ones only");

  await recordOfferCard(sub("sub_b", b, { skipped_trial: "1", conversion_offer: "expired" }));
  const f = await conversionOfferFunnel();
  assert.equal(f.converted, 2, "two accounts paid with the offer");
  assert.equal(f.reused, 1, "the same card on a second account is reported");
  console.log("conversion-offer: ok");
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
