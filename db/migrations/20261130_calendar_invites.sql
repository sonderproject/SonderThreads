-- Calendar invitations use a least-privilege PostgreSQL role and transaction-local claims.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'surfdesk_calendar') then
    begin
      create role surfdesk_calendar nologin;
    exception when duplicate_object then null;
    end;
  end if;
  if current_setting('server_version_num')::int >= 160000 then
    if not pg_has_role(current_user, 'surfdesk_calendar', 'SET') then
      execute format('grant surfdesk_calendar to %I with set true', current_user);
    end if;
  elsif not pg_has_role(current_user, 'surfdesk_calendar', 'MEMBER') then
    execute format('grant surfdesk_calendar to %I', current_user);
  end if;
end $$;

create schema if not exists app_private;
create table if not exists public.calendar_invites (
  id uuid primary key default gen_random_uuid(),
  organizer_user_id uuid not null references public.users(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete set null,
  title text not null,
  description text,
  location text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null,
  sequence int not null default 0 check (sequence >= 0),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  saved_from_attendee_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (organizer_user_id, saved_from_attendee_id)
);
create index if not exists calendar_invites_organizer_idx on public.calendar_invites (organizer_user_id);
create index if not exists calendar_invites_org_idx on public.calendar_invites (org_id);
create index if not exists calendar_invites_starts_idx on public.calendar_invites (starts_at);

create table if not exists public.calendar_invite_attendees (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.calendar_invites(id) on delete cascade,
  attendee_type text not null check (attendee_type in ('internal_user', 'external_person')),
  user_id uuid references public.users(id) on delete cascade,
  person_id uuid references public.people(id) on delete set null,
  guest_name text,
  guest_email text,
  rsvp_token text,
  rsvp_status text not null default 'pending' check (rsvp_status in ('pending', 'accepted', 'tentative', 'declined')),
  responded_at timestamptz,
  removed_at timestamptz,
  check (
    (attendee_type = 'internal_user' and user_id is not null and person_id is null
      and guest_name is null and guest_email is null and rsvp_token is null)
    or (attendee_type = 'external_person' and user_id is null and guest_email is not null and rsvp_token is not null)
  ),
  unique (invite_id, user_id)
);
create index if not exists calendar_invite_attendees_invite_idx on public.calendar_invite_attendees (invite_id);
create index if not exists calendar_invite_attendees_user_idx on public.calendar_invite_attendees (user_id);
create unique index if not exists calendar_invite_attendees_token_idx on public.calendar_invite_attendees (rsvp_token);
create unique index if not exists calendar_invite_attendees_email_idx on public.calendar_invite_attendees (invite_id, lower(guest_email));

alter table public.calendar_invites enable row level security;
alter table public.calendar_invite_attendees enable row level security;
revoke all on public.calendar_invites, public.calendar_invite_attendees from public;
grant usage on schema public, app_private to surfdesk_calendar;
grant select on public.calendar_invites to surfdesk_calendar;
grant select (id, invite_id, attendee_type, user_id, person_id, guest_name, guest_email, rsvp_status, responded_at, removed_at)
  on public.calendar_invite_attendees to surfdesk_calendar;

create or replace function app_private.calendar_actor() returns uuid
language sql stable set search_path = '' as $actor$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$actor$;

-- These helpers bypass the opposite table's RLS to avoid recursive policies.
create or replace function app_private.calendar_is_organizer(event_id uuid) returns boolean
language sql stable security definer set search_path = '' as $organizer$
  select exists (
    select 1 from public.calendar_invites
     where id = event_id and organizer_user_id = app_private.calendar_actor()
  )
$organizer$;

create or replace function app_private.calendar_is_attendee(event_id uuid) returns boolean
language sql stable security definer set search_path = '' as $attendee$
  select exists (
    select 1 from public.calendar_invite_attendees
     where invite_id = event_id and user_id = app_private.calendar_actor()
       and attendee_type = 'internal_user' and removed_at is null
  )
$attendee$;

revoke all on function app_private.calendar_actor(), app_private.calendar_is_organizer(uuid),
  app_private.calendar_is_attendee(uuid) from public;
grant execute on function app_private.calendar_actor(), app_private.calendar_is_organizer(uuid),
  app_private.calendar_is_attendee(uuid) to surfdesk_calendar;

drop policy if exists calendar_participants on public.calendar_invites;
create policy calendar_participants on public.calendar_invites for select to surfdesk_calendar using (
  organizer_user_id = (select app_private.calendar_actor()) or app_private.calendar_is_attendee(id)
);
drop policy if exists calendar_attendee_privacy on public.calendar_invite_attendees;
create policy calendar_attendee_privacy on public.calendar_invite_attendees for select to surfdesk_calendar using (
  (user_id = (select app_private.calendar_actor()) and removed_at is null)
  or app_private.calendar_is_organizer(invite_id)
);

create table if not exists public.calendar_rsvp_limits (
  network_hash text not null,
  hour timestamptz not null,
  count int not null,
  primary key (network_hash, hour)
);
alter table public.calendar_rsvp_limits enable row level security;
revoke all on public.calendar_rsvp_limits from public;
create index if not exists calendar_rsvp_limits_hour_idx on public.calendar_rsvp_limits (hour);
