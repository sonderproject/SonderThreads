"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { query, queryOne } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { appUrl } from "@/lib/email";
import { logEvent } from "@/lib/events";
import { toActionResult, type ActionResult } from "@/lib/validation";
import { MAX_SELF_SERVE_SEATS, MIN_ORG_SEATS, minimumSeats, priceCents, type BillingInterval } from "@/lib/pricing";
import {
  INDIVIDUAL_TRIAL_DAYS,
  ORG_TRIAL_DAYS,
  customerFor,
  billingEnabled,
  enforceOneTrialPerCard,
  recordOfferCard,
  skipTrialCoupon,
  getAccess,
  importsUnlockedFor,
  priceId,
  saveOfferCoupon,
  saveOfferEligible,
  saveSubscription,
  seatUsage,
  subscriptionInterval,
  stripe,
  type Access,
  type PaidPlan,
} from "@/lib/billing";
import { cleanCancelFeedback, conversionOfferRule, neverSubscribed } from "@/lib/billing-messages";

/** Seats asked for, checked on the server: whole number, at least 1 and at least what's in use, at most the self-serve limit. */
function validSeats(raw: FormDataEntryValue | null | undefined, inUse: number): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < minimumSeats(inUse, 0) || n > MAX_SELF_SERVE_SEATS) return null;
  return n;
}

/** Settings → Billing → Subscribe: sends the person to Stripe Checkout. */
export async function startCheckout(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const s = stripe();
  if (!s) redirect("/billing?error=not-set-up");
  const access = await getAccess();
  if (!access.canManage) redirect("/billing?error=admin");
  // From the guided organization set-up (app/setup/org/plan): come back into it, not to Billing.
  const fromSetup = formData.get("from") === "setup";
  // Auto-renewal consent (California): the checkbox is required in the form; refuse without it.
  if (formData.get("renewal_consent") !== "on") redirect(fromSetup ? "/setup/org/plan?error=consent" : "/billing?error=consent");
  // Organizations always get the seat-based plan; the price comes from lib/pricing.ts via the verified Stripe price.
  const plan: PaidPlan = access.scope === "individual" ? "individual" : "org";
  // Monthly or yearly (2 months free, no refunds). Anything but "year" is monthly.
  const interval: BillingInterval = formData.get("interval") === "year" ? "year" : "month";

  const me = await queryOne<{ email: string; name: string | null }>(`select email, name from users where id = $1`, [userId]);
  const kind = access.scope === "org" ? "org" : "user";
  const ownerId = kind === "org" ? access.orgId! : userId;
  const customer = await customerFor(kind, ownerId, me?.email ?? "", kind === "org" ? access.orgName! : me?.name || me?.email || "");
  let quantity = 1;
  if (kind === "org") {
    const u = await seatUsage(ownerId);
    const seats = validSeats(formData.get("seats"), u.active + u.pending);
    if (seats === null) redirect(fromSetup ? "/setup/org/plan?error=seats" : "/billing?error=seats");
    quantity = seats!;
  }

  // Adding a card during a free trial keeps the days left (Stripe needs a trial end at least 2 days out,
  // so the last day or two round up). After the trial has ended, billing starts today.
  const minEnd = Date.now() + 2 * 86_400_000 + 10 * 60_000;
  const trialEnd =
    access.state === "trial" && access.endsAt && !access.row?.stripe_subscription_id
      ? Math.floor(Math.max(access.endsAt.getTime(), minEnd) / 1000)
      : undefined;
  // Card-first trials (new organizations) start here: 14 days.
  const firstTrial = !access.row?.stripe_subscription_id && access.state === "setup";
  // "Skip the trial": a first subscription can start paying today with 30% off the first month instead.
  // Also open to a trial that ended without ever subscribing (the conversion offer, Dec 7, 2026).
  const skip =
    formData.get("skip") === "1" && neverSubscribed(access) && (access.state === "setup" || access.state === "trial" || access.state === "readonly");
  // Which offer screen it came from, for the owner's Growth numbers ("ending" or "expired"); checked, never trusted.
  const offer = skip && interval === "month" ? conversionOfferRule(access, billingEnabled()) : null;
  // The skip offer is 30% off the first month; yearly already has 2 months free, so yearly skips start today at the yearly price.
  const coupon = skip && interval === "month" ? await skipTrialCoupon() : null;
  // card_trial marks a fresh card-first trial, which the one-trial-per-card check applies to.
  const metadata = {
    kind,
    owner_id: ownerId,
    plan,
    interval,
    // When they ticked "renews automatically" (evidence of consent, kept on the Stripe subscription).
    renewal_consent_at: new Date().toISOString(),
    // Org trials that add a card mid-trial count too: one free trial per card, ever.
    ...((firstTrial && !trialEnd && !skip) || (kind === "org" && trialEnd && !skip) ? { card_trial: "1" } : {}),
    ...(skip ? { skipped_trial: "1" } : {}),
    ...(offer ? { conversion_offer: offer } : {}),
    // Coming back after a subscription ended (owner's Growth tab: billing.reactivated).
    ...(access.row?.stripe_subscription_id && access.status === "canceled" ? { reactivated: "1" } : {}),
  };
  if (offer) await logEvent("offer.checkout", `Started checkout with 30% off (${offer})`, { meta: { owner: ownerId, offer } });

  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    line_items: [{ price: await priceId(plan, interval), quantity }],
    subscription_data: {
      metadata,
      ...(trialEnd && !skip ? { trial_end: trialEnd } : {}),
      ...(firstTrial && !trialEnd && !skip ? { trial_period_days: kind === "org" ? ORG_TRIAL_DAYS : INDIVIDUAL_TRIAL_DAYS } : {}),
    },
    payment_method_collection: "always",
    metadata,
    // Stripe takes either a set discount or customer-entered promo codes, not both.
    ...(coupon ? { discounts: [{ coupon }] } : { allow_promotion_codes: true }),
    success_url: fromSetup ? `${appUrl()}/setup/org/team?checkout={CHECKOUT_SESSION_ID}` : `${appUrl()}/billing?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: fromSetup ? `${appUrl()}/setup/org/plan` : `${appUrl()}/billing`,
  });
  redirect(session.url!);
}

/** After Checkout: save the subscription right away instead of waiting for the webhook. */
export async function confirmCheckout(sessionId: string): Promise<void> {
  const s = stripe();
  if (!s || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return;
  const access = await getAccess();
  const session = await s.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
  const ownerId = access.scope === "org" ? access.orgId : await requireUserId();
  if (session.metadata?.owner_id !== ownerId) return; // someone else's checkout
  if (session.subscription && typeof session.subscription !== "string") {
    await saveSubscription(session.subscription);
    await enforceOneTrialPerCard(session.subscription);
    await recordOfferCard(session.subscription);
  }
}

/** Settings → Billing → Manage: Stripe's billing portal (card, invoices, plan, cancel). */
export async function openBillingPortal(): Promise<void> {
  await requireUserId();
  const s = stripe();
  const access = await getAccess();
  if (!s || !access.canManage || !access.row?.stripe_customer_id) redirect("/billing");
  const portal = await s.billingPortal.sessions.create({
    customer: access.row!.stripe_customer_id!,
    return_url: `${appUrl()}/billing`,
  });
  redirect(portal.url);
}

/** The subscription this person may manage, or back to Settings. */
async function manageable() {
  await requireUserId();
  const s = stripe();
  const access = await getAccess();
  const subId = access.row?.stripe_subscription_id;
  if (!s || !access.canManage || !subId || access.plan === "comp") redirect("/settings#billing");
  return { s: s!, access, subId: subId! };
}

/** The cancel flow's optional reason and note, kept for the owner (Phase 5). Never blocks canceling. */
async function keepCancelFeedback(access: Access, formData: FormData | undefined, offerAccepted: boolean): Promise<void> {
  const { reason, note } = cleanCancelFeedback(formData?.get("reason"), formData?.get("note"));
  const offerShown = formData?.get("offer_shown") === "1";
  await query(
    `insert into cancel_feedback (user_id, org_id, reason, note, offer_shown, offer_accepted) values ($1, $2, $3, $4, $5, $6)`,
    [await requireUserId(), access.scope === "org" ? access.orgId : null, reason, note, offerShown, offerAccepted],
  ).catch((err) => console.error("[billing] cancel feedback", err));
}

/** Cancel flow steps for the owner's Growth tab: the window opened, or the $5 offer was shown. */
export async function noteCancelStep(step: "started" | "offer_shown"): Promise<void> {
  const access = await getAccess();
  if (!access.canManage || !access.row?.stripe_subscription_id) return;
  const owner = access.scope === "org" && access.orgId ? access.orgId : await requireUserId();
  await logEvent(step === "started" ? "cancel.started" : "cancel.offer_shown", step === "started" ? "Opened cancel" : "Saw the $5 offer", {
    meta: { owner },
  });
}

/** Settings → Subscription → Cancel: renewal turns off; access lasts until the paid period ends. */
export async function cancelSubscription(formData?: FormData): Promise<void> {
  const { s, access, subId } = await manageable();
  await saveSubscription(await s.subscriptions.update(subId, { cancel_at_period_end: true }));
  await keepCancelFeedback(access, formData, false);
  revalidatePath("/", "layout");
  redirect("/settings?billing=canceled#billing");
}

/** Undo a cancel before the period ends. */
export async function resumeSubscription(): Promise<void> {
  const { s, access, subId } = await manageable();
  await saveSubscription(await s.subscriptions.update(subId, { cancel_at_period_end: false }));
  await logEvent("billing.reactivated", "Turned renewal back on after canceling", {
    meta: { owner: access.scope === "org" && access.orgId ? access.orgId : await requireUserId(), how: "resume" },
  });
  revalidatePath("/", "layout");
  redirect("/settings?billing=resumed#billing");
}

/** The cancel-flow offer: $5/month for 2 months instead of canceling. Once per account. */
export async function acceptSaveOffer(formData?: FormData): Promise<void> {
  const { s, access, subId } = await manageable();
  if (!saveOfferEligible(access)) redirect("/settings#billing");
  // Claim the offer first so a double-click can't apply it twice.
  const claimed = await queryOne<{ id: string }>(
    `update billing_accounts set save_offer_used_at = now(), updated_at = now()
      where id = $1 and save_offer_used_at is null returning id`,
    [access.row!.id],
  );
  if (!claimed) redirect("/settings#billing");
  try {
    const coupon = await saveOfferCoupon();
    const sub = await s.subscriptions.update(subId, { discounts: [{ coupon }], cancel_at_period_end: false });
    await saveSubscription(sub);
    await keepCancelFeedback(access, formData, true);
    await logEvent("cancel.offer_accepted", "Kept Surfdesk with the $5 offer", { meta: { owner: access.row!.user_id ?? access.row!.org_id } });
  } catch (err) {
    console.error("[billing] save offer failed", err);
    await query(`update billing_accounts set save_offer_used_at = null where id = $1`, [access.row!.id]);
    redirect("/settings?billing=offer-failed#billing");
  }
  revalidatePath("/", "layout");
  redirect("/settings?billing=saved#billing");
}

/** Closes the post-checkout welcome screen for good (for this subscription). */
export async function finishWelcome(): Promise<void> {
  const access = await getAccess();
  const subId = access.row?.stripe_subscription_id;
  if (access.row && subId) {
    await query(`update billing_accounts set welcomed_subscription_id = $1, updated_at = now() where id = $2`, [
      subId,
      access.row.id,
    ]);
  }
  redirect("/");
}

/** For import screens opened from client components: are bulk imports and restores locked for this account? */
export async function importLockState(): Promise<{ locked: boolean; canManage: boolean }> {
  const a = await getAccess();
  return { locked: !importsUnlockedFor(a), canManage: a.canManage };
}

/** Closes the one-time "you can now import" welcome shown after the first verified payment. */
export async function closePaidWelcome(): Promise<void> {
  const a = await getAccess();
  if (a.row?.paid_at && !a.row.paid_welcomed_at) {
    await query(`update billing_accounts set paid_welcomed_at = now(), updated_at = now() where id = $1 and paid_welcomed_at is null`, [a.row.id]);
  }
  revalidatePath("/", "layout");
}

export type SeatPreview = {
  seats: number;
  /** "month" or "year": what the two prices below are per. */
  interval: BillingInterval;
  currentPeriodCents: number;
  newPeriodCents: number;
  /** Charged now for the rest of this period (more seats), or 0. */
  dueNowCents: number;
  /** Credit toward the next bill (fewer seats, monthly only), or 0. Yearly plans get no refund for removed seats. */
  creditCents: number;
  trialing: boolean;
};

/** The admin's organization subscription on the seat-based plan, or an error the page can show. */
async function orgSubscription() {
  await requireUserId();
  const s = stripe();
  const access = await getAccess();
  if (!s) throw new Error("Billing isn't switched on yet.");
  if (access.scope !== "org" || !access.canManage) throw new Error("Only an organization admin can change seats.");
  const row = access.row;
  if (!row?.stripe_subscription_id || row.plan !== "org" || row.status === "canceled") throw new Error("Choose a plan first.");
  const sub = await s.subscriptions.retrieve(row.stripe_subscription_id);
  const item = sub.items.data[0];
  if (!item) throw new Error("This subscription has no seats to change.");
  return { s, access, row, sub, item };
}

/** Billing → Change seats → Preview: exactly what Stripe will charge or credit, before anything changes. */
export async function previewSeatChange(seats: number): Promise<ActionResult<SeatPreview>> {
  return toActionResult(async () => {
    const { s, access, sub, item } = await orgSubscription();
    const u = await seatUsage(access.orgId!);
    const n = validSeats(String(seats), u.active + u.pending);
    if (n === null) throw new Error(seatRangeMessage(u.active + u.pending));
    const current = item.quantity ?? MIN_ORG_SEATS;
    const trialing = sub.status === "trialing";
    const interval = subscriptionInterval(sub);
    let dueNowCents = 0;
    let creditCents = 0;
    // Yearly: fewer seats means no refund and nothing to preview.
    if (!trialing && n !== current && !(interval === "year" && n < current)) {
      const preview = await s.invoices.createPreview({
        customer: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
        subscription: sub.id,
        subscription_details: {
          items: [{ id: item.id, quantity: n }],
          proration_behavior: "always_invoice",
          proration_date: Math.floor(Date.now() / 1000),
        },
      });
      const proration = preview.lines.data.filter((l) => l.proration).reduce((sum, l) => sum + l.amount, 0);
      if (proration > 0) dueNowCents = proration;
      else creditCents = -proration;
    }
    return {
      seats: n,
      interval,
      currentPeriodCents: priceCents("organization", Math.max(MIN_ORG_SEATS, current), interval),
      newPeriodCents: priceCents("organization", n, interval),
      dueNowCents,
      creditCents,
      trialing,
    };
  });
}

/**
 * Billing → Change seats → Confirm. More seats: the difference for the rest
 * of this period is charged now. Fewer seats: monthly plans get the difference
 * credited to the next bill; yearly plans get no refund (the next renewal is
 * billed for the new count). Never below the seats in use (members + pending invites).
 */
export async function changeSeats(seats: number): Promise<ActionResult<{ seats: number }>> {
  return toActionResult(async () => {
    const { s, access, sub, item } = await orgSubscription();
    const u = await seatUsage(access.orgId!);
    const n = validSeats(String(seats), u.active + u.pending);
    if (n === null) throw new Error(seatRangeMessage(u.active + u.pending));
    const current = item.quantity ?? MIN_ORG_SEATS;
    if (n === current) return { seats: n };
    const updated = await s.subscriptions.update(sub.id, {
      items: [{ id: item.id, quantity: n }],
      proration_behavior:
        sub.status === "trialing" ? "none" : n > current ? "always_invoice" : subscriptionInterval(sub) === "year" ? "none" : "create_prorations",
      payment_behavior: "pending_if_incomplete",
    });
    await saveSubscription(updated);
    await logEvent("billing.seats_changed", `Seats ${current} → ${n} (${access.orgName})`, { meta: { subscription: sub.id, from: current, to: n } });
    revalidatePath("/", "layout");
    return { seats: n };
  });
}

function seatRangeMessage(inUse: number): string {
  const min = Math.max(MIN_ORG_SEATS, inUse);
  return `Choose between ${min} and ${MAX_SELF_SERVE_SEATS} seats${inUse > MIN_ORG_SEATS ? ` (${inUse} are in use by members and pending invites)` : ""}. For more, contact us about Enterprise.`;
}

/**
 * Billing → "Switch to yearly": moves a monthly Individual or Business plan to the yearly price now.
 * Stripe credits the unused part of this month and charges the year today (during a trial, nothing
 * until it ends). Needs the yearly renewal box ticked, like checkout.
 */
export async function switchToYearly(formData: FormData): Promise<void> {
  const { s, access, subId } = await manageable();
  if (formData.get("renewal_consent") !== "on") redirect("/billing?error=consent");
  const plan = access.row?.plan;
  if (plan !== "individual" && plan !== "org") redirect("/billing");
  const sub = await s.subscriptions.retrieve(subId);
  const item = sub.items.data[0];
  if (!item || subscriptionInterval(sub) === "year" || sub.status === "canceled") redirect("/billing");
  const price = await priceId(plan as PaidPlan, "year");
  try {
    const updated = await s.subscriptions.update(sub.id, {
      items: [{ id: item.id, price, quantity: item.quantity ?? 1 }],
      proration_behavior: sub.status === "trialing" ? "none" : "always_invoice",
      payment_behavior: "pending_if_incomplete",
      cancel_at_period_end: false,
      metadata: { ...sub.metadata, interval: "year", renewal_consent_at: new Date().toISOString() },
    });
    await saveSubscription(updated);
  } catch (err) {
    console.error("[billing] switch to yearly failed", err);
    redirect("/billing?error=yearly");
  }
  await logEvent("billing.switched_yearly", `Switched to yearly (${access.orgName ?? "individual"})`, { meta: { subscription: sub.id } });
  revalidatePath("/", "layout");
  redirect("/billing?billing=yearly");
}
