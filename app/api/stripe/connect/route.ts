import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/billing";
import { heartbeat } from "@/lib/heartbeat";
import { logEvent } from "@/lib/events";
import { markPaidFromStripe, saveAccountStatus } from "@/lib/payments-core";

export const runtime = "nodejs";

/**
 * Stripe Connect events (payment links on visits, lib/payments.ts). A separate endpoint with its own
 * signing secret (STRIPE_CONNECT_WEBHOOK_SECRET): Stripe sends events from connected accounts here,
 * never mixed with Surfdesk's own billing webhook. Unsigned or wrongly signed requests are refused
 * and logged; every event is counted on the owner Health page.
 */
export async function POST(request: Request) {
  const s = stripe();
  const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!s || !secret) return NextResponse.json({ error: "Payments not configured" }, { status: 503 });

  const body = await request.text();
  if (body.length > 512_000) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    await logEvent("stripe.connect_bad_signature", "Stripe Connect webhook signature check failed", { level: "error", path: "/api/stripe/connect" });
    return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  }
  // Every event here comes from a connected account; anything else is ignored.
  const account = event.account;
  if (!account) return NextResponse.json({ received: true });

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        const link = typeof session.payment_link === "string" ? session.payment_link : session.payment_link?.id;
        if (link && session.payment_status === "paid") {
          const changed = await markPaidFromStripe(account, link, session.amount_total ?? null);
          await logEvent("payments.paid", changed ? "A visit was paid through its payment link" : "A payment link was paid (no matching visit)", {
            meta: { account, link },
          });
        }
        break;
      }
      case "account.updated": {
        const a = event.data.object as Stripe.Account;
        await saveAccountStatus(a.id, Boolean(a.charges_enabled), Boolean(a.details_submitted));
        break;
      }
    }
    await heartbeat("stripe_connect_webhook_at");
  } catch (err) {
    console.error("[stripe connect webhook]", event.type, err);
    await logEvent("stripe.connect_webhook_failed", `${event.type}: ${err instanceof Error ? err.message : String(err)}`, {
      level: "error",
      path: "/api/stripe/connect",
      meta: { event: event.id },
    });
    return NextResponse.json({ error: "Failed" }, { status: 500 }); // Stripe retries
  }
  return NextResponse.json({ received: true });
}
