/**
 * No-card Business trial limits (owner's decision, Nov 30, 2026). Plain constants, safe anywhere.
 * The database enforces the same numbers (org_trial_limited, people_trial_cap and
 * form_submissions_trial_cap in lib/db/schema.ts); keep them in step.
 */
export const ORG_TRIAL_PEOPLE_LIMIT = 25;
/** Trial dates and lengths (lib/billing.ts decides access with them; lib/org-plan.ts reads them for referrals). */
export const ORG_TRIAL_DAYS = 14;
export const ORG_CARD_TRIALS_FROM = new Date("2026-11-12T09:00:00Z");
export const ORG_NO_CARD_FROM = new Date("2026-11-30T12:00:00Z");
export const LEGACY_ORG_TRIAL_DAYS = 30;
export const GRACE_DAYS = 14;
export const ORG_TRIAL_FORM_LIMIT = 10;

/** Is this error the database's free-trial limit? */
export function isTrialLimitError(err: unknown): boolean {
  const e = err as { hint?: string; message?: string } | null;
  return e?.hint === "trial_limit" || /during the free trial an organization/i.test(e?.message ?? "");
}
