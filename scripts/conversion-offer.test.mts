import { test } from "node:test";
import assert from "node:assert/strict";
import { conversionOfferRule } from "../lib/billing-messages.ts";

const now = Date.parse("2026-12-07T12:00:00Z");
const base = { state: "trial" as const, plan: "individual", status: null, canManage: true, row: null, endsAt: new Date(now + 24 * 3600_000) };

test("conversion offer: last 48 hours of a trial, or an expired trial, first subscription only", () => {
  assert.equal(conversionOfferRule(base, true, now), "ending");
  assert.equal(conversionOfferRule({ ...base, endsAt: new Date(now + 72 * 3600_000) }, true, now), null, "too early");
  assert.equal(conversionOfferRule({ ...base, state: "readonly", endsAt: null }, true, now), "expired");
  assert.equal(conversionOfferRule(base, false, now), null, "billing off");
  assert.equal(conversionOfferRule({ ...base, canManage: false }, true, now), null, "Members can't pay");
  assert.equal(conversionOfferRule({ ...base, row: { paid_at: null, stripe_subscription_id: "sub_1" } }, true, now), null, "card already on a subscription");
  assert.equal(conversionOfferRule({ ...base, state: "readonly", row: { paid_at: "2026-11-01", stripe_subscription_id: null } }, true, now), null, "paid before: a lapsed customer, not a trial");
  assert.equal(conversionOfferRule({ ...base, plan: "comp" }, true, now), null);
  assert.equal(conversionOfferRule({ ...base, state: "ok" }, true, now), null);
});

import { accessEndDay, cleanCancelFeedback } from "../lib/billing-messages.ts";

test("cancel feedback: known reasons only, short notes, skip allowed", () => {
  assert.deepEqual(cleanCancelFeedback("too_expensive", "  $9 is a lot\n for me  "), { reason: "too_expensive", note: "$9 is a lot for me" });
  assert.deepEqual(cleanCancelFeedback("hack'; drop", ""), { reason: null, note: null });
  assert.deepEqual(cleanCancelFeedback(null, null), { reason: null, note: null });
  assert.equal(cleanCancelFeedback("other", "x".repeat(900)).note!.length, 500);
  assert.equal(accessEndDay(Date.parse("2027-01-03T12:00:00Z") / 1000), "Sun, Jan 3, 2027");
});
