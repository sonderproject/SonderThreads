import { query, queryOne } from "@/lib/db/client";
import { ownerUserIds } from "@/lib/owner-ids";

/**
 * The owner's AI cost panel (Health tab; caller must have passed requireOwner()). Counts and estimated dollars
 * from ai_requests only, never anything anyone wrote. Days and months are Pacific time.
 * Groups: "paid" = the account (its organization's, for members) has had a Stripe-confirmed payment
 * (billing_accounts.paid_at); "free" = free for life or the owner; "trial" = everyone else (trials, card or not,
 * and accounts that never paid).
 */
export type CostGroup = "paid" | "trial" | "free";
export type AiCostStats = {
  today: { requests: number; cost: number; errors: number };
  month: { requests: number; cost: number; errors: number; unpriced: number };
  groups: { grp: CostGroup; users: number; requests: number; cost: number }[];
  kinds: { kind: string; requests: number; cost: number }[];
  heaviest: { email: string | null; org: string | null; grp: CostGroup; requests: number; cost: number }[];
};

const TZ = "America/Los_Angeles";
const DAY_START = `(date_trunc('day', now() at time zone '${TZ}') at time zone '${TZ}')`;
const MONTH_START = `(date_trunc('month', now() at time zone '${TZ}') at time zone '${TZ}')`;

/** This month's requests with each one's account group. First parameter: the owner's ids. */
const MONTH_ROWS = `
  with r as (
    select a.*, case when a.user_id = any($1::uuid[]) or b.plan = 'comp' or b.status = 'comp' then 'free'
                     when b.paid_at is not null then 'paid' else 'trial' end as grp
      from ai_requests a
      left join billing_accounts b on (a.org_id is not null and b.org_id = a.org_id) or (a.org_id is null and b.user_id = a.user_id)
     where a.created_at >= ${MONTH_START})`;

export async function aiCostStats(): Promise<AiCostStats> {
  const owners = ownerUserIds().filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const num = (v: unknown) => Number(v ?? 0);
  const [today, month, groups, kinds, heaviest] = await Promise.all([
    queryOne<{ requests: number; cost: string; errors: number }>(
      `select count(*)::int as requests, coalesce(sum(cost_usd), 0) as cost, count(*) filter (where status = 'error')::int as errors
         from ai_requests where created_at >= ${DAY_START}`,
    ),
    queryOne<{ requests: number; cost: string; errors: number; unpriced: number }>(
      `select count(*)::int as requests, coalesce(sum(cost_usd), 0) as cost, count(*) filter (where status = 'error')::int as errors,
              count(*) filter (where status = 'ok' and not priced)::int as unpriced
         from ai_requests where created_at >= ${MONTH_START}`,
    ),
    query<{ grp: CostGroup; users: number; requests: number; cost: string }>(
      `${MONTH_ROWS} select grp, count(distinct user_id)::int as users, count(*)::int as requests, coalesce(sum(cost_usd), 0) as cost
                       from r group by grp`,
      [owners],
    ),
    query<{ kind: string; requests: number; cost: string }>(
      `select kind, count(*)::int as requests, coalesce(sum(cost_usd), 0) as cost
         from ai_requests where created_at >= ${MONTH_START} group by kind order by sum(cost_usd) desc`,
    ),
    query<{ email: string | null; org: string | null; grp: CostGroup; requests: number; cost: string }>(
      `${MONTH_ROWS} select u.email, o.name as org, r.grp, count(*)::int as requests, coalesce(sum(r.cost_usd), 0) as cost
                       from r left join users u on u.id = r.user_id left join organizations o on o.id = r.org_id
                      group by r.user_id, u.email, o.name, r.grp order by sum(r.cost_usd) desc, count(*) desc limit 10`,
      [owners],
    ),
  ]);
  return {
    today: { requests: today?.requests ?? 0, cost: num(today?.cost), errors: today?.errors ?? 0 },
    month: { requests: month?.requests ?? 0, cost: num(month?.cost), errors: month?.errors ?? 0, unpriced: month?.unpriced ?? 0 },
    groups: groups.map((g) => ({ ...g, cost: num(g.cost) })),
    kinds: kinds.map((k) => ({ ...k, cost: num(k.cost) })),
    heaviest: heaviest.map((h) => ({ ...h, cost: num(h.cost) })),
  };
}
