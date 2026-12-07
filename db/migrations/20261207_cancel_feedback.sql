-- Cancel flow (Phase 5, Dec 7, 2026): why people leave. Optional reason + note, whether the $5 offer was shown
-- and taken. Server-only; the owner's Growth tab shows counts and the latest notes.
create table if not exists cancel_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  org_id uuid,
  reason text check (reason in ('too_expensive', 'not_using', 'missing_feature', 'technical', 'switching', 'no_longer_needed', 'other')),
  note text check (char_length(note) <= 500),
  offer_shown boolean not null default false,
  offer_accepted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists cancel_feedback_created_idx on cancel_feedback (created_at desc);
alter table cancel_feedback enable row level security;
