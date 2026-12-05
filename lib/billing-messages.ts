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
