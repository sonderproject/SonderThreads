import { queryOne } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { getMembership } from "@/lib/org";
import { stripe } from "@/lib/billing";

/**
 * Payment links on visits (Nov 30, 2026). A business or individual connects their own Stripe
 * account through Stripe Connect (Accounts v1 with controller properties: their full Stripe
 * dashboard, they pay Stripe's fees, Stripe covers losses, Stripe collects the requirements).
 * From a logged visit with a price, one tap makes a Stripe Payment Link on THEIR account (a
 * direct charge: the money goes straight to them; Surfdesk takes no fee). Their customer pays;
 * the Connect webhook (app/api/stripe/connect/route.ts) marks the visit paid.
 *
 * Off until the owner turns on Connect in Stripe, STRIPE_CONNECT_WEBHOOK_SECRET is set (done Nov 30, 2026)
 * and PAYMENT_LINKS=on is set in Vercel.
 * Nothing about the client goes to Stripe: the link only names the service.
 */
export type PaymentStatus = "unpaid" | "link_sent" | "paid";
export type ConnectionScope = { userId: string; orgId: string | null; canManage: boolean; ownerName: string };
export type Connection = { stripeAccountId: string; chargesEnabled: boolean; detailsSubmitted: boolean };

export function paymentsEnabled(): boolean {
  // Two keys: the Connect webhook's secret, and the owner's switch (set PAYMENT_LINKS=on once Terms/Privacy cover payments).
  return Boolean(stripe() && process.env.STRIPE_CONNECT_WEBHOOK_SECRET && process.env.PAYMENT_LINKS === "on");
}

/** Whose Stripe account visits are paid into: the organization's (its Admins manage it), or the individual's. */
export async function connectionScope(): Promise<ConnectionScope> {
  const userId = await requireUserId();
  const m = await getMembership();
  if (m?.active) return { userId, orgId: m.orgId, canManage: m.role === "admin", ownerName: m.orgName };
  return { userId, orgId: null, canManage: true, ownerName: "" };
}

export async function getConnection(scope: Pick<ConnectionScope, "orgId" | "userId">): Promise<Connection | null> {
  const r = await queryOne<{ stripe_account_id: string; charges_enabled: boolean; details_submitted: boolean }>(
    scope.orgId
      ? `select stripe_account_id, charges_enabled, details_submitted from stripe_connections where org_id = $1`
      : `select stripe_account_id, charges_enabled, details_submitted from stripe_connections where user_id = $1`,
    [scope.orgId ?? scope.userId],
  );
  return r ? { stripeAccountId: r.stripe_account_id, chargesEnabled: r.charges_enabled, detailsSubmitted: r.details_submitted } : null;
}

/** Can the signed-in person send payment links right now? */
export async function canSendPaymentLinks(): Promise<boolean> {
  if (!paymentsEnabled()) return false;
  const c = await getConnection(await connectionScope());
  return Boolean(c?.chargesEnabled);
}

export { markPaidFromStripe, saveAccountStatus } from "@/lib/payments-core";
