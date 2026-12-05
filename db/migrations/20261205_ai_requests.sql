-- AI cost visibility (Dec 5, 2026; lib/ai/usage-log.ts): one row per AI request, never its words. Server-only (RLS on, no policies).
create table if not exists ai_requests (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  org_id uuid references organizations(id) on delete set null,
  provider text not null,
  model text not null,
  kind text not null,
  input_tokens integer,
  output_tokens integer,
  audio_seconds numeric(10, 2),
  cost_usd numeric(12, 6) not null default 0,
  priced boolean not null default true,
  status text not null check (status in ('ok', 'error')),
  http_status integer,
  duration_ms integer,
  created_at timestamptz not null default now()
);
alter table ai_requests enable row level security;
create index if not exists ai_requests_created_idx on ai_requests (created_at desc);
create index if not exists ai_requests_user_idx on ai_requests (user_id, created_at desc);
