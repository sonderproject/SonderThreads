import Link from "next/link";
import type { Access } from "@/lib/billing";
import { CONVERSION_OFFER_MESSAGE, conversionOfferRule } from "@/lib/billing-messages";
import { query } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";

function daysLeft(d: Date | null): number {
  return d ? Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86_400_000)) : 0;
}

/** Counts "offer.shown" once per account a day for the owner's Growth tab; never blocks the page. */
async function noteOfferShown(owner: string, offer: string): Promise<void> {
  await query(
    `insert into app_events (kind, message, meta)
     select 'offer.shown', 'Saw 30% off the first month (' || $2 || ')', jsonb_build_object('owner', $1::text, 'offer', $2::text)
      where not exists (select 1 from app_events where kind = 'offer.shown' and meta->>'owner' = $1 and created_at > now() - interval '1 day')`,
    [owner, offer],
  ).catch(() => {});
}

/** Top-of-page note for trials ending, failed payments and view-only accounts. */
export async function BillingBanner({ access: a }: { access: Access }) {
  // Last 48 hours of a trial, or a trial that ended without subscribing: 30% off the first month (Dec 7, 2026).
  const offer = conversionOfferRule(a, true);
  if (offer) await noteOfferShown(a.scope === "org" && a.orgId ? a.orgId : await requireUserId(), offer);
  let text: string | null = null;
  let tone = "border-border bg-bg-raised";
  const days = daysLeft(a.endsAt);
  if (offer === "ending") {
    text = `Free trial: ${days} ${days === 1 ? "day" : "days"} left. ${CONVERSION_OFFER_MESSAGE}`;
  } else if (offer === "expired") {
    text = `Your free trial has ended, so Surfdesk is view-only. ${CONVERSION_OFFER_MESSAGE}`;
    tone = "flag";
  } else if (a.state === "trial" && (a.scope === "individual" || (a.canManage && days <= 10))) {
    text = `Free trial: ${days} ${days === 1 ? "day" : "days"} left.`;
  } else if (a.state === "grace" && a.canManage) {
    text = `Your last payment didn't go through. Update your card within ${days} ${days === 1 ? "day" : "days"} to keep full access.`;
    tone = "flag";
  } else if (a.state === "readonly") {
    text =
      a.scope === "org" && !a.canManage
        ? !a.row?.stripe_subscription_id && a.endsAt === null
          ? `${a.orgName}'s free trial hasn't started yet. Ask your admin to start it in Billing.`
          : `${a.orgName}'s subscription has ended, so Surfdesk is view-only. Ask your admin to renew it.`
        : a.row?.paid_at
          ? "Your plan has ended, so Surfdesk is view-only. Everything is still here, and you can download it any time."
          : "Your free trial has ended, so Surfdesk is view-only. Everything is still here, and you can download it any time.";
    tone = "flag";
  }
  if (!text) return null;
  return (
    <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm ${tone}`}>
      <span>{text}</span>
      {a.canManage && (
        <Link href={offer ? `/billing?offer=${offer}` : "/billing"} className="font-semibold text-accent hover:underline">
          {offer ? "Get 30% off →" : a.state === "grace" ? "Update payment →" : a.state === "readonly" ? "Turn on your plan →" : a.state === "trial" && a.scope === "individual" && !a.row?.stripe_subscription_id ? "Add a card →" : "Subscribe →"}
        </Link>
      )}
    </div>
  );
}
