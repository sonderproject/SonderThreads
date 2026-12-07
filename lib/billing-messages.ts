/**
 * Billing wording and plain rules, safe to import from client components and tests (lib/billing.ts is
 * server-only). Tested in scripts/imports-unlocked.test.mts.
 */
export const IMPORT_LOCKED_MESSAGE = "Unlock data imports and backup restoration with a paid Surfdesk subscription.";
export const PAID_WELCOME_MESSAGE = "Welcome to Surfdesk! You can now import your existing data and restore previous backups.";

type AccessLike = {
  state: "ok" | "trial" | "grace" | "readonly" | "setup";
  plan: string | null;
  status: string | null;
  row: { paid_at: string | null } | null;
};

/**
 * Bulk imports and backup restores need a PAID subscription (owner's decision, Dec 5, 2026): free-for-life
 * accounts, or an account Stripe has reported active at least once (billing_accounts.paid_at) that still has
 * full use (paid, or a failed payment still in its grace period). Never a trial, card or not.
 */
export function importsUnlockedRule(a: AccessLike, billingOn: boolean): boolean {
  if (!billingOn) return true;
  if (a.plan === "comp" || a.status === "comp") return true;
  return Boolean(a.row?.paid_at) && (a.state === "ok" || a.state === "grace");
}

/** The conversion offer (Phase 4, Dec 7, 2026): 30% off the first month, reusing the skip-the-trial coupon. */
export const CONVERSION_OFFER_MESSAGE = "Keep everything you've built. Continue with 30% off your first month.";
/** Shown in the last 48 hours of a trial. No countdown. */
export const CONVERSION_OFFER_WINDOW_MS = 48 * 60 * 60 * 1000;

type OfferAccessLike = Omit<AccessLike, "row"> & {
  canManage: boolean;
  endsAt: Date | null;
  row: { paid_at: string | null; stripe_subscription_id: string | null } | null;
};

/** A first subscription only: never had a Stripe subscription, never paid, not free for life. */
export function neverSubscribed(a: Pick<OfferAccessLike, "plan" | "status" | "row">): boolean {
  if (a.plan === "comp" || a.status === "comp") return false;
  return !a.row?.stripe_subscription_id && !a.row?.paid_at;
}

/**
 * When to show "30% off your first month": "ending" in the last 48 hours of a trial, "expired" once a trial
 * has ended without a subscription; null otherwise (or for people who can't pay, like organization Members).
 */
export function conversionOfferRule(a: OfferAccessLike, billingOn: boolean, now = Date.now()): "ending" | "expired" | null {
  if (!billingOn || !a.canManage || !neverSubscribed(a)) return null;
  if (a.state === "readonly") return "expired";
  if (a.state === "trial" && a.endsAt && a.endsAt.getTime() > now && a.endsAt.getTime() - now <= CONVERSION_OFFER_WINDOW_MS) return "ending";
  return null;
}
