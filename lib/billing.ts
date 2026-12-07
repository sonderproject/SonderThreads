import { cache } from "react";
import { GRACE_DAYS, LEGACY_ORG_TRIAL_DAYS, ORG_CARD_TRIALS_FROM, ORG_NO_CARD_FROM, ORG_TRIAL_DAYS } from "@/lib/trial-limits";
export { GRACE_DAYS, ORG_CARD_TRIALS_FROM, ORG_NO_CARD_FROM, ORG_TRIAL_DAYS } from "@/lib/trial-limits";
import { isOwnerAccount } from "@/lib/owner";
import { IMPORT_LOCKED_MESSAGE, importsUnlockedRule } from "@/lib/billing-messages";
export { IMPORT_LOCKED_MESSAGE, PAID_WELCOME_MESSAGE } from "@/lib/billing-messages";
import Stripe from "stripe";
import { query, queryOne } from "@/lib/db/client";
import { alertOwner, logEvent } from "@/lib/events";
import { requireUserId } from "@/lib/current-user";
import { INDIVIDUAL_CENTS, MIN_ORG_SEATS, YEARLY_MONTHS_PAID, orgPriceTiersMatch, seatsAfterAdding, yearlyTiers, type BillingInterval, type Tier } from "@/lib/pricing";

/**
 * Billing. Individuals: $9/month after a 7-day free trial. Organizations buy
 * a number of seats (at least 1) after a 14-day free trial: $19 a seat up to
 * 18, $349 for 19–20, then $15 for each seat over 20 (lib/pricing.ts). The
 * older "seat" and "team" plans are kept only for any subscription already on
 * them. Accounts that existed before billing
 * started are "comp" (free for life). When a trial ends or payment fails for
 * more than 14 days, the account turns view-only: everything stays visible and
 * exportable, nothing can be added or changed. Nothing is enforced until
 * STRIPE_SECRET_KEY is set.
 */

export const INDIVIDUAL_TRIAL_DAYS = 7;
/**
 * Organizations created from this moment start their 14-day trial with a card
 * on Stripe (one free trial per card, like individuals). Older ones keep the
 * 30-day, no-card trial they signed up with.
 */
/**
 * Business without a card (owner's decision, Nov 30, 2026): organizations from ORG_CARD_TRIALS_FROM
 * that never added a card get a 14-day trial without one, from creation (or from this moment for
 * ones that were waiting at the card step). No limits during the trial (owner's decision, Dec 7, 2026):
 * any number of people and form responses, and "Export everything" stays open; only imports and backup
 * restores wait for the first payment (importsUnlockedFor). Adding a card keeps the days left.
 */
/**
 * Individuals: from this moment the 7-day trial needs no card (it starts at
 * sign-up, or now for anyone who signed up earlier and never added one). Until
 * the first payment, imports and restores are locked (see importsUnlockedFor).
 */
export const INDIVIDUAL_NO_CARD_FROM = new Date("2026-11-12T10:00:00Z");
export const PRICES = {
  individual: "threads_individual_monthly",
  // Stripe lookup key from before the rename to Surfdesk: keep it, live subscriptions use this price.
  org: "strynd_org_monthly",
  // Legacy organization prices, kept for subscriptions already on them.
  seat: "threads_org_seat_monthly",
  team: "threads_org_team_monthly",
} as const;
export type PaidPlan = keyof typeof PRICES;
/**
 * Yearly prices (Dec 3, 2026): made by the app itself the first time someone picks yearly, on the same
 * Stripe product as the monthly price, with every amount x10 (lib/pricing.ts), then checked against the formula.
 */
export const YEARLY_PRICES = {
  individual: "surfdesk_individual_yearly",
  org: "surfdesk_org_yearly",
} as const;
/** Plans whose Stripe quantity follows active members automatically (the old model). */
export const LEGACY_ORG_PLANS = ["seat", "team"] as const;

let client: Stripe | null = null;
export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  client ??= new Stripe(key);
  return client;
}
export function billingEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

const priceIds = new Map<string, string>();
export async function priceId(plan: PaidPlan, interval: BillingInterval = "month"): Promise<string> {
  if (interval === "year") {
    if (plan !== "individual" && plan !== "org") throw new Error("Yearly billing is only for the Individual and Business plans.");
    return yearlyPriceId(plan);
  }
  const key = PRICES[plan];
  const hit = priceIds.get(key);
  if (hit) return hit;
  const price = await findPrice(key);
  const id = price?.id;
  if (!id) throw new Error(`Stripe price ${key} not found.`);
  // Server-side guard: never charge organizations with a price that doesn't match lib/pricing.ts.
  if (plan === "org" && !orgPriceTiersMatch(price.tiers)) throw new Error(`Stripe price ${key} doesn't match Surfdesk's pricing.`);
  priceIds.set(key, id);
  return id;
}

async function findPrice(key: string): Promise<Stripe.Price | undefined> {
  const s = stripe();
  if (!s) throw new Error("Billing isn't set up yet.");
  const res = await s.prices.list({ lookup_keys: [key], active: true, limit: 1, expand: ["data.tiers"] });
  return res.data[0];
}

/** The verified yearly price, created from the monthly one the first time it's needed. */
async function yearlyPriceId(plan: "individual" | "org"): Promise<string> {
  const key = YEARLY_PRICES[plan];
  const hit = priceIds.get(key);
  if (hit) return hit;
  let price = await findPrice(key);
  if (!price) {
    const monthly = await findPrice(PRICES[plan]);
    if (!monthly) throw new Error(`Stripe price ${PRICES[plan]} not found.`);
    const product = typeof monthly.product === "string" ? monthly.product : monthly.product.id;
    const base = {
      product,
      currency: monthly.currency,
      lookup_key: key,
      nickname: plan === "org" ? "Business, yearly" : "Individual, yearly",
      tax_behavior: monthly.tax_behavior ?? undefined,
    } as const;
    try {
      price =
        plan === "org"
          ? await stripe()!.prices.create(
              {
                ...base,
                billing_scheme: "tiered",
                tiers_mode: "graduated",
                recurring: { interval: "year", usage_type: "licensed" },
                tiers: yearlyTiers((monthly.tiers ?? []) as Tier[]).map((t) => ({
                  up_to: t.up_to === null ? "inf" : t.up_to,
                  unit_amount: t.unit_amount ?? 0,
                  ...(t.flat_amount ? { flat_amount: t.flat_amount } : {}),
                })),
                expand: ["tiers"],
              })
          : await stripe()!.prices.create(
              { ...base, unit_amount: (monthly.unit_amount ?? 0) * YEARLY_MONTHS_PAID, recurring: { interval: "year" } });
    } catch {
      // Lookup keys are unique in Stripe: if another request made it first, use that one.
      price = await findPrice(key);
    }
  }
  if (!price) throw new Error(`Stripe price ${key} couldn't be created.`);
  const ok =
    price.recurring?.interval === "year" &&
    (plan === "org" ? orgPriceTiersMatch(price.tiers, "year") : price.unit_amount === INDIVIDUAL_CENTS * YEARLY_MONTHS_PAID);
  if (!ok) throw new Error(`Stripe price ${key} doesn't match Surfdesk's pricing.`);
  priceIds.set(key, price.id);
  return price.id;
}

export type BillingRow = {
  id: string;
  user_id: string | null;
  org_id: string | null;
  plan: "individual" | "org" | "seat" | "team" | "comp";
  status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  seats: number | null;
  current_period_end: string | null;
  past_due_since: string | null;
  cancel_at_period_end: boolean;
  save_offer_used_at: string | null;
  welcomed_subscription_id: string | null;
  /** "year" for yearly plans; "month" or null (older rows) for monthly. */
  billing_interval: BillingInterval | null;
  /** First time Stripe reported this account's subscription as active (a real payment). Unlocks imports. */
  paid_at: string | null;
  /** When the one-time "you can now import" welcome was closed. */
  paid_welcomed_at: string | null;
};

export type Access = {
  /**
   * ok: full use · trial: full use, free trial running · grace: payment failed, still full use ·
   * readonly: view-only · setup: new individual who hasn't started their trial (card first) yet
   */
  state: "ok" | "trial" | "grace" | "readonly" | "setup";
  scope: "individual" | "org";
  orgId: string | null;
  orgName: string | null;
  /** Can this person pay or change the plan? (Individuals, and organization admins.) */
  canManage: boolean;
  plan: BillingRow["plan"] | null;
  status: string | null;
  /** Trial end, or the end of the grace period. */
  endsAt: Date | null;
  seats: number;
  row: BillingRow | null;
};

const DAY = 86_400_000;

async function computeAccess(userId: string): Promise<Access> {
  const m = await queryOne<{ org_id: string; role: string; name: string; org_created: string; extra_days: number }>(
    `select m.org_id, m.role, o.name, o.created_at as org_created, o.trial_extra_days as extra_days
       from memberships m join organizations o on o.id = m.org_id
      where m.user_id = $1 and m.active limit 1`,
    [userId],
  );
  if (m) {
    const [row, seats] = await Promise.all([
      queryOne<BillingRow>(`select * from billing_accounts where org_id = $1`, [m.org_id]),
      activeSeats(m.org_id),
    ]);
    const orgBase = { scope: "org" as const, orgId: m.org_id, orgName: m.name, canManage: m.role === "admin", seats, row };
    if (new Date(m.org_created) >= ORG_CARD_TRIALS_FROM) {
      // Had a card (a subscription, even a canceled one): Stripe decides.
      if (row?.stripe_subscription_id) return { ...orgBase, ...decide(row, new Date(0)) };
      // No card yet: a 14-day trial from creation (or from ORG_NO_CARD_FROM for orgs that were waiting at the card step).
      const start = Math.max(new Date(m.org_created).getTime(), ORG_NO_CARD_FROM.getTime());
      return { ...orgBase, ...decide(row, new Date(start + (ORG_TRIAL_DAYS + (m.extra_days ?? 0)) * DAY)) };
    }
    // Extra days: granted by the owner in the command center.
    const trialEnd = new Date(new Date(m.org_created).getTime() + (LEGACY_ORG_TRIAL_DAYS + (m.extra_days ?? 0)) * DAY);
    return { ...decide(row, trialEnd), ...orgBase };
  }
  const [row, invited] = await Promise.all([
    queryOne<BillingRow>(`select * from billing_accounts where user_id = $1`, [userId]),
    // Someone invited to an organization joins it instead of starting a personal trial.
    queryOne(
      `select 1 from invitations i join users u on lower(u.email) = lower(i.email)
        where u.id = $1 and i.accepted_at is null and i.expires_at > now() limit 1`,
      [userId],
    ),
  ]);
  const base = { scope: "individual" as const, orgId: null, orgName: null, canManage: true, seats: 1, row };
  // The owner's master account (id and email, lib/owner.ts) always has full, free access: no trial, never billed.
  const me = await queryOne<{ email: string }>(`select email from users where id = $1`, [userId]);
  if (me && isOwnerAccount(userId, me.email)) {
    return { ...base, state: "ok", plan: "comp", status: "comp", endsAt: null };
  }
  if (invited && !row?.stripe_subscription_id && row?.plan !== "comp") {
    return { ...base, state: "ok", plan: row?.plan ?? null, status: row?.status ?? null, endsAt: null };
  }
  // Individuals: a 7-day trial without a card, from sign-up (or from INDIVIDUAL_NO_CARD_FROM for older accounts).
  const user = await queryOne<{ created_at: string; extra_days: number }>(`select created_at, trial_extra_days as extra_days from users where id = $1`, [userId]);
  const start = Math.max(new Date(user?.created_at ?? Date.now()).getTime(), INDIVIDUAL_NO_CARD_FROM.getTime());
  return { ...base, ...decide(row, new Date(start + (INDIVIDUAL_TRIAL_DAYS + (user?.extra_days ?? 0)) * DAY)) };
}

function decide(row: BillingRow | null, trialEnd: Date): Pick<Access, "state" | "plan" | "status" | "endsAt"> {
  const plan = row?.plan ?? null;
  const status = row?.status ?? null;
  if (plan === "comp" || status === "comp") return { state: "ok", plan, status, endsAt: null };
  if (status === "active") return { state: "ok", plan, status, endsAt: null };
  if (status === "trialing" && row?.stripe_subscription_id) return { state: "ok", plan, status, endsAt: null };
  if ((status === "past_due" || status === "unpaid") && row?.past_due_since) {
    const graceEnd = new Date(new Date(row.past_due_since).getTime() + GRACE_DAYS * DAY);
    if (graceEnd > new Date()) return { state: "grace", plan, status, endsAt: graceEnd };
    return { state: "readonly", plan, status, endsAt: graceEnd };
  }
  // No paid subscription (never subscribed, or canceled): the free trial decides.
  if (trialEnd > new Date()) return { state: "trial", plan, status, endsAt: trialEnd };
  return { state: "readonly", plan, status, endsAt: trialEnd };
}

/** This person's access, once per request. Everyone has full access until Stripe is configured. */
export const getAccess = cache(async (): Promise<Access> => {
  const userId = await requireUserId();
  const access = await computeAccess(userId);
  if (!billingEnabled() && (access.state === "readonly" || access.state === "setup")) return { ...access, state: "ok" };
  return access;
});

/** Like getAccess, but read fresh, e.g. right after Checkout saved a new subscription in this same request. */
export async function getFreshAccess(): Promise<Access> {
  const access = await computeAccess(await requireUserId());
  if (!billingEnabled() && (access.state === "readonly" || access.state === "setup")) return { ...access, state: "ok" };
  return access;
}

export class ReadOnlyError extends Error {}

/** Every add/edit/delete calls this first. View-only accounts get a clear message instead. */
export async function assertCanWrite(): Promise<void> {
  const a = await getAccess();
  if (a.state !== "readonly" && a.state !== "setup") return;
  const notStarted = !a.row?.stripe_subscription_id && a.endsAt === null;
  throw new ReadOnlyError(
    a.scope === "org" && !a.canManage
      ? notStarted
        ? `${a.orgName}'s free trial hasn't started yet. Ask your organization admin to start it in Settings → Subscription.`
        : `${a.orgName}'s subscription has ended, so Surfdesk is view-only. Ask your organization admin to renew it.`
      : notStarted
        ? "Start your free trial in Settings → Subscription to begin adding and editing."
        : "Your free trial has ended, so Surfdesk is view-only. Subscribe in Settings → Billing to keep adding and editing.",
  );
}

/** The view-only message for this account, or null when it can add and edit (for actions that return results instead of throwing). */
export async function readOnlyReason(): Promise<string | null> {
  try {
    await assertCanWrite();
    return null;
  } catch (err) {
    if (err instanceof ReadOnlyError) return err.message;
    throw err;
  }
}

export async function activeSeats(orgId: string): Promise<number> {
  const r = await queryOne<{ n: number }>(`select count(*)::int as n from memberships where org_id = $1 and active`, [orgId]);
  return Math.max(1, r?.n ?? 1);
}

/**
 * After staff join or leave. Only the older per-member plans follow the
 * member count automatically; on the current plan the admin buys seats
 * (see changeSeats in lib/actions/billing.ts) and invites are capped by them.
 */
export async function syncOrgSeats(orgId: string): Promise<void> {
  const s = stripe();
  if (!s) return;
  const row = await queryOne<BillingRow>(`select * from billing_accounts where org_id = $1`, [orgId]);
  if (!row?.stripe_subscription_id || !(LEGACY_ORG_PLANS as readonly string[]).includes(row.plan)) return;
  try {
    const seats = await activeSeats(orgId);
    const sub = await s.subscriptions.retrieve(row.stripe_subscription_id);
    const item = sub.items.data[0];
    if (!item || item.quantity === seats || sub.status === "canceled") return;
    await s.subscriptions.update(sub.id, {
      items: [{ id: item.id, quantity: seats }],
      proration_behavior: "create_prorations",
    });
    await query(`update billing_accounts set seats = $1, updated_at = now() where id = $2`, [seats, row.id]);
  } catch (err) {
    console.error("[billing] seat sync failed", err);
  }
}

/** Monthly or yearly, from the subscription's price. */
export function subscriptionInterval(sub: Stripe.Subscription): BillingInterval {
  return sub.items.data[0]?.price?.recurring?.interval === "year" ? "year" : "month";
}

/** Mirrors a Stripe subscription into billing_accounts (from the webhook and after checkout). */
export async function saveSubscription(sub: Stripe.Subscription): Promise<void> {
  const kind = sub.metadata?.kind;
  const ownerId = sub.metadata?.owner_id;
  const plan = sub.metadata?.plan;
  if ((kind !== "user" && kind !== "org") || !ownerId || !plan || !(plan in PRICES)) return;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const status = sub.status;
  const seats = sub.items.data[0]?.quantity ?? null;
  const periodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
  const interval = subscriptionInterval(sub);
  const col = kind === "user" ? "user_id" : "org_id";
  const pastDue = status === "past_due" || status === "unpaid";
  await query(
    `insert into billing_accounts (${col}, plan, status, stripe_customer_id, stripe_subscription_id, seats, current_period_end, past_due_since, cancel_at_period_end, billing_interval, paid_at)
     values ($1, $2, $3, $4, $5, $6, $7, case when $8 then now() end, $9, $10, case when $3 = 'active' then now() end)
     on conflict (${col}) do update set
       plan = case when billing_accounts.plan = 'comp' then 'comp' else excluded.plan end,
       status = case when billing_accounts.plan = 'comp' then 'comp' else excluded.status end,
       stripe_customer_id = excluded.stripe_customer_id,
       stripe_subscription_id = excluded.stripe_subscription_id,
       seats = excluded.seats,
       current_period_end = excluded.current_period_end,
       past_due_since = case when $8 then coalesce(billing_accounts.past_due_since, now()) end,
       cancel_at_period_end = excluded.cancel_at_period_end,
       billing_interval = excluded.billing_interval,
       paid_at = coalesce(billing_accounts.paid_at, excluded.paid_at),
       updated_at = now()`,
    [ownerId, plan, status, customer, sub.id, seats, periodEnd, pastDue, Boolean(sub.cancel_at_period_end), interval],
  );
}

/** The Stripe customer for this account, created the first time someone subscribes. */
export async function customerFor(kind: "user" | "org", ownerId: string, email: string, name: string): Promise<string> {
  const s = stripe();
  if (!s) throw new Error("Billing isn't set up yet.");
  const col = kind === "user" ? "user_id" : "org_id";
  const row = await queryOne<{ stripe_customer_id: string | null }>(
    `select stripe_customer_id from billing_accounts where ${col} = $1`,
    [ownerId],
  );
  if (row?.stripe_customer_id) return row.stripe_customer_id;
  const c = await s.customers.create({ email, name, metadata: { kind, owner_id: ownerId, app: "threads" } });
  await query(
    `insert into billing_accounts (${col}, plan, status, stripe_customer_id) values ($1, $2, 'trialing', $3)
     on conflict (${col}) do update set stripe_customer_id = excluded.stripe_customer_id, updated_at = now()`,
    [ownerId, kind === "user" ? "individual" : "org", c.id],
  );
  return c.id;
}

/**
 * One free trial per card: if a new trial (individual or organization) uses a
 * card that already had one (under any account), the trial ends now and
 * billing starts today.
 * Stripe gives every card number the same fingerprint, whatever email is used.
 */
export async function enforceOneTrialPerCard(sub: Stripe.Subscription): Promise<void> {
  const s = stripe();
  // Individuals' trials always start with a card; organizations only on card-first trials (older ones keep their days).
  if (!s || sub.status !== "trialing" || !(sub.metadata?.kind === "user" || (sub.metadata?.kind === "org" && sub.metadata?.card_trial === "1"))) return;
  const pmId = typeof sub.default_payment_method === "string" ? sub.default_payment_method : sub.default_payment_method?.id;
  if (!pmId) return;
  const pm = await s.paymentMethods.retrieve(pmId);
  const fingerprint = pm.card?.fingerprint;
  if (!fingerprint) return;
  await query(
    `insert into trial_cards (fingerprint, user_id, subscription_id) values ($1, $2, $3) on conflict (fingerprint) do nothing`,
    [fingerprint, sub.metadata.owner_id, sub.id],
  );
  const first = await queryOne<{ subscription_id: string }>(`select subscription_id from trial_cards where fingerprint = $1`, [fingerprint]);
  if (first && first.subscription_id !== sub.id) {
    const ended = await s.subscriptions.update(sub.id, { trial_end: "now", proration_behavior: "none" });
    await saveSubscription(ended);
  }
}

/**
 * 30% off the first month (skip the trial, or the conversion offer) is meant once per card. Stripe Checkout
 * charges before we can see the card, so this records each discounted first payment's card afterwards and
 * tells the owner if a card comes back on another account (nothing is charged or changed automatically).
 * Also logs offer.converted for the conversion offer. Runs from the webhook and after Checkout; once per
 * subscription (offer_cards primary key).
 */
export async function recordOfferCard(sub: Stripe.Subscription): Promise<void> {
  const s = stripe();
  if (!s || sub.metadata?.skipped_trial !== "1" || sub.status !== "active") return;
  const pmId = typeof sub.default_payment_method === "string" ? sub.default_payment_method : sub.default_payment_method?.id;
  const fingerprint = pmId ? (await s.paymentMethods.retrieve(pmId)).card?.fingerprint ?? null : null;
  const owner = sub.metadata.owner_id;
  const inserted = await query(
    `insert into offer_cards (subscription_id, fingerprint, owner_id, offer) values ($1, $2, $3, $4)
     on conflict (subscription_id) do nothing returning subscription_id`,
    [sub.id, fingerprint, owner, sub.metadata.conversion_offer ?? "skip"],
  );
  if (!inserted.length) return;
  if (sub.metadata.conversion_offer) {
    await logEvent("offer.converted", `Paid with 30% off the first month (${sub.metadata.conversion_offer})`, {
      meta: { owner, offer: sub.metadata.conversion_offer, subscription: sub.id },
    });
  }
  if (!fingerprint) return;
  const earlier = await queryOne<{ owner_id: string }>(
    `select owner_id from offer_cards where fingerprint = $1 and owner_id <> $2 and subscription_id <> $3 limit 1`,
    [fingerprint, owner, sub.id],
  );
  if (earlier) {
    await logEvent("offer.card_reused", "30% first-month offer used again with the same card on another account", {
      level: "warn",
      meta: { owner, earlier: earlier.owner_id, subscription: sub.id },
    });
    await alertOwner("First-month offer used twice on one card", [
      "A card that already got 30% off a first month just got it again on another account.",
      `Subscription ${sub.id}. Nothing was changed; check it in Stripe if it keeps happening.`,
    ]);
  }
}

/**
 * The cancel-flow offer: Individual drops from $9 to $5 a month for 2 months,
 * then goes back to $9. Offered once per account, ever. The coupon lives in
 * Stripe and is created the first time anyone accepts it.
 */
export const SAVE_OFFER = { couponId: "threads_save_5_for_2", monthly: 5, months: 2 } as const;

export async function saveOfferCoupon(): Promise<string> {
  const s = stripe();
  if (!s) throw new Error("Billing isn't set up yet.");
  try {
    return (await s.coupons.retrieve(SAVE_OFFER.couponId)).id;
  } catch {
    const c = await s.coupons.create({
      id: SAVE_OFFER.couponId,
      name: "Stay for $5/month",
      amount_off: 400,
      currency: "usd",
      duration: "repeating",
      duration_in_months: SAVE_OFFER.months,
    });
    return c.id;
  }
}

/**
 * "Skip the trial": start paying today and get 30% off the first month. Only
 * for a first subscription (instead of the free trial). The coupon lives in
 * Stripe and is created the first time anyone uses it.
 */
// Coupon id from before the rename to Surfdesk: keep it (it already exists in Stripe).
export const SKIP_TRIAL_OFFER = { couponId: "strynd_skip_trial_30_once", percentOff: 30 } as const;

export async function skipTrialCoupon(): Promise<string> {
  const s = stripe();
  if (!s) throw new Error("Billing isn't set up yet.");
  try {
    return (await s.coupons.retrieve(SKIP_TRIAL_OFFER.couponId)).id;
  } catch {
    const c = await s.coupons.create({
      id: SKIP_TRIAL_OFFER.couponId,
      name: "Skipped the trial: 30% off the first month",
      percent_off: SKIP_TRIAL_OFFER.percentOff,
      duration: "once",
    });
    return c.id;
  }
}

/** Can this account still get the "$5 for 2 months" offer when it cancels? */
export function saveOfferEligible(a: Access): boolean {
  const r = a.row;
  return (
    a.scope === "individual" &&
    r?.plan === "individual" &&
    // The "$5 for 2 months" offer is for monthly plans; yearly is already paid ahead.
    r.billing_interval !== "year" &&
    Boolean(r.stripe_subscription_id) &&
    (r.status === "active" || r.status === "trialing") &&
    !r.save_offer_used_at
  );
}

export type SeatUsage = {
  active: number;
  pending: number;
  /** Seats paid for, or null when not capped (free trial, comp, or an older per-member plan). */
  purchased: number | null;
};

/** Seats in use (active members + pending invites) against seats paid for. */
export async function seatUsage(orgId: string): Promise<SeatUsage> {
  const r = await queryOne<{ active: number; pending: number; plan: string | null; status: string | null; seats: number | null; sub: string | null }>(
    `select (select count(*)::int from memberships where org_id = $1 and active) as active,
            (select count(*)::int from invitations where org_id = $1 and accepted_at is null and expires_at > now()) as pending,
            b.plan, b.status, b.seats, b.stripe_subscription_id as sub
       from (select 1) x left join billing_accounts b on b.org_id = $1`,
    [orgId],
  );
  const capped =
    r?.plan === "org" && Boolean(r.sub) && r.status !== "canceled" && typeof r.seats === "number" && r.seats >= MIN_ORG_SEATS;
  return { active: r?.active ?? 0, pending: r?.pending ?? 0, purchased: capped ? r!.seats : null };
}

export class SeatLimitError extends Error {}

/**
 * Throws when adding one more person (a new invite, or someone joining or
 * coming back) would go past the seats paid for. `replacingInvite` is true
 * when a new invite replaces an earlier one for the same address, and
 * `fromPendingInvite` when an already-counted invite is being accepted.
 */
export async function assertSeatAvailable(orgId: string, opts: { replacingInvite?: boolean; fromPendingInvite?: boolean } = {}): Promise<void> {
  const u = await seatUsage(orgId);
  if (u.purchased === null) return;
  if (seatsAfterAdding(u.active, u.pending, opts) > u.purchased) {
    throw new SeatLimitError(
      `All ${u.purchased} seats are in use (${u.active} members, ${u.pending} pending ${u.pending === 1 ? "invite" : "invites"}). Add seats in Billing, or cancel a pending invite.`,
    );
  }
}

/**
 * Bulk imports (CSV/Excel/list files, turning a list into people) and backup restores need a PAID subscription
 * (owner's decision, Dec 5, 2026): a trial never has them, card or not, so a trial can't be reset by
 * export → new account → import. "Paid" is only what Stripe told us: billing_accounts.paid_at is set by
 * saveSubscription the first time a subscription is `active` (webhook or a Checkout re-read from Stripe),
 * never from anything the browser sends. Free-for-life accounts always have them. Typing people in by hand
 * and attaching files are never limited.
 */
export function importsUnlockedFor(a: Access, billingOn = billingEnabled()): boolean {
  return importsUnlockedRule(a, billingOn);
}

export class ImportLockedError extends Error {
  constructor() {
    super(IMPORT_LOCKED_MESSAGE);
  }
}

/** Every bulk import and backup restore calls this (after assertCanWrite). */
export async function assertImportsUnlocked(): Promise<void> {
  if (!importsUnlockedFor(await getAccess())) throw new ImportLockedError();
}

