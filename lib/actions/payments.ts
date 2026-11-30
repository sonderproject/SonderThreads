"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { query, queryOne } from "@/lib/db/client";
import { actorQuery } from "@/lib/db/scope";
import { assertCanWrite, stripe } from "@/lib/billing";
import { appUrl } from "@/lib/email";
import { logEvent } from "@/lib/events";
import { takeQuota } from "@/lib/usage";
import { connectionScope, getConnection, paymentsEnabled } from "@/lib/payments";
import { toActionResult, type ActionResult } from "@/lib/validation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SETTINGS = "/settings/payments";

/**
 * Settings → Payments: connect (or finish connecting) a Stripe account. Creates the connected account
 * the first time (Accounts v1 with controller properties: full Stripe dashboard, the account pays
 * Stripe's fees, Stripe covers losses and collects the requirements), then sends the person to
 * Stripe's own onboarding. Organizations: Admins only.
 */
export async function connectStripe(): Promise<void> {
  const s = stripe();
  if (!s || !paymentsEnabled()) redirect(`${SETTINGS}?error=off`);
  const scope = await connectionScope();
  if (!scope.canManage) redirect(`${SETTINGS}?error=admin`);
  await assertCanWrite();
  let conn = await getConnection(scope);
  if (!conn) {
    const account = await s!.accounts.create({
      controller: {
        stripe_dashboard: { type: "full" },
        fees: { payer: "account" },
        losses: { payments: "stripe" },
        requirement_collection: "stripe",
      },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      metadata: { surfdesk_scope: scope.orgId ? `org:${scope.orgId}` : `user:${scope.userId}` },
    });
    await query(
      `insert into stripe_connections (org_id, user_id, stripe_account_id, created_by) values ($1, $2, $3, $4)`,
      [scope.orgId, scope.orgId ? null : scope.userId, account.id, scope.userId],
    );
    await logEvent("payments.connect_started", "Started connecting a Stripe account for payment links", { meta: { account: account.id } });
    conn = { stripeAccountId: account.id, chargesEnabled: false, detailsSubmitted: false };
  }
  const link = await s!.accountLinks.create({
    account: conn.stripeAccountId,
    type: "account_onboarding",
    refresh_url: `${appUrl()}${SETTINGS}?refresh=1`,
    return_url: `${appUrl()}${SETTINGS}?returned=1`,
  });
  redirect(link.url);
}

/** After Stripe's onboarding (or "Check again"): read the account's status from Stripe. */
export async function refreshStripeStatus(): Promise<void> {
  const s = stripe();
  if (!s || !paymentsEnabled()) return;
  const scope = await connectionScope();
  const conn = await getConnection(scope);
  if (!conn) return;
  const a = await s.accounts.retrieve(conn.stripeAccountId);
  await query(`update stripe_connections set charges_enabled = $2, details_submitted = $3, updated_at = now() where stripe_account_id = $1`, [
    a.id,
    Boolean(a.charges_enabled),
    Boolean(a.details_submitted),
  ]);
}

/** Stops using the connected Stripe account here. The Stripe account itself stays theirs. */
export async function disconnectStripe(): Promise<void> {
  const scope = await connectionScope();
  if (!scope.canManage) redirect(`${SETTINGS}?error=admin`);
  await query(scope.orgId ? `delete from stripe_connections where org_id = $1` : `delete from stripe_connections where user_id = $1`, [
    scope.orgId ?? scope.userId,
  ]);
  await logEvent("payments.disconnected", "Disconnected a Stripe account from payment links");
  revalidatePath("/", "layout");
  redirect(`${SETTINGS}?saved=disconnected`);
}

/**
 * One tap on a visit with a price: a Stripe Payment Link on the connected account for that amount,
 * usable once. Only the service's name goes to Stripe (never the client's name or notes). The link
 * is kept on the visit, so asking again returns the same one.
 */
export async function createVisitPaymentLink(checkInId: string): Promise<ActionResult<{ url: string }>> {
  return toActionResult(async () => {
    const s = stripe();
    if (!s || !paymentsEnabled()) throw new Error("Payment links aren't switched on yet.");
    if (!UUID.test(checkInId)) throw new Error("That visit isn't here anymore.");
    const scope = await connectionScope();
    await assertCanWrite();
    const visit = await queryOne<{
      id: string;
      user_id: string;
      org_id: string | null;
      amount_cents: number | null;
      payment_status: string | null;
      payment_link_url: string | null;
      service: string | null;
    }>(
      `select c.id, c.user_id, c.org_id, c.amount_cents, c.payment_status, c.payment_link_url, s.name as service
         from check_ins c left join services s on s.id = c.service_id
        where c.id = $1 and c.deleted_at is null`,
      [checkInId],
    );
    // Your own visits, or (Admins and Managers) any of your organization's.
    const mine = visit && visit.user_id === scope.userId && (visit.org_id ?? null) === (scope.orgId ?? null);
    const managerOfOrg = visit && scope.orgId && visit.org_id === scope.orgId && (await queryOne(
      `select 1 from memberships where org_id = $1 and user_id = $2 and active and role in ('admin', 'supervisor')`,
      [scope.orgId, scope.userId],
    ));
    if (!visit || !(mine || managerOfOrg)) throw new Error("That visit isn't here anymore.");
    if (!visit.amount_cents || visit.amount_cents < 50) throw new Error("Add an amount of at least $0.50 to this visit first.");
    if (visit.payment_status === "paid") throw new Error("This visit is already paid.");
    if (visit.payment_link_url) return { url: visit.payment_link_url };

    const conn = await getConnection(scope);
    if (!conn?.chargesEnabled) throw new Error("Connect your Stripe account in Settings → Payments first.");
    if (!(await takeQuota(scope.userId, "payment_link"))) throw new Error("Too many payment links in a short time. Try again in a little while.");

    const opts = { stripeAccount: conn.stripeAccountId };
    const price = await s.prices.create(
      { currency: "usd", unit_amount: visit.amount_cents, product_data: { name: (visit.service ?? "Services").slice(0, 120) } },
      opts,
    );
    const link = await s.paymentLinks.create(
      {
        line_items: [{ price: price.id, quantity: 1 }],
        restrictions: { completed_sessions: { limit: 1 } },
        metadata: { surfdesk_visit: visit.id },
      },
      { ...opts, idempotencyKey: `visit-link-${visit.id}` },
    );
    await actorQuery(
      scope.userId,
      `update check_ins set payment_status = 'link_sent', payment_link_id = $2, payment_link_url = $3 where id = $1 and payment_link_id is null`,
      [visit.id, link.id, link.url],
    );
    await logEvent("payments.link_created", "Made a payment link for a visit", { meta: { account: conn.stripeAccountId, amount: visit.amount_cents } });
    revalidatePath("/check-ins");
    revalidatePath("/people", "layout");
    return { url: link.url };
  });
}

/** Marks a visit paid by hand (cash, card in person) or back to unpaid. */
export async function setVisitPaid(checkInId: string, paid: boolean): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    if (!UUID.test(checkInId)) throw new Error("That visit isn't here anymore.");
    const scope = await connectionScope();
    await assertCanWrite();
    const rows = await actorQuery(
      scope.userId,
      `update check_ins c set payment_status = $3, paid_at = case when $3 = 'paid' then coalesce(c.paid_at, now()) end,
              paid_cents = case when $3 = 'paid' then coalesce(c.paid_cents, c.amount_cents) end
        where c.id = $1 and c.deleted_at is null and coalesce(c.amount_cents, 0) > 0
          and (c.user_id = $2 or exists (select 1 from memberships m where m.org_id = c.org_id and m.user_id = $2 and m.active and m.role in ('admin', 'supervisor')))
        returning c.id`,
      [checkInId, scope.userId, paid ? "paid" : "unpaid"],
    );
    if (!rows.length) throw new Error("That visit isn't here anymore.");
    revalidatePath("/check-ins");
    revalidatePath("/people", "layout");
    return null;
  });
}
