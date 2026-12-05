import { test } from "node:test";
import assert from "node:assert/strict";
import { importsUnlockedRule } from "../lib/billing-messages.ts";

const acc = (state: "ok" | "trial" | "grace" | "readonly" | "setup", over: { plan?: string | null; status?: string | null; paid_at?: string | null } = {}) => ({
  state,
  plan: over.plan ?? "individual",
  status: over.status ?? null,
  row: { paid_at: over.paid_at ?? null },
});
const PAID = "2026-12-05T10:00:00Z";

test("trials never get imports, with or without a card", () => {
  assert.equal(importsUnlockedRule(acc("trial"), true), false, "no-card trial");
  assert.equal(importsUnlockedRule(acc("ok", { status: "trialing" }), true), false, "card on file, not charged yet");
  assert.equal(importsUnlockedRule({ ...acc("ok"), row: null }, true), false, "invited, no billing row");
});

test("a verified payment unlocks them", () => {
  assert.equal(importsUnlockedRule(acc("ok", { status: "active", paid_at: PAID }), true), true);
  assert.equal(importsUnlockedRule(acc("grace", { status: "past_due", paid_at: PAID }), true), true, "renewal failed, still in grace");
  assert.equal(importsUnlockedRule(acc("grace", { status: "past_due" }), true), false, "first charge failed: never paid");
});

test("view-only accounts don't, even if they paid before", () => {
  assert.equal(importsUnlockedRule(acc("readonly", { status: "canceled", paid_at: PAID }), true), false);
});

test("free for life, and billing switched off, always do", () => {
  assert.equal(importsUnlockedRule(acc("ok", { plan: "comp", status: "comp" }), true), true);
  assert.equal(importsUnlockedRule(acc("trial"), false), true);
});
