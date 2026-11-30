import { queryOne } from "@/lib/db/client";
import { GRACE_DAYS, LEGACY_ORG_TRIAL_DAYS, ORG_CARD_TRIALS_FROM, ORG_NO_CARD_FROM, ORG_TRIAL_DAYS } from "@/lib/trial-limits";

/**
 * Does an organization have Business features right now? Plain server module (no request or React
 * imports) so public pages, the webhook job and tests can ask about any organization. Same rules
 * as lib/billing.ts computeAccess: free for life, a paid or trialing subscription, the payment grace
 * period, or the free trial (no card). Otherwise the organization is on the free tier: view-only,
 * except Surfdesk Referrals' free starter (lib/referrals-program.ts).
 */
export type OrgPlan = "business" | "free";

const DAY = 86_400_000;

export async function orgPlan(orgId: string, now = Date.now()): Promise<OrgPlan> {
  const r = await queryOne<{
    created_at: Date | string;
    extra_days: number;
    plan: string | null;
    status: string | null;
    sub: string | null;
    past_due_since: Date | string | null;
  }>(
    `select o.created_at, o.trial_extra_days as extra_days, b.plan, b.status, b.stripe_subscription_id as sub, b.past_due_since
       from organizations o left join billing_accounts b on b.org_id = o.id
      where o.id = $1`,
    [orgId],
  );
  if (!r) return "free";
  if (r.plan === "comp" || r.status === "comp") return "business";
  if (r.status === "active") return "business";
  if (r.status === "trialing" && r.sub) return "business";
  if ((r.status === "past_due" || r.status === "unpaid") && r.past_due_since) {
    return new Date(r.past_due_since).getTime() + GRACE_DAYS * DAY > now ? "business" : "free";
  }
  // Had a card once (a subscription, even a canceled one): Stripe decides, and it says no.
  if (r.sub) return "free";
  const created = new Date(r.created_at).getTime();
  const extra = (r.extra_days ?? 0) * DAY;
  const trialEnd =
    created >= ORG_CARD_TRIALS_FROM.getTime()
      ? Math.max(created, ORG_NO_CARD_FROM.getTime()) + ORG_TRIAL_DAYS * DAY + extra
      : created + LEGACY_ORG_TRIAL_DAYS * DAY + extra;
  return trialEnd > now ? "business" : "free";
}
