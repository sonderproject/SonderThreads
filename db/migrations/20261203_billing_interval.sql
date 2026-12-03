-- Yearly billing (Dec 3, 2026): which interval a subscription bills on. Null = monthly (older rows).
alter table billing_accounts add column if not exists billing_interval text check (billing_interval in ('month', 'year'));
