-- Connected Google / Apple calendars (Dec 5, 2026). Same as lib/db/schema.ts; applied at start-up by ensureSchema.
create table if not exists calendar_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('google', 'apple')),
  account_email text,
  secret_enc text not null,
  access_token_enc text,
  access_expires_at timestamptz,
  calendars jsonb not null default '[]'::jsonb,
  push_on boolean not null default false,
  push_calendar_id text,
  pushed jsonb not null default '{}'::jsonb,
  push_synced_at timestamptz,
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider)
);
alter table calendar_connections enable row level security;
