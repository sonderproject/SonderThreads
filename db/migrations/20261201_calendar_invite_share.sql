-- Calendar invitations: optional end time and a share link (Dec 1, 2026).
-- Also in lib/db/schema.ts, which applies it automatically on the next cold start.
-- Dec 1, 2026: events without an end time (stored as one hour, shown as start only) and a share link for texting.
alter table public.calendar_invites add column if not exists open_ended boolean not null default false;
alter table public.calendar_invites add column if not exists share_token text;
create unique index if not exists calendar_invites_share_token_idx on public.calendar_invites (share_token) where share_token is not null;
