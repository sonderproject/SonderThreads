import { query } from "@/lib/db/client";

/* Plain database helpers for the Stripe Connect webhook (lib/payments.ts explains the feature). No request or React imports, so tests can use them. */

/**
 * From the Connect webhook: a payment link on `accountId` was paid. Only a visit whose link was
 * made on that same connected account (its organization's or owner's connection) is updated, so a
 * forged or stray event can't mark someone else's visit. Returns true when a visit changed.
 */
export async function markPaidFromStripe(accountId: string, paymentLinkId: string, amountCents: number | null): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `update check_ins c set payment_status = 'paid', paid_at = coalesce(c.paid_at, now()), paid_cents = coalesce($3, c.amount_cents)
       from stripe_connections s
      where c.payment_link_id = $2 and s.stripe_account_id = $1
        and ((c.org_id is not null and s.org_id = c.org_id) or (c.org_id is null and s.user_id = c.user_id))
      returning c.id`,
    [accountId, paymentLinkId, amountCents],
  );
  return rows.length > 0;
}

/** From the Connect webhook: the account's status changed (finished onboarding, or charges turned off). */
export async function saveAccountStatus(accountId: string, chargesEnabled: boolean, detailsSubmitted: boolean): Promise<void> {
  await query(`update stripe_connections set charges_enabled = $2, details_submitted = $3, updated_at = now() where stripe_account_id = $1`, [
    accountId,
    chargesEnabled,
    detailsSubmitted,
  ]);
}
