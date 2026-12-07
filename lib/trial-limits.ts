/**
 * Trial dates and lengths. No-card Business trials have no people or form-response caps since Dec 7, 2026
 * (owner's decision: the more a team puts in, the more it's theirs). lib/billing.ts decides access with them.
 */
export const ORG_TRIAL_DAYS = 14;
export const ORG_CARD_TRIALS_FROM = new Date("2026-11-12T09:00:00Z");
export const ORG_NO_CARD_FROM = new Date("2026-11-30T12:00:00Z");
export const LEGACY_ORG_TRIAL_DAYS = 30;
export const GRACE_DAYS = 14;
