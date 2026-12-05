-- Imports and backup restores need a paid subscription (owner's decision, Dec 5, 2026).
-- paid_at: first time Stripe reported the subscription active. paid_welcomed_at: the one-time welcome was closed.
alter table billing_accounts add column if not exists paid_at timestamptz;
alter table billing_accounts add column if not exists paid_welcomed_at timestamptz;
-- Accounts already paying count as paid and don't see the welcome.
update billing_accounts set paid_at = now(), paid_welcomed_at = now()
 where paid_at is null and status = 'active' and stripe_subscription_id is not null;
