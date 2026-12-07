-- Conversion offer (Dec 7, 2026): which card paid each 30%-off first month. Server-only (RLS on, no policies).
create table if not exists offer_cards (
  subscription_id text primary key,
  fingerprint text,
  owner_id uuid not null,
  offer text not null,
  created_at timestamptz not null default now()
);
create index if not exists offer_cards_fingerprint_idx on offer_cards (fingerprint);
alter table offer_cards enable row level security;
