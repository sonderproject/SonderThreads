/**
 * Same DDL as db/schema.sql (kept there too as the human-readable reference
 * and for manual use), duplicated here as a string so the app can apply it
 * itself at runtime — see ensureSchema() in person.ts. A .sql file isn't
 * guaranteed to be included in Vercel's serverless function bundle, so the
 * source of truth the app actually runs lives in code.
 *
 * Every statement is additive (`if not exists` / `add column if not exists`)
 * so this can run against a database that already has the tables from an
 * earlier version of this file — it's a self-migrating schema, not just an
 * initial-setup script.
 */
export const SCHEMA_SQL = `
create extension if not exists "pgcrypto";

-- One-time rename from the old "clients"/"cohort" model to "people"/"group".
-- Everything is renamed in place (ALTER ... RENAME), never dropped and
-- recreated, so existing rows, ids and foreign keys all carry over. Each step
-- is guarded, so on a fresh database or one already migrated this is a no-op.
do $$
declare
  col record;
begin
  if to_regclass('clients') is not null and to_regclass('people') is null then
    alter table clients rename to people;
  end if;

  if to_regclass('client_summaries') is not null and to_regclass('person_summaries') is null then
    alter table client_summaries rename to person_summaries;
  end if;

  for col in
    select table_name from information_schema.columns
    where table_schema = current_schema()
      and column_name = 'client_id'
      and table_name in ('notes', 'lists', 'list_items', 'tasks', 'person_summaries', 'activity')
  loop
    execute format('alter table %I rename column client_id to person_id', col.table_name);
  end loop;

  if exists (
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'lists' and column_name = 'is_cohort'
  ) then
    alter table lists rename column is_cohort to is_group;
  end if;

  alter index if exists clients_pkey rename to people_pkey;
  alter index if exists client_summaries_pkey rename to person_summaries_pkey;
  alter index if exists clients_user_id_idx rename to people_user_id_idx;
  alter index if exists clients_last_activity_idx rename to people_last_activity_idx;
  alter index if exists clients_display_name_idx rename to people_display_name_idx;
  alter index if exists clients_search_vector_idx rename to people_search_vector_idx;
  alter index if exists notes_client_id_idx rename to notes_person_id_idx;
  alter index if exists list_items_client_id_idx rename to list_items_person_id_idx;
  alter index if exists tasks_client_id_idx rename to tasks_person_id_idx;
  alter index if exists client_summaries_client_id_idx rename to person_summaries_person_id_idx;
  alter index if exists activity_client_id_idx rename to activity_person_id_idx;

  if to_regclass('activity') is not null then
    update activity set type = 'person_created' where type = 'client_created';
  end if;
end $$;


create table if not exists people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  first_name text not null,
  last_name text,
  display_name text not null,
  phone text,
  email text,
  birthday date,
  status text default 'active',
  current_status text,
  next_action text,
  summary text,
  needs_followup boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);

alter table people add column if not exists deleted_at timestamptz;

create index if not exists people_user_id_idx on people(user_id);
create index if not exists people_last_activity_idx on people(user_id, last_activity_at desc);
create index if not exists people_display_name_idx on people(user_id, display_name);

alter table people add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(display_name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(current_status, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(next_action, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(summary, '')), 'C')
  ) stored;

create index if not exists people_search_vector_idx on people using gin(search_vector);

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  person_id uuid references people(id) on delete set null,
  content text not null,
  category text,
  ai_metadata jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table notes add column if not exists deleted_at timestamptz;
-- Pinned notes stay at the top of the Notes page and a person's notes.
alter table notes add column if not exists pinned_at timestamptz;

create index if not exists notes_user_id_idx on notes(user_id);
create index if not exists notes_person_id_idx on notes(person_id);
create index if not exists notes_created_at_idx on notes(user_id, created_at desc);

alter table notes add column if not exists search_vector tsvector
  generated always as (to_tsvector('english', coalesce(content, ''))) stored;

create index if not exists notes_search_vector_idx on notes using gin(search_vector);

create table if not exists lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  name text not null,
  description text,
  is_group boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table lists add column if not exists deleted_at timestamptz;

create index if not exists lists_user_id_idx on lists(user_id);

-- Partial (excludes soft-deleted rows) so a name can be reused after its
-- list is deleted. Dropped and recreated every run rather than
-- "if not exists" since an older, non-partial version of this index may
-- already exist from before soft deletes were added — cheap at this scale.
drop index if exists lists_user_name_idx;
create unique index lists_user_name_idx on lists(user_id, lower(name)) where deleted_at is null;

alter table lists add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) stored;

create index if not exists lists_search_vector_idx on lists using gin(search_vector);

create table if not exists list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  list_id uuid not null references lists(id) on delete cascade,
  person_id uuid references people(id) on delete set null,
  label text not null,
  checked boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists list_items_list_id_idx on list_items(list_id, position);
create index if not exists list_items_person_id_idx on list_items(person_id);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  title text not null,
  notes text,
  person_id uuid references people(id) on delete set null,
  list_id uuid references lists(id) on delete set null,
  due_at timestamptz,
  completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table tasks add column if not exists deleted_at timestamptz;
alter table tasks add column if not exists recurrence text check (recurrence in ('daily', 'weekly', 'monthly'));
alter table tasks add column if not exists recurs_from uuid references tasks(id) on delete set null;

create index if not exists tasks_user_id_idx on tasks(user_id);
create index if not exists tasks_due_at_idx on tasks(user_id, due_at);
create index if not exists tasks_person_id_idx on tasks(person_id);
create index if not exists tasks_completed_idx on tasks(user_id, completed);

alter table tasks add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(notes, '')), 'B')
  ) stored;

create index if not exists tasks_search_vector_idx on tasks using gin(search_vector);

create table if not exists person_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  person_id uuid not null references people(id) on delete cascade,
  summary text not null,
  generated_by text not null default 'fallback',
  created_at timestamptz not null default now()
);

create index if not exists person_summaries_person_id_idx on person_summaries(person_id, created_at desc);

create table if not exists activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  person_id uuid references people(id) on delete set null,
  list_id uuid references lists(id) on delete set null,
  task_id uuid references tasks(id) on delete set null,
  note_id uuid references notes(id) on delete set null,
  type text not null,
  description text not null,
  created_at timestamptz not null default now()
);

create index if not exists activity_user_id_idx on activity(user_id, created_at desc);
create index if not exists activity_person_id_idx on activity(person_id, created_at desc);

-- Accounts. Before accounts existed every row belonged to one fixed owner id
-- (LEGACY_OWNER_ID in lib/db/constants.ts); the first person to sign up with
-- the old shared APP_PASSWORD is created with that id, so they keep all of
-- that data without any rows being moved.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text,
  password_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists users_email_idx on users(lower(email));

-- id is a SHA-256 of the session token, so a leaked copy of this table
-- can't be used to sign in. The same token works as a cookie (web) or an
-- "Authorization: Bearer" header (future native apps).
create table if not exists sessions (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_id_idx on sessions(user_id);

-- Forgot-password links. Like sessions, id is a SHA-256 of the emailed
-- token; a row is deleted as soon as it's used.
create table if not exists password_resets (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists password_resets_user_id_idx on password_resets(user_id);

-- Contact details for notifications. sms_opt_in is the user's explicit
-- consent to texts (carriers require it); a phone number alone isn't consent.
alter table users add column if not exists phone text;
alter table users add column if not exists sms_opt_in boolean not null default false;
-- IANA zone ("America/Chicago") from the browser, so all-day task reminders
-- go out in the morning instead of at midnight.
alter table users add column if not exists timezone text;

-- A task pulled out of a note links back to it. reminded_at marks a due
-- task whose push/text reminder has gone out, so it's sent once.
alter table tasks add column if not exists source_note_id uuid references notes(id) on delete set null;
alter table tasks add column if not exists reminded_at timestamptz;

-- Things that happened in the background and want the user's attention
-- ("Task created from your note"). Due/overdue tasks, birthdays and people
-- needing attention are computed live on the Notifications page instead.
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  type text not null,
  title text not null,
  body text,
  href text,
  task_id uuid references tasks(id) on delete cascade,
  note_id uuid references notes(id) on delete set null,
  person_id uuid references people(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_id_idx on notifications(user_id, created_at desc);
-- A suggested task's details (title, due_at, person_id, notes), turned into
-- a real task only if the user taps Add.
alter table notifications add column if not exists payload jsonb;

-- Web Push subscriptions, one per browser/device the user turned push on in.
create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx on push_subscriptions(user_id);

-- Check-ins: a person showing up (or being seen) at a date/time, with a reason.
create table if not exists check_ins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  person_id uuid not null references people(id) on delete cascade,
  checked_in_at timestamptz not null default now(),
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists check_ins_user_id_idx on check_ins(user_id, checked_in_at desc);
create index if not exists check_ins_person_id_idx on check_ins(person_id, checked_in_at desc);

-- Demographics for funder reporting (labels from lib/demographics.ts; null = not recorded).
alter table people add column if not exists ethnicity text;
alter table people add column if not exists income_level text;
alter table people add column if not exists gender text;

-- A short note on one entry of a list (e.g. "brought ID", "left early").
alter table list_items add column if not exists note text;

-- Supabase Auth: users.id is the Supabase auth user id. mfa_enabled is set
-- by the server when a 2FA factor is verified or removed, and decides whether
-- a session must have passed 2FA (aal2) to see data.
alter table users add column if not exists mfa_enabled boolean not null default false;

-- No silent fallback to the old single owner: an insert that forgets
-- user_id now fails instead of landing in someone else's account.
alter table people alter column user_id drop default;
alter table notes alter column user_id drop default;
alter table lists alter column user_id drop default;
alter table list_items alter column user_id drop default;
alter table tasks alter column user_id drop default;
alter table person_summaries alter column user_id drop default;
alter table activity alter column user_id drop default;

-- Optional 2FA prompt: when the person last tapped "Not now" (or "Set it
-- up"). Null = never asked. The prompt comes back 30 days later while 2FA is off.
alter table users add column if not exists mfa_prompt_dismissed_at timestamptz;

-- First-run welcome checklist on Home: dismissed, and the "on your phone" step (can't be detected).
alter table users add column if not exists welcome_dismissed_at timestamptz;
alter table users add column if not exists welcome_phone_done boolean not null default false;

-- Settings: one row per user, every option a preset (CHECK-constrained so a
-- bad value can't be saved). No row = all defaults. Missing rows are created
-- on first save.
create table if not exists user_settings (
  user_id uuid primary key references users(id) on delete cascade,
  reminder_lead_minutes smallint not null default 10 check (reminder_lead_minutes in (5, 10, 30, 60)),
  daily_summary_enabled boolean not null default false,
  daily_summary_hour smallint not null default 8 check (daily_summary_hour between 0 and 23),
  daily_summary_sent_on date,
  quiet_hours_enabled boolean not null default false,
  quiet_start_hour smallint not null default 21 check (quiet_start_hour between 0 and 23),
  quiet_end_hour smallint not null default 7 check (quiet_end_hour between 0 and 23),
  idle_timeout_minutes smallint not null default 30 check (idle_timeout_minutes in (15, 30, 60)),
  updated_at timestamptz not null default now()
);

-- Auto-lock: 5 minutes to 8 hours, or "stay signed in" (no idle sign-out).
alter table user_settings add column if not exists stay_signed_in boolean not null default false;
alter table user_settings drop constraint if exists user_settings_idle_timeout_minutes_check;
alter table user_settings add constraint user_settings_idle_timeout_minutes_check
  check (idle_timeout_minutes in (5, 15, 30, 60, 120, 240, 480));
-- 0 = no task reminders (push/text); the morning summary is separate.
alter table user_settings drop constraint if exists user_settings_reminder_lead_minutes_check;
alter table user_settings add constraint user_settings_reminder_lead_minutes_check
  check (reminder_lead_minutes in (0, 5, 10, 30, 60));

-- Front-desk kiosk: the PIN that unlocks it (scrypt hash) and the reason buttons clients see.
alter table user_settings add column if not exists kiosk_pin_hash text;
alter table user_settings add column if not exists kiosk_reasons text[];

-- app_meta is otherwise created after this script runs (lib/db/client.ts);
-- create it here so enabling RLS on it below works on a fresh database.
create table if not exists app_meta (key text primary key, value text not null);

-- ── Organizations (Phase 3; docs/ROADMAP.md) ──────────────────────────────
-- An agency and its staff. Solo accounts have no membership and work exactly
-- as before. One organization per person.
create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  plan text not null default 'organization' check (plan in ('organization')),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Organization info, edited by admins (Organization page) and shown on the Impact report cover.
alter table organizations add column if not exists phone text check (length(phone) <= 40);
alter table organizations add column if not exists email text check (length(email) <= 254);
alter table organizations add column if not exists website text check (length(website) <= 300);
alter table organizations add column if not exists address text check (length(address) <= 500);
alter table organizations add column if not exists about text check (length(about) <= 1000);

-- Organization logo (admins upload it; PNG or JPEG up to 1 MB, the formats the PDF can embed).
alter table organizations add column if not exists logo bytea check (octet_length(logo) <= 1048576);
alter table organizations add column if not exists logo_type text check (logo_type in ('image/png', 'image/jpeg'));
alter table organizations add column if not exists logo_updated_at timestamptz;

-- What Members (role case_manager) may do with data; Admins choose on the Organization page.
-- Both OFF by default: a Member's login belongs to the organization (lib/member-policy.ts).
alter table organizations add column if not exists members_can_export boolean not null default false;
alter table organizations add column if not exists members_can_keep_private boolean not null default false;

create table if not exists memberships (
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('admin', 'supervisor', 'case_manager')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz,
  primary key (org_id, user_id)
);
create unique index if not exists memberships_one_org_idx on memberships(user_id);

-- Invite links. Only a SHA-256 of the token is stored; the invite is for
-- one email address and expires.
create table if not exists invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'supervisor', 'case_manager')),
  token_hash text not null unique,
  invited_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references users(id) on delete set null
);
create index if not exists invitations_org_idx on invitations(org_id, created_at desc);

-- Which organization a record belongs to. Null = personal (owner only).
-- A client (people row) gets one when it belongs to an agency; everything
-- attached to that client inherits it automatically (triggers below), so the
-- app can't forget. Records with no client attached stay null: personal.
alter table people add column if not exists org_id uuid references organizations(id) on delete set null;
alter table notes add column if not exists org_id uuid references organizations(id) on delete set null;
alter table tasks add column if not exists org_id uuid references organizations(id) on delete set null;
alter table check_ins add column if not exists org_id uuid references organizations(id) on delete set null;
alter table list_items add column if not exists org_id uuid references organizations(id) on delete set null;
alter table activity add column if not exists org_id uuid references organizations(id) on delete set null;
alter table person_summaries add column if not exists org_id uuid references organizations(id) on delete set null;
create index if not exists people_org_idx on people(org_id) where org_id is not null;
create index if not exists notes_org_idx on notes(org_id) where org_id is not null;
create index if not exists tasks_org_idx on tasks(org_id) where org_id is not null;
create index if not exists check_ins_org_idx on check_ins(org_id) where org_id is not null;

-- "Keep private": a person the owner marked personal never joins the organization.
alter table people add column if not exists personal boolean not null default false;

-- Client list import (Settings → Data): which upload created the row (for undo),
-- and when they actually became a client, so imported clients aren't counted as new.
alter table people add column if not exists import_batch uuid;
alter table people add column if not exists client_since date;
create index if not exists people_import_batch_idx on people(import_batch) where import_batch is not null;

-- A new client created by an active member belongs to their organization (unless kept private).
create or replace function people_set_org() returns trigger language plpgsql set search_path = public as $$
begin
  -- A Member can only keep a contact private if their organization allows it (organizations.members_can_keep_private).
  if coalesce(new.personal, false) and exists (
    select 1 from memberships m join organizations o on o.id = m.org_id
     where m.user_id = new.user_id and m.active and m.role = 'case_manager' and not o.members_can_keep_private
  ) then
    new.personal := false;
  end if;
  if new.org_id is null and not coalesce(new.personal, false) then
    select m.org_id into new.org_id from memberships m where m.user_id = new.user_id and m.active;
  end if;
  return new;
end $$;
drop trigger if exists people_set_org on people;
create trigger people_set_org before insert on people for each row execute function people_set_org();

-- A Member can't take an organization client private unless their organization allows it.
create or replace function people_keep_in_org() returns trigger language plpgsql set search_path = public as $$
begin
  if old.org_id is not null and new.org_id is null and coalesce(new.personal, false) and exists (
    select 1 from memberships m join organizations o on o.id = m.org_id
     where m.user_id = new.user_id and m.org_id = old.org_id and m.active and m.role = 'case_manager' and not o.members_can_keep_private
  ) then
    raise exception 'Your organization keeps its clients shared. Ask an Admin.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists people_keep_in_org on people;
create trigger people_keep_in_org before update of org_id, personal on people for each row execute function people_keep_in_org();

-- Attached records take their client's organization (null for personal ones).
create or replace function inherit_person_org() returns trigger language plpgsql set search_path = public as $$
begin
  new.org_id := (select p.org_id from people p where p.id = new.person_id);
  return new;
end $$;
drop trigger if exists notes_inherit_org on notes;
create trigger notes_inherit_org before insert or update of person_id on notes for each row execute function inherit_person_org();
drop trigger if exists tasks_inherit_org on tasks;
create trigger tasks_inherit_org before insert or update of person_id on tasks for each row execute function inherit_person_org();
drop trigger if exists check_ins_inherit_org on check_ins;
create trigger check_ins_inherit_org before insert or update of person_id on check_ins for each row execute function inherit_person_org();
drop trigger if exists list_items_inherit_org on list_items;
create trigger list_items_inherit_org before insert or update of person_id on list_items for each row execute function inherit_person_org();
drop trigger if exists activity_inherit_org on activity;
create trigger activity_inherit_org before insert or update of person_id on activity for each row execute function inherit_person_org();
drop trigger if exists person_summaries_inherit_org on person_summaries;
create trigger person_summaries_inherit_org before insert or update of person_id on person_summaries for each row execute function inherit_person_org();

-- When a client joins or leaves an organization, everything attached follows.
create or replace function people_cascade_org() returns trigger language plpgsql set search_path = public as $$
begin
  if new.org_id is distinct from old.org_id then
    update notes set org_id = new.org_id where person_id = new.id;
    update tasks set org_id = new.org_id where person_id = new.id;
    update check_ins set org_id = new.org_id where person_id = new.id;
    update list_items set org_id = new.org_id where person_id = new.id;
    update activity set org_id = new.org_id where person_id = new.id;
    update person_summaries set org_id = new.org_id where person_id = new.id;
    -- Outcomes (added later in this file; the table exists by the time this runs).
    update person_outcomes set org_id = new.org_id where person_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists people_cascade_org on people;
create trigger people_cascade_org after update of org_id on people for each row execute function people_cascade_org();

-- Supervisor/admin comments on a client (Phase 4). Visible to the client's
-- case manager and the organization's supervisors and admins.
create table if not exists client_comments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  body text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists client_comments_person_idx on client_comments(person_id, created_at desc);

-- Audit log (Phase 4): who created, changed, deleted, reassigned, commented
-- on or viewed an organization's client records. Changes are written by
-- database triggers, so nothing can skip them; views by the app. Only field
-- names are kept, never values, so the log isn't a second copy of client data.
-- No foreign keys: entries outlive deleted people and records.
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  actor_id uuid,
  action text not null,
  table_name text not null,
  record_id uuid,
  person_id uuid,
  fields text[],
  at timestamptz not null default now()
);
create index if not exists audit_log_org_idx on audit_log(org_id, at desc);
create index if not exists audit_log_person_idx on audit_log(person_id, at desc);

create or replace function audit_client_change() returns trigger language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
  org uuid := coalesce((to_jsonb(new)->>'org_id')::uuid, (to_jsonb(old)->>'org_id')::uuid);
  -- The signed-in user when the change came through asUser()/Supabase's API; otherwise the row's owner
  -- (the app only ever writes a user's own rows).
  actor uuid := coalesce(
    nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid,
    (rec->>'author_id')::uuid,
    (rec->>'user_id')::uuid);
  act text;
  changed text[];
begin
  if org is null then return null; end if;  -- personal records are never logged
  if tg_op = 'INSERT' then
    act := 'create';
  elsif tg_op = 'DELETE' then
    act := 'delete';
  else
    select array_agg(k order by k) into changed
      from jsonb_each(to_jsonb(new)) n(k, v)
     where k not in ('updated_at', 'last_activity_at', 'reminded_at', 'search_vector', 'org_id')
       and v is distinct from to_jsonb(old)->k;
    if changed is null then return null; end if;  -- only bookkeeping columns changed
    act := case
      when 'user_id' = any(changed) then 'reassign'
      when 'deleted_at' = any(changed) and (to_jsonb(new)->>'deleted_at') is not null then 'delete'
      when 'deleted_at' = any(changed) then 'restore'
      else 'update' end;
  end if;
  insert into audit_log (org_id, actor_id, action, table_name, record_id, person_id, fields)
  values (org, actor, act, tg_table_name, (rec->>'id')::uuid,
          coalesce((rec->>'person_id')::uuid, case when tg_table_name = 'people' then (rec->>'id')::uuid end),
          changed);
  return null;
end $$;
drop trigger if exists people_audit on people;
create trigger people_audit after insert or update or delete on people for each row execute function audit_client_change();
drop trigger if exists notes_audit on notes;
create trigger notes_audit after insert or update or delete on notes for each row execute function audit_client_change();
drop trigger if exists tasks_audit on tasks;
create trigger tasks_audit after insert or update or delete on tasks for each row execute function audit_client_change();
drop trigger if exists check_ins_audit on check_ins;
create trigger check_ins_audit after insert or update or delete on check_ins for each row execute function audit_client_change();
drop trigger if exists client_comments_audit on client_comments;
create trigger client_comments_audit after insert or delete on client_comments for each row execute function audit_client_change();

-- Row level security on every table, with no policies: Supabase's public
-- API (anon/authenticated roles) gets no rows at all. The app connects
-- directly as the table owner, which bypasses RLS, and scopes every query
-- by requireUserId(). Per-row policies come with the organization layer.
alter table people enable row level security;
alter table notes enable row level security;
alter table lists enable row level security;
alter table list_items enable row level security;
alter table tasks enable row level security;
alter table person_summaries enable row level security;
alter table activity enable row level security;
alter table users enable row level security;
alter table sessions enable row level security;
alter table password_resets enable row level security;
alter table notifications enable row level security;
alter table push_subscriptions enable row level security;
alter table check_ins enable row level security;
alter table app_meta enable row level security;
alter table user_settings enable row level security;
alter table organizations enable row level security;
alter table memberships enable row level security;
alter table invitations enable row level security;
alter table client_comments enable row level security;
alter table audit_log enable row level security;

-- user_settings: each person can only ever reach their own row through
-- Supabase's API (the app itself connects as the owner and scopes by
-- requireUserId()).
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'user_settings' and policyname = 'own settings') then
    create policy "own settings" on user_settings for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null; -- plain Postgres without Supabase's auth schema/roles: RLS stays on with no access
end $$;

-- The access-rule helpers live in a schema Supabase's API doesn't expose, so
-- signed-in users can't call them directly; the rules themselves still can.
do $$
begin
  create schema if not exists app_private;
  revoke all on schema app_private from public;
  revoke all on schema app_private from anon;
  grant usage on schema app_private to authenticated;
exception when undefined_object then
  null; -- plain Postgres without Supabase's roles
end $$;

-- ── Access rules (RLS) for organizations ────────────────────────────────────
-- Enforced by the database for every query made as a signed-in user (the
-- "authenticated" role: Supabase's API, and the app's asUser() in
-- lib/db/as-user.ts). The core privacy rule:
--   * Your own records: you, always.
--   * A client's records (org_id set): also every active member of your
--     organization, read-only (shared caseload).
--   * Personal records (org_id null): only you. Never supervisors or admins.
do $$
begin
  create or replace function app_private.app_org_member(o uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select o is not null and exists (select 1 from memberships m
       where m.org_id = o and m.user_id = auth.uid() and m.active)';
  -- Any active member of the organization can read its client records (shared caseload).
  create or replace function app_private.app_org_viewer(o uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select o is not null and exists (select 1 from memberships m
       where m.org_id = o and m.user_id = auth.uid() and m.active)';
  create or replace function app_private.app_org_admin(o uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select o is not null and exists (select 1 from memberships m
       where m.org_id = o and m.user_id = auth.uid() and m.active and m.role = ''admin'')';
  create or replace function app_private.app_shares_org(other uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select exists (select 1 from memberships me join memberships them on them.org_id = me.org_id
       where me.user_id = auth.uid() and me.active and them.user_id = other)';

  -- Client data: owner full access; org admins/supervisors read.
  drop policy if exists "owner" on people;
  create policy "owner" on people for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()) and (org_id is null or app_private.app_org_member(org_id)));
  drop policy if exists "org read" on people;
  create policy "org read" on people for select to authenticated using (app_private.app_org_viewer(org_id));

  drop policy if exists "owner" on notes;
  create policy "owner" on notes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "org read" on notes;
  create policy "org read" on notes for select to authenticated using (app_private.app_org_viewer(org_id));

  drop policy if exists "owner" on tasks;
  create policy "owner" on tasks for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  -- Tasks are private to the member who owns them (no organization-wide read).
  drop policy if exists "org read" on tasks;

  drop policy if exists "owner" on check_ins;
  create policy "owner" on check_ins for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "org read" on check_ins;
  create policy "org read" on check_ins for select to authenticated using (app_private.app_org_viewer(org_id));

  drop policy if exists "owner" on list_items;
  create policy "owner" on list_items for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "org read" on list_items;
  create policy "org read" on list_items for select to authenticated using (app_private.app_org_viewer(org_id));

  drop policy if exists "owner" on activity;
  create policy "owner" on activity for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "org read" on activity;
  create policy "org read" on activity for select to authenticated using (app_private.app_org_viewer(org_id) and type not like 'task%');

  drop policy if exists "owner" on person_summaries;
  create policy "owner" on person_summaries for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "org read" on person_summaries;
  create policy "org read" on person_summaries for select to authenticated using (app_private.app_org_viewer(org_id));

  -- Personal-only tables.
  drop policy if exists "owner" on lists;
  create policy "owner" on lists for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "owner" on notifications;
  create policy "owner" on notifications for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  drop policy if exists "owner" on push_subscriptions;
  create policy "owner" on push_subscriptions for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

  -- People: yourself; colleagues' names/emails within your organization.
  drop policy if exists "self or colleague" on users;
  create policy "self or colleague" on users for select to authenticated using (id = (select auth.uid()) or app_private.app_shares_org(id));
  -- Through the API, colleagues may read only id, name and email (never phone,
  -- 2FA status or legacy password hashes); nobody writes users through it.
  revoke all on table users from anon, authenticated;
  grant select (id, email, name) on table users to authenticated;
  -- No update policy on users: mfa_enabled and the rest are changed only by the server.
  drop policy if exists "self update" on users;

  -- Organizations: members read; admins change.
  drop policy if exists "member read" on organizations;
  create policy "member read" on organizations for select to authenticated using (app_private.app_org_member(id));
  drop policy if exists "admin update" on organizations;
  create policy "admin update" on organizations for update to authenticated using (app_private.app_org_admin(id)) with check (app_private.app_org_admin(id));
  -- Through the API, admins may edit only the organization's profile and logo;
  -- billing, referral settings and everything else change only on the server.
  revoke insert, update, delete on table organizations from authenticated;
  grant update (name, phone, email, website, address, about, logo, logo_type, logo_updated_at, updated_at)
    on table organizations to authenticated;

  drop policy if exists "member read" on memberships;
  create policy "member read" on memberships for select to authenticated using (user_id = (select auth.uid()) or app_private.app_org_member(org_id));
  -- Admins change a member's role or active status. Adding members happens only
  -- on the server (invites, which check seats), so there is no insert rule.
  drop policy if exists "admin write" on memberships;
  drop policy if exists "admin update" on memberships;
  create policy "admin update" on memberships for update to authenticated using (app_private.app_org_admin(org_id)) with check (app_private.app_org_admin(org_id));
  revoke insert, update, delete on table memberships from authenticated;
  grant update (role, active, deactivated_at) on table memberships to authenticated;

  create or replace function app_private.app_owns_person(pid uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select exists (select 1 from people p where p.id = pid and p.user_id = auth.uid())';
  create or replace function app_private.app_person_in_org(pid uuid, o uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select exists (select 1 from people p where p.id = pid and p.org_id = o and p.deleted_at is null)';

  -- Comments: the client's case manager and org viewers read; viewers write as themselves.
  drop policy if exists "read" on client_comments;
  create policy "read" on client_comments for select to authenticated
    using (app_private.app_org_viewer(org_id) or app_private.app_owns_person(person_id));
  drop policy if exists "write" on client_comments;
  create policy "write" on client_comments for insert to authenticated
    with check (author_id = (select auth.uid()) and app_private.app_org_viewer(org_id) and app_private.app_person_in_org(person_id, org_id));
  drop policy if exists "delete own" on client_comments;
  create policy "delete own" on client_comments for delete to authenticated using (author_id = (select auth.uid()));

  -- Audit log: the organization's admins read it; nobody writes through the API.
  drop policy if exists "admin read" on audit_log;
  create policy "admin read" on audit_log for select to authenticated using (app_private.app_org_admin(org_id));

  drop policy if exists "admin" on invitations;
  drop policy if exists "admin read" on invitations;
  drop policy if exists "admin refresh" on invitations;
  drop policy if exists "admin cancel" on invitations;
  create policy "admin read" on invitations for select to authenticated using (app_private.app_org_admin(org_id));
  create policy "admin refresh" on invitations for update to authenticated using (app_private.app_org_admin(org_id)) with check (app_private.app_org_admin(org_id));
  create policy "admin cancel" on invitations for delete to authenticated using (app_private.app_org_admin(org_id));
  revoke insert, update on table invitations from authenticated;
  grant update (token_hash, expires_at) on table invitations to authenticated;
  -- Defense in depth: signed-out visitors get nothing through the API, and
  -- nobody can empty or alter table structure through it.
  revoke all on all tables in schema public from anon;
  revoke truncate, trigger, references on all tables in schema public from authenticated;
  -- The access-rule helpers are only for the rules themselves: not callable by signed-out visitors.
  revoke execute on function app_private.app_org_member(uuid), app_private.app_org_viewer(uuid), app_private.app_org_admin(uuid), app_private.app_shares_org(uuid),
    app_private.app_owns_person(uuid), app_private.app_person_in_org(uuid, uuid) from public, anon;
  grant execute on function app_private.app_org_member(uuid), app_private.app_org_viewer(uuid), app_private.app_org_admin(uuid), app_private.app_shares_org(uuid),
    app_private.app_owns_person(uuid), app_private.app_person_in_org(uuid, uuid) to authenticated;
  revoke execute on function audit_client_change(), people_set_org(), inherit_person_org(), people_cascade_org()
    from public, anon, authenticated;
exception when undefined_function or invalid_schema_name or undefined_object then
  null; -- plain Postgres without Supabase's auth schema/roles: RLS stays on with no access
end $$;

-- Referrals: a public form (one link per organization) other departments use
-- to send clients in. Admins review each one in the Referrals inbox. Every
-- submission is kept as the referral log.
alter table organizations add column if not exists referral_code text unique;
alter table organizations add column if not exists referral_enabled boolean not null default false;
create table if not exists referrals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  first_name text not null check (length(first_name) between 1 and 80),
  last_name text not null check (length(last_name) between 1 and 80),
  phone text check (length(phone) <= 40),
  dob date,
  referrer_name text not null check (length(referrer_name) between 1 and 120),
  referrer_department text not null check (length(referrer_department) between 1 and 120),
  status text not null default 'new' check (status in ('new', 'accepted', 'matched', 'declined')),
  person_id uuid references people(id) on delete set null,
  handled_by uuid references users(id) on delete set null,
  handled_at timestamptz,
  decline_reason text check (length(decline_reason) <= 500),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists referrals_org_idx on referrals(org_id, created_at desc);
create index if not exists referrals_ip_idx on referrals(ip_hash, created_at desc);
-- Referral appointments, services and limits (Organization → Referral settings).
-- Hours are per weekday in the org's zone; limits never block a referral, they
-- only push its appointment to the next opening (lib/referral-slots.ts).
alter table organizations add column if not exists referral_appointments boolean not null default true;
alter table organizations add column if not exists referral_hours jsonb;
alter table organizations add column if not exists referral_slot_minutes int not null default 30 check (referral_slot_minutes between 10 and 240);
alter table organizations add column if not exists referral_timezone text;
alter table organizations add column if not exists referral_services text[] not null default '{}';
alter table organizations add column if not exists referral_max_day int check (referral_max_day > 0);
alter table organizations add column if not exists referral_max_week int check (referral_max_week > 0);
alter table organizations add column if not exists referral_max_month int check (referral_max_month > 0);
alter table referrals add column if not exists appointment_at timestamptz;
alter table referrals add column if not exists waitlisted boolean not null default false;
alter table referrals add column if not exists services text[] not null default '{}';
alter table referrals add column if not exists notes text check (length(notes) <= 2000);
alter table referrals add column if not exists referrer_email text check (length(referrer_email) <= 254);
-- Where referred clients go: set by the organization (Referral settings), shown read-only to partners, kept on each referral.
alter table organizations add column if not exists referral_location text check (length(referral_location) <= 300);
alter table referrals add column if not exists location text check (length(location) <= 300);
-- Organization type: sets the app's words (nonprofit: check-ins/Impact; business: visits/Insights).
alter table organizations add column if not exists kind text not null default 'nonprofit' check (kind in ('nonprofit', 'business'));
-- One client per slot; a declined referral frees its slot.
create unique index if not exists referrals_slot_idx on referrals(org_id, appointment_at)
  where appointment_at is not null and status <> 'declined';
-- The appointment task each admin gets for a booked referral.
alter table tasks add column if not exists referral_id uuid references referrals(id) on delete set null;
create index if not exists tasks_referral_idx on tasks(referral_id) where referral_id is not null;
alter table referrals enable row level security;
do $$
begin
  drop policy if exists "admin" on referrals;
  create policy "admin" on referrals for select to authenticated using (app_private.app_org_admin(org_id));
exception when undefined_function or invalid_schema_name or undefined_object then
  null;
end $$;

-- Billing (Stripe). One row per paying account: an individual (user_id) or an
-- organization (org_id). plan: individual | seat | team | comp (free for life).
-- status mirrors Stripe: trialing | active | past_due | canceled | comp.
-- Only the server reads or writes it (RLS on, no policies).
create table if not exists billing_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references users(id) on delete cascade,
  org_id uuid unique references organizations(id) on delete cascade,
  plan text not null default 'individual' check (plan in ('individual', 'seat', 'team', 'comp')),
  status text not null default 'trialing',
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  seats int,
  current_period_end timestamptz,
  past_due_since timestamptz,
  updated_at timestamptz not null default now(),
  check ((user_id is null) <> (org_id is null))
);
alter table billing_accounts enable row level security;
-- 'org': seat-based organization plan (lib/pricing.ts); seats = seats bought.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'billing_accounts_plan_check'
                  and pg_get_constraintdef(oid) like '%''org''%') then
    alter table billing_accounts drop constraint if exists billing_accounts_plan_check;
    alter table billing_accounts add constraint billing_accounts_plan_check
      check (plan in ('individual', 'org', 'seat', 'team', 'comp'));
  end if;
end $$;
-- Cancel flow and post-checkout welcome: whether renewal is off, the one-time
-- "stay for $5" offer, and which subscription has already seen the welcome screen.
alter table billing_accounts add column if not exists cancel_at_period_end boolean not null default false;
alter table billing_accounts add column if not exists save_offer_used_at timestamptz;
alter table billing_accounts add column if not exists welcomed_subscription_id text;
alter table billing_accounts add column if not exists billing_interval text check (billing_interval in ('month', 'year'));
-- Imports and restores need a paid subscription (Dec 5, 2026): paid_at is the first time Stripe reported it active.
-- Accounts already paying when this shipped count as paid and skip the one-time "you can now import" welcome.
alter table billing_accounts add column if not exists paid_at timestamptz;
alter table billing_accounts add column if not exists paid_welcomed_at timestamptz;
update billing_accounts set paid_at = now(), paid_welcomed_at = now()
 where paid_at is null and status = 'active' and stripe_subscription_id is not null;

-- One free trial per card: Stripe card fingerprints that already started an individual trial.
create table if not exists trial_cards (
  fingerprint text primary key,
  user_id uuid,
  subscription_id text not null,
  created_at timestamptz not null default now()
);
alter table trial_cards enable row level security;

-- 30% off the first month (skip the trial / conversion offer): which card paid each discounted first month,
-- so the owner hears when one card gets it again on another account (recordOfferCard in lib/billing.ts).
create table if not exists offer_cards (
  subscription_id text primary key,
  fingerprint text,
  owner_id uuid not null,
  offer text not null,
  created_at timestamptz not null default now()
);
create index if not exists offer_cards_fingerprint_idx on offer_cards (fingerprint);
alter table offer_cards enable row level security;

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

-- Owner command center (/owner): sign-up problems, app errors and billing
-- events, kept here because Vercel's own logs last an hour on Hobby.
-- Server-only (RLS on, no policies).
create table if not exists app_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  level text not null default 'info' check (level in ('info', 'warn', 'error')),
  message text not null,
  email text,
  path text,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists app_events_created_idx on app_events (created_at desc);
create index if not exists app_events_kind_idx on app_events (kind, created_at desc);
alter table app_events enable row level security;

-- Calendar sync. Outside calendars (Google, Apple, Outlook, Calendly, Cal.com)
-- each person subscribes to by their private iCal link; events are fetched
-- live and never stored. color is a palette slot (1-4, --cal-ext-N), not a hex.
create table if not exists calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  url text not null check (length(url) between 8 and 2000),
  color smallint not null default 1 check (color between 1 and 4),
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists calendar_feeds_user_idx on calendar_feeds (user_id, created_at);
alter table calendar_feeds enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'calendar_feeds' and policyname = 'owner') then
    create policy "owner" on calendar_feeds for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null;
end $$;

-- Connected Google / Apple calendars (Dec 5, 2026; lib/calendar-connect.ts): one button instead of
-- pasting a link. Server-only (RLS on, no policies). secret_enc is the Google refresh token or the
-- Apple app-specific password, sealed with CALENDAR_TOKEN_KEY (lib/secret-box.ts); never sent to the
-- browser. calendars: [{id, name, color, selected}]. pushed: {taskId: hash} of tasks written to the
-- "Surfdesk" calendar in Google, so changes, completions and deletions are mirrored.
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

-- The secret in each person's subscribe-from-Google/Apple link (/api/calendar/feed/<token>).
alter table user_settings add column if not exists calendar_feed_token text;
create unique index if not exists user_settings_calendar_feed_token_idx on user_settings (calendar_feed_token);

-- Terms of service / privacy policy agreement (lib/legal.ts LEGAL_VERSION).
-- users/organizations hold the latest version agreed to; legal_acceptances
-- keeps every agreement (who, what, when, from where) as the record.
alter table users add column if not exists terms_version text;
alter table users add column if not exists terms_accepted_at timestamptz;
alter table organizations add column if not exists terms_version text;
alter table organizations add column if not exists terms_accepted_at timestamptz;
alter table organizations add column if not exists terms_accepted_by uuid references users(id) on delete set null;
create table if not exists legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  kind text not null check (kind in ('user', 'organization', 'membership')),
  version text not null,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists legal_acceptances_user_idx on legal_acceptances (user_id, created_at desc);
alter table legal_acceptances enable row level security;

-- Services: what a business or agency provides (Settings → Services). One list
-- per organization (admins manage it), or per person for solo accounts. Logging
-- a check-in/meeting with a service records what was provided, when and for how
-- much; amount_cents is the price at that moment, so later price changes don't
-- rewrite past revenue. Archived services keep their history.
create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  price_cents int check (price_cents >= 0 and price_cents <= 100000000),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (org_id is not null or user_id is not null)
);
create unique index if not exists services_name_idx on services (coalesce(org_id, user_id), lower(name)) where archived_at is null;
create index if not exists services_scope_idx on services (org_id, user_id, position);
alter table services enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'services' and policyname = 'owner') then
    create policy "owner" on services for all to authenticated
      using (org_id is null and user_id = (select auth.uid())) with check (org_id is null and user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'services' and policyname = 'org read') then
    create policy "org read" on services for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null;
end $$;
alter table check_ins add column if not exists service_id uuid references services(id) on delete set null;
alter table check_ins add column if not exists amount_cents int check (amount_cents >= 0 and amount_cents <= 100000000);
create index if not exists check_ins_service_idx on check_ins (service_id) where service_id is not null;
-- Checked at commit: deleting an organization removes its services (setting check_ins.service_id to null)
-- while its people's org cascade updates the same check-ins; checking mid-statement fails on that order.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'check_ins_service_id_fkey' and not condeferred) then
    alter table check_ins drop constraint check_ins_service_id_fkey;
    alter table check_ins add constraint check_ins_service_id_fkey foreign key (service_id)
      references services(id) on delete set null deferrable initially deferred;
  end if;
end $$;

-- Whether the person picked their auto sign-out time. Until they do, the
-- default depends on the account: 4 hours for individuals, 30 minutes in an
-- organization (lib/auth.ts defaultIdleMinutes).
alter table user_settings add column if not exists idle_timeout_chosen boolean not null default false;

-- Per-user usage counters for anything that costs money or server time
-- (lib/usage.ts): AI calls, voice transcription, texts, report exports.
-- One row per user, kind and hour. Server-only (RLS on, no policies).
create table if not exists usage_counters (
  user_id uuid not null,
  kind text not null,
  hour timestamptz not null,
  count int not null default 0,
  primary key (user_id, kind, hour)
);
create index if not exists usage_counters_hour_idx on usage_counters (hour);
alter table usage_counters enable row level security;

-- Covering indexes for foreign keys (Supabase performance advisor, Nov 2026).
create index if not exists activity_list_id_idx on activity(list_id);
create index if not exists activity_note_id_idx on activity(note_id);
create index if not exists activity_org_id_idx on activity(org_id);
create index if not exists activity_task_id_idx on activity(task_id);
create index if not exists client_comments_author_id_idx on client_comments(author_id);
create index if not exists client_comments_org_id_idx on client_comments(org_id);
create index if not exists invitations_accepted_by_idx on invitations(accepted_by);
create index if not exists invitations_invited_by_idx on invitations(invited_by);
create index if not exists legal_acceptances_org_id_idx on legal_acceptances(org_id);
create index if not exists list_items_org_id_idx on list_items(org_id);
create index if not exists notifications_note_id_idx on notifications(note_id);
create index if not exists notifications_person_id_idx on notifications(person_id);
create index if not exists notifications_task_id_idx on notifications(task_id);
create index if not exists organizations_created_by_idx on organizations(created_by);
create index if not exists organizations_terms_accepted_by_idx on organizations(terms_accepted_by);
create index if not exists person_summaries_org_id_idx on person_summaries(org_id);
create index if not exists referrals_handled_by_idx on referrals(handled_by);
create index if not exists referrals_person_id_idx on referrals(person_id);
create index if not exists services_user_id_idx on services(user_id);
create index if not exists tasks_list_id_idx on tasks(list_id);
create index if not exists tasks_recurs_from_idx on tasks(recurs_from);
create index if not exists tasks_source_note_id_idx on tasks(source_note_id);

-- Guided set-up (lib/setup.ts): where an unfinished set-up resumes, what an individual uses Surfdesk for,
-- and the seats a new organization said it needs (prefills the Start step).
alter table users add column if not exists setup_step text;
alter table users add column if not exists use_case text;
alter table organizations add column if not exists planned_seats int;
-- The set-up answers, copied to the account at sign-up, so the email link also works on another device.
alter table users add column if not exists setup_draft jsonb;

-- Trial emails (lib/lifecycle.ts): each kind sent once per account (ref: e.g. an invoice id). Server-only.
create table if not exists lifecycle_emails (
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  ref text not null default '',
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);
alter table lifecycle_emails enable row level security;
-- One-click unsubscribe from welcome/tip emails (billing emails always send).
alter table users add column if not exists email_tips_opt_out boolean not null default false;

-- "Try it with sample clients" (lib/actions/sample.ts): marked so one click removes them all.
alter table people add column if not exists is_sample boolean not null default false;

-- Team page "Finish setting up" checklist (lib/org-checklist.ts): hidden by an admin, and the first report download.
alter table organizations add column if not exists setup_checklist_dismissed_at timestamptz;
alter table organizations add column if not exists first_report_at timestamptz;

-- Outcomes (Settings → Outcomes, lib/outcomes.ts): results a client or customer
-- reached ("Got a job", "Became a regular"). The list is per organization (admins
-- manage it) or per person for solo accounts, like services. Recording one on a
-- person dates it; reports count them per period. Retired outcomes keep their history.
create table if not exists outcomes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (org_id is not null or user_id is not null)
);
create unique index if not exists outcomes_name_idx on outcomes (coalesce(org_id, user_id), lower(name)) where archived_at is null;
create index if not exists outcomes_scope_idx on outcomes (org_id, user_id, position);
create index if not exists outcomes_user_id_idx on outcomes (user_id);
alter table outcomes enable row level security;

create table if not exists person_outcomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  outcome_id uuid not null references outcomes(id) on delete cascade,
  achieved_on date not null,
  note text check (length(note) <= 500),
  org_id uuid references organizations(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists person_outcomes_person_idx on person_outcomes (person_id, achieved_on desc);
create index if not exists person_outcomes_org_idx on person_outcomes (org_id, achieved_on) where org_id is not null;
create index if not exists person_outcomes_user_idx on person_outcomes (user_id, achieved_on);
create index if not exists person_outcomes_outcome_idx on person_outcomes (outcome_id);
alter table person_outcomes enable row level security;
drop trigger if exists person_outcomes_inherit_org on person_outcomes;
create trigger person_outcomes_inherit_org before insert or update of person_id on person_outcomes for each row execute function inherit_person_org();
drop trigger if exists person_outcomes_audit on person_outcomes;
create trigger person_outcomes_audit after insert or update or delete on person_outcomes for each row execute function audit_client_change();
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'outcomes' and policyname = 'owner') then
    create policy "owner" on outcomes for all to authenticated
      using (org_id is null and user_id = (select auth.uid())) with check (org_id is null and user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'outcomes' and policyname = 'org read') then
    create policy "org read" on outcomes for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'person_outcomes' and policyname = 'owner') then
    create policy "owner" on person_outcomes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'person_outcomes' and policyname = 'org read') then
    create policy "org read" on person_outcomes for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null;
end $$;

-- Owner command center controls (docs/command-center-plan.md). Suspension: a suspended
-- account (or every member of a suspended organization) can't use the app; the owner's
-- own account is never suspended (lib/owner-ids.ts). Server-only columns.
alter table users add column if not exists suspended_at timestamptz;
alter table users add column if not exists suspended_reason text check (length(suspended_reason) <= 500);
alter table organizations add column if not exists suspended_at timestamptz;
alter table organizations add column if not exists suspended_reason text check (length(suspended_reason) <= 500);
-- Extra free-trial days the owner granted (no-card trials; card trials move trial_end on Stripe).
alter table users add column if not exists trial_extra_days int not null default 0 check (trial_extra_days between 0 and 365);
alter table organizations add column if not exists trial_extra_days int not null default 0 check (trial_extra_days between 0 and 365);
-- One-row app settings: maintenance mode and the announcement banner. Server-only (RLS on, no policies).
create table if not exists app_settings (
  id boolean primary key default true check (id),
  maintenance_on boolean not null default false,
  maintenance_message text check (length(maintenance_message) <= 300),
  maintenance_until timestamptz,
  announcement_id uuid,
  announcement_text text check (length(announcement_text) <= 300),
  announcement_link text check (length(announcement_link) <= 300),
  announcement_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into app_settings (id) values (true) on conflict (id) do nothing;
alter table app_settings enable row level security;
alter table users add column if not exists announcement_dismissed_id uuid;
-- Feedback inbox: support messages (app_events kind 'support.message') the owner marked done.
alter table app_events add column if not exists resolved_at timestamptz;
create index if not exists app_events_support_idx on app_events (created_at desc) where kind = 'support.message';

-- Marketing emails from Sonder Project (opt-in only, unchecked by default). users holds the
-- current choice; marketing_consents keeps every change with the exact wording as evidence.
alter table users add column if not exists marketing_opt_in boolean not null default false;
alter table users add column if not exists marketing_prompted_at timestamptz;
create table if not exists marketing_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  opted_in boolean not null,
  wording text not null,
  source text not null check (source in ('signup', 'prompt', 'settings', 'unsubscribe')),
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists marketing_consents_user_idx on marketing_consents (user_id, created_at desc);
alter table marketing_consents enable row level security;

-- Bulk invites: when each invite email went out (background sending shows progress), and the
-- organization's team join link (one secret link, limited to its email domains, joins as Member).
alter table invitations add column if not exists emailed_at timestamptz;
alter table invitations add column if not exists batch_id uuid;
create index if not exists invitations_batch_idx on invitations (batch_id) where batch_id is not null;
alter table organizations add column if not exists join_token_hash text;
create unique index if not exists organizations_join_token_idx on organizations (join_token_hash) where join_token_hash is not null;
alter table organizations add column if not exists join_domains text[];
-- "Write it up" default note format for the organization (lib/write-up-shared.ts); null = by organization type.
alter table organizations add column if not exists note_format text check (note_format in ('dap', 'birp', 'girp', 'summary'));
-- Tap-to-fill note phrases (lib/note-draft.ts): an Admin's own list, and how often each listed phrase is tapped
-- (counts only, per organization or solo account; free text is never stored here). Server-only, no RLS policy.
alter table organizations add column if not exists note_phrases jsonb;
-- "Smart features" (Dec 2, 2026): an Admin can stop the organization's notes, commands and voice from being sent
-- to an AI provider (lib/usage.ts smartFeaturesOff). On by default; off = the free built-in rules only.
alter table organizations add column if not exists smart_features boolean not null default true;
-- New sign-in alerts (lib/sign-in-alerts.ts): a hash of each browser's device cookie per account. Server-only, no RLS policy.
create table if not exists known_devices (
  user_id uuid not null references users(id) on delete cascade,
  device_hash text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, device_hash)
);
alter table known_devices enable row level security;
-- AI cost visibility (Dec 5, 2026; lib/ai/usage-log.ts): one row per AI request, never its words. Server-only.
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
-- Admins can require a sign-in code for everyone on the team (lib/team-sign-in-code.ts).
alter table organizations add column if not exists require_sign_in_code boolean not null default false;
-- Speed (Dec 2, 2026): an organization's most recent people, for the app frame's recent list and name search.
-- Passkeys (Dec 2, 2026; lib/actions/passkeys.ts): how many the account has (kept in step with Supabase Auth,
-- counts as the team's sign-in code), and which sessions began with one (they stand in for the code step).
alter table users add column if not exists passkey_count integer not null default 0;
create table if not exists passkey_sessions (
  session_id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table passkey_sessions enable row level security;
-- Morning summary (Dec 2, 2026): on by default for anyone with phone notifications until they choose in Settings.
alter table user_settings add column if not exists daily_summary_chosen boolean not null default false;
create index if not exists people_org_last_activity_idx on people (org_id, last_activity_at desc) where org_id is not null and deleted_at is null;
create table if not exists note_phrase_uses (
  scope_id uuid not null,
  phrase text not null check (length(phrase) <= 120),
  uses int not null default 0,
  last_used_at timestamptz not null default now(),
  primary key (scope_id, phrase)
);
alter table note_phrase_uses enable row level security;
-- Learned phrases (Dec 1, 2026, lib/note-learning.ts): clauses each user writes in their notes, with up to 5 of
-- the people they were used for. Offered back only once used for 3+ different people and holding no client
-- name, so it's a writing pattern, never one client's details. Server-only; rarely used ones are purged.
create table if not exists learned_phrases (
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('what', 'did', 'how', 'plan')),
  phrase text not null check (length(phrase) <= 80),
  people uuid[] not null default '{}',
  uses int not null default 1,
  last_used_at timestamptz not null default now(),
  primary key (user_id, role, phrase)
);
alter table learned_phrases enable row level security;

-- Custom fields (Settings → Custom fields, lib/custom-fields.ts): extra details a business tracks on
-- each person ("Pet's name", "Membership level"). One list per organization (admins manage it) or per
-- person for solo accounts, like services. Values live on the person, keyed by field id. Not for
-- sensitive data (the settings page says so).
create table if not exists custom_fields (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  label text not null check (length(label) between 1 and 60),
  kind text not null default 'text' check (kind in ('text', 'number', 'date', 'yesno', 'choice')),
  options text[],
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (org_id is not null or user_id is not null)
);
create index if not exists custom_fields_scope_idx on custom_fields (org_id, user_id, position);
create index if not exists custom_fields_user_id_idx on custom_fields (user_id);
alter table custom_fields enable row level security;
alter table people add column if not exists custom_fields jsonb not null default '{}'::jsonb;

-- Automations (Settings → Automations, lib/automations.ts): simple rules that make follow-up tasks
-- for the rule's owner, run by the 5-minute cron. One row per person per rule kind.
-- automation_runs remembers what each rule already did, so nothing is created twice. Server-only.
create table if not exists automation_rules (
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('quiet', 'new_person', 'birthday')),
  enabled boolean not null default true,
  days int not null default 30 check (days between 0 and 365),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table automation_rules enable row level security;
create table if not exists automation_runs (
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  person_id uuid not null references people(id) on delete cascade,
  ref text not null,
  task_id uuid references tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, person_id, ref)
);
create index if not exists automation_runs_person_idx on automation_runs (person_id);
alter table automation_runs enable row level security;

-- Booking link (Settings → Booking link, lib/booking.ts): a public page where anyone can pick a time
-- with this person. Each booking makes (or matches) a person and an appointment task. Server-only.
create table if not exists booking_pages (
  user_id uuid primary key references users(id) on delete cascade,
  code text not null unique check (length(code) between 6 and 40),
  enabled boolean not null default false,
  title text check (length(title) <= 80),
  hours jsonb,
  slot_minutes int not null default 30,
  timezone text,
  location text check (length(location) <= 300),
  max_per_day int check (max_per_day between 1 and 100),
  updated_at timestamptz not null default now()
);
alter table booking_pages enable row level security;
create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  person_id uuid references people(id) on delete set null,
  task_id uuid references tasks(id) on delete set null,
  name text not null check (length(name) between 1 and 120),
  email text check (length(email) <= 254),
  phone text check (length(phone) <= 40),
  note text check (length(note) <= 1000),
  starts_at timestamptz not null,
  canceled_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists bookings_user_idx on bookings (user_id, starts_at);
create index if not exists bookings_person_idx on bookings (person_id);
create index if not exists bookings_task_idx on bookings (task_id);
create index if not exists bookings_ip_idx on bookings (ip_hash, created_at);
create unique index if not exists bookings_slot_idx on bookings (user_id, starts_at) where canceled_at is null;
alter table bookings enable row level security;

-- Typing (Settings → Account): the browser's spell check (on by default) and Surfdesk's own
-- optional autocorrect of common typos (off by default; components/TypingAssist.tsx).
alter table user_settings add column if not exists spellcheck boolean not null default true;
alter table user_settings add column if not exists autocorrect boolean not null default false;
-- Keep the command-center passcode outside client-accessible settings.
create schema if not exists app_private;
create table if not exists app_private.owner_passcodes (
  user_id uuid primary key references public.users(id) on delete cascade,
  passcode_hash text not null
);
alter table app_private.owner_passcodes enable row level security;
revoke all on app_private.owner_passcodes from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on app_private.owner_passcodes from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on app_private.owner_passcodes from authenticated;
  end if;
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'user_settings' and column_name = 'owner_passcode_hash'
  ) then
    insert into app_private.owner_passcodes (user_id, passcode_hash)
    select user_id, owner_passcode_hash from user_settings where owner_passcode_hash is not null
    on conflict (user_id) do nothing;
    alter table user_settings drop column owner_passcode_hash;
  end if;
end $$;
-- Workspace menu choices (lib/workspace-tools.ts): {"forms": true, "referrals": false, ...}; null = decide by use.
alter table user_settings add column if not exists workspace_tools jsonb;

-- Team messages (lib/messages.ts): chats between members of the same organization.
-- Channels are open to every active member; direct and group chats only to the
-- people in conversation_members. Nobody else can read a direct or group chat,
-- organization admins included (they can delete one, never open it). Clients
-- are tagged as <#person-id> and teammates as <@user-id> in the body; names are
-- filled in for each reader, and a reader who can't see a client gets "a client".
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  kind text not null check (kind in ('direct', 'group', 'channel')),
  name text check (length(name) between 1 and 60),
  post_policy text not null default 'everyone' check (post_policy in ('everyone', 'managers')),
  is_general boolean not null default false,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists conversations_org_idx on conversations (org_id, last_message_at desc);
create index if not exists conversations_created_by_idx on conversations (created_by);
create unique index if not exists conversations_general_idx on conversations (org_id) where is_general;
alter table conversations enable row level security;
create table if not exists conversation_members (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (conversation_id, user_id)
);
create index if not exists conversation_members_user_idx on conversation_members (user_id);
alter table conversation_members enable row level security;
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  body text not null check (length(body) <= 4000),
  person_ids uuid[] not null default '{}',
  mention_ids uuid[] not null default '{}',
  share jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists messages_conversation_idx on messages (conversation_id, created_at desc);
create index if not exists messages_updated_idx on messages (conversation_id, updated_at);
create index if not exists messages_org_idx on messages (org_id);
create index if not exists messages_author_idx on messages (author_id);
alter table messages enable row level security;

-- Exits (Nov 2026): a client or customer leaves a program or stops being a customer.
-- Each organization (or solo account) keeps its own list of exit reasons, each in one of
-- three groups: positive, neutral or unplanned. Exiting keeps the person and all their
-- history; people.exited_on marks the current exit (null = active). Every exit is kept in
-- person_exits (someone can leave, come back and leave again). Each exit stores the
-- reason's group at the time, so re-grouping a reason later doesn't rewrite past reports.
create table if not exists exit_reasons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  kind text not null default 'neutral' check (kind in ('positive', 'neutral', 'unplanned')),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (org_id is not null or user_id is not null)
);
create unique index if not exists exit_reasons_name_idx on exit_reasons (coalesce(org_id, user_id), lower(name)) where archived_at is null;
create index if not exists exit_reasons_scope_idx on exit_reasons (org_id, user_id, position);
create index if not exists exit_reasons_user_id_idx on exit_reasons (user_id);
alter table exit_reasons enable row level security;

create table if not exists person_exits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  reason_id uuid not null references exit_reasons(id) on delete cascade,
  kind text not null check (kind in ('positive', 'neutral', 'unplanned')),
  exited_on date not null,
  note text check (length(note) <= 500),
  org_id uuid references organizations(id) on delete set null,
  created_at timestamptz not null default now(),
  reopened_at timestamptz,
  deleted_at timestamptz
);
create index if not exists person_exits_person_idx on person_exits (person_id, exited_on desc);
create index if not exists person_exits_org_idx on person_exits (org_id, exited_on) where org_id is not null;
create index if not exists person_exits_user_idx on person_exits (user_id, exited_on);
create index if not exists person_exits_reason_idx on person_exits (reason_id);
alter table person_exits enable row level security;
drop trigger if exists person_exits_inherit_org on person_exits;
create trigger person_exits_inherit_org before insert or update of person_id on person_exits for each row execute function inherit_person_org();
drop trigger if exists person_exits_audit on person_exits;
create trigger person_exits_audit after insert or update or delete on person_exits for each row execute function audit_client_change();

alter table people add column if not exists exited_on date;
create index if not exists people_exited_idx on people (exited_on) where exited_on is not null;

-- Exits follow a client who joins or leaves an organization, like everything else attached.
create or replace function people_cascade_org_exits() returns trigger language plpgsql set search_path = public as $$
begin
  if new.org_id is distinct from old.org_id then
    update person_exits set org_id = new.org_id where person_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists people_cascade_org_exits on people;
create trigger people_cascade_org_exits after update of org_id on people for each row execute function people_cascade_org_exits();

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'exit_reasons' and policyname = 'owner') then
    create policy "owner" on exit_reasons for all to authenticated
      using (org_id is null and user_id = (select auth.uid())) with check (org_id is null and user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'exit_reasons' and policyname = 'org read') then
    create policy "org read" on exit_reasons for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'person_exits' and policyname = 'owner') then
    create policy "owner" on person_exits for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'person_exits' and policyname = 'org read') then
    create policy "org read" on person_exits for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null; -- Neon deployments have no Supabase schema or roles.
end $$;
-- Smart forms (Nov 2026): shareable forms (public link + QR code) and the submissions
-- they collect. An organization shares its forms (Admins and Managers build them); a solo
-- account has its own. Submissions hold client answers: never public, never in URLs,
-- analytics or logs. Staff review each one (or intake creates the profile when there's
-- no possible duplicate); nothing ever overwrites an existing profile.
create table if not exists forms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  description text check (length(description) <= 1000),
  code text not null unique check (length(code) between 8 and 40),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'archived')),
  fields jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  template text check (length(template) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  deleted_at timestamptz
);
create index if not exists forms_scope_idx on forms (org_id, user_id, updated_at desc) where deleted_at is null;
create index if not exists forms_user_id_idx on forms (user_id);
alter table forms enable row level security;

create table if not exists form_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references forms(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  -- The form's fields when this was sent, so later edits never change what a submission meant.
  fields jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'needs_review', 'approved', 'processed', 'rejected')),
  person_id uuid references people(id) on delete set null,
  duplicate_ids uuid[] not null default '{}',
  assigned_to uuid references users(id) on delete set null,
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  ip_hash text,
  seconds_to_complete int,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists form_submissions_form_idx on form_submissions (form_id, created_at desc) where deleted_at is null;
create index if not exists form_submissions_scope_idx on form_submissions (org_id, user_id, created_at desc) where deleted_at is null;
create index if not exists form_submissions_ip_idx on form_submissions (ip_hash, created_at desc);
create index if not exists form_submissions_user_id_idx on form_submissions (user_id);
create index if not exists form_submissions_person_idx on form_submissions (person_id) where person_id is not null;
create index if not exists form_submissions_assigned_idx on form_submissions (assigned_to) where assigned_to is not null;
alter table form_submissions enable row level security;
-- Form views (counts only, no answers or visitor details) for the completion rate.
create table if not exists form_views (
  form_id uuid not null references forms(id) on delete cascade,
  day date not null default current_date,
  views int not null default 0,
  primary key (form_id, day)
);
alter table form_views enable row level security;
drop trigger if exists form_submissions_audit on form_submissions;
create trigger form_submissions_audit after insert or update or delete on form_submissions for each row execute function audit_client_change();

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'forms' and policyname = 'owner') then
    create policy "owner" on forms for all to authenticated
      using (org_id is null and user_id = (select auth.uid())) with check (org_id is null and user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'forms' and policyname = 'org read') then
    create policy "org read" on forms for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
  -- Submissions: no "org read" for every member. The app shows them to Admins, Managers
  -- and the member they're assigned to; through Supabase's API only the owner sees them.
  if not exists (select 1 from pg_policies where tablename = 'form_submissions' and policyname = 'owner') then
    create policy "owner" on form_submissions for select to authenticated using (user_id = (select auth.uid()));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null; -- Neon deployments have no Supabase schema or roles.
end $$;
-- Automations (Nov 2026): When → If → Then rules, no AI (lib/workflows-shared.ts,
-- lib/workflows-run.ts). An organization shares its automations (Admins and Managers
-- build them); a solo account has its own. Actions stay inside the app: tasks, in-app
-- alerts, notes, lists, fields, assignment. Nothing is sent outside, nothing is deleted.
create table if not exists workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  enabled boolean not null default false,
  trigger jsonb not null,
  conditions jsonb not null default '[]'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  template text check (length(template) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Rules only act on events after this moment (set each time it's turned on).
  enabled_at timestamptz,
  deleted_at timestamptz
);
create index if not exists workflows_scope_idx on workflows (org_id, user_id) where deleted_at is null;
create index if not exists workflows_trigger_idx on workflows ((trigger->>'type')) where enabled and deleted_at is null;
create index if not exists workflows_user_id_idx on workflows (user_id);
alter table workflows enable row level security;

-- One row per run (the run log). ref makes each run happen once: "e:<event id>" for an
-- event, "<person id>:<date>" for a time trigger. detail never holds client data.
create table if not exists workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  person_id uuid references people(id) on delete set null,
  ref text not null,
  status text not null check (status in ('done', 'skipped', 'failed', 'capped')),
  detail text check (length(detail) <= 500),
  actions int not null default 0,
  created_at timestamptz not null default now(),
  unique (workflow_id, ref)
);
create index if not exists workflow_runs_wf_idx on workflow_runs (workflow_id, created_at desc);
create index if not exists workflow_runs_scope_idx on workflow_runs (org_id, user_id, created_at desc);
create index if not exists workflow_runs_person_idx on workflow_runs (person_id) where person_id is not null;
create index if not exists workflow_runs_user_id_idx on workflow_runs (user_id);
alter table workflow_runs enable row level security;

-- Things that happened, waiting for the 5-minute job. Written by triggers below, only
-- when an enabled automation in the same account listens for that kind. Server-only.
create table if not exists automation_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('form_submitted', 'person_added', 'person_exited', 'check_in')),
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  person_id uuid references people(id) on delete cascade,
  ref_id uuid not null,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists automation_events_todo_idx on automation_events (created_at) where processed_at is null;
create index if not exists automation_events_user_id_idx on automation_events (user_id);
create index if not exists automation_events_person_idx on automation_events (person_id) where person_id is not null;
alter table automation_events enable row level security;

create or replace function queue_automation_event(k text, u uuid, o uuid, p uuid, r uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from workflows w
              where w.enabled and w.deleted_at is null and w.trigger->>'type' = k
                and o is not null and w.org_id = o) then -- automations are a Business feature
    insert into automation_events (kind, user_id, org_id, person_id, ref_id) values (k, u, o, p, r);
  end if;
end $$;

create or replace function automation_event_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'people' then
    -- Imports, restores (old created_at) and sample data never start automations.
    if not new.is_sample and new.import_batch is null and new.deleted_at is null and new.created_at > now() - interval '1 hour' then
      perform queue_automation_event('person_added', new.user_id, new.org_id, new.id, new.id);
    end if;
  elsif tg_table_name = 'person_exits' then
    perform queue_automation_event('person_exited', new.user_id, new.org_id, new.person_id, new.id);
  elsif tg_table_name = 'check_ins' then
    if new.deleted_at is null and new.checked_in_at > now() - interval '2 days' then
      perform queue_automation_event('check_in', new.user_id, new.org_id, new.person_id, new.id);
    end if;
  elsif tg_table_name = 'form_submissions' then
    perform queue_automation_event('form_submitted', new.user_id, new.org_id, null, new.id);
  end if;
  return null;
end $$;
drop trigger if exists people_automation_event on people;
create trigger people_automation_event after insert on people for each row execute function automation_event_trigger();
drop trigger if exists person_exits_automation_event on person_exits;
create trigger person_exits_automation_event after insert on person_exits for each row execute function automation_event_trigger();
drop trigger if exists check_ins_automation_event on check_ins;
create trigger check_ins_automation_event after insert on check_ins for each row execute function automation_event_trigger();
drop trigger if exists form_submissions_automation_event on form_submissions;
create trigger form_submissions_automation_event after insert on form_submissions for each row execute function automation_event_trigger();

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'workflows' and policyname = 'owner') then
    create policy "owner" on workflows for select to authenticated using (org_id is null and user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'workflows' and policyname = 'org read') then
    create policy "org read" on workflows for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
  revoke execute on function queue_automation_event(text, uuid, uuid, uuid, uuid), automation_event_trigger() from public, anon, authenticated;
exception when undefined_object or invalid_schema_name or undefined_function then
  null;
end $$;
-- Dashboards and scheduled reports (Nov 2026; lib/dashboard*.ts, lib/reports-run.ts).
-- Each person keeps their own dashboard setup. Schedules email counts only (never names
-- or notes) to the schedule's owner or the organization's Admins and Managers: there is
-- no way to type in an outside address. Server-only tables.
create table if not exists dashboard_layouts (
  user_id uuid primary key references users(id) on delete cascade,
  tiles text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table dashboard_layouts enable row level security;

create table if not exists report_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  org_id uuid references organizations(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  frequency text not null check (frequency in ('weekly', 'monthly')),
  weekday int not null default 1 check (weekday between 0 and 6),
  month_day int not null default 1 check (month_day between 1 and 28),
  hour int not null default 8 check (hour between 0 and 23),
  recipients text not null default 'me' check (recipients in ('me', 'managers')),
  attach_pdf boolean not null default false,
  tiles text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists report_schedules_scope_idx on report_schedules (org_id, user_id) where deleted_at is null;
create index if not exists report_schedules_user_id_idx on report_schedules (user_id);
alter table report_schedules enable row level security;

-- One row per period sent (the send log); unique per schedule and period so each report goes out once.
create table if not exists report_deliveries (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references report_schedules(id) on delete cascade,
  period text not null check (length(period) <= 20),
  status text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  recipients int not null default 0,
  attempts int not null default 0,
  detail text check (length(detail) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (schedule_id, period)
);
create index if not exists report_deliveries_schedule_idx on report_deliveries (schedule_id, created_at desc);
alter table report_deliveries enable row level security;

-- No-card Business trial (owner's decision, Nov 30, 2026; lib/billing.ts orgTrialLimits).
-- Organizations created since card-first trials began (ORG_CARD_TRIALS_FROM) that have never had a
-- Stripe subscription (no card on file) and aren't free-for-life. Since Dec 7, 2026 nothing is limited by it;
-- it only picks who gets the no-card trial emails (lib/lifecycle.ts).
create or replace function org_trial_limited(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select o.created_at >= timestamptz '2026-11-12T09:00:00Z'
       and not exists (
         select 1 from billing_accounts b
          where b.org_id = o.id and (b.stripe_subscription_id is not null or b.plan = 'comp' or b.status = 'comp'))
      from organizations o where o.id = org), false);
$$;
revoke all on function org_trial_limited(uuid) from public;

-- Dec 7, 2026 (owner's decision): no caps during a trial; the more a team puts in, the more it's theirs.
-- The 25-people and 10-response limits are gone; org_trial_limited above only marks "no card yet" (trial emails).
drop trigger if exists people_trial_cap on people;
drop trigger if exists form_submissions_trial_cap on form_submissions;
drop function if exists people_trial_cap();
drop function if exists form_submissions_trial_cap();

-- Programs & grants (Nov 30, 2026; lib/programs.ts). An organization's programs, grants or service
-- lines ("Programs / Grants" for nonprofits, "Programs / Service lines" for businesses; lib/terms.ts).
-- Admins and Managers create and archive them; people can be in several; a visit can carry one.
-- Every link stays inside one organization (triggers below), and changes go to the activity log.
create table if not exists programs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  name text not null check (length(name) between 1 and 80),
  label text check (label is null or length(label) between 1 and 80),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists programs_name_idx on programs (org_id, lower(name)) where archived_at is null;
create index if not exists programs_org_idx on programs (org_id, position);
create index if not exists programs_user_id_idx on programs (user_id);
alter table programs enable row level security;

create table if not exists person_programs (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people(id) on delete cascade,
  program_id uuid not null references programs(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (person_id, program_id)
);
create index if not exists person_programs_program_idx on person_programs (program_id);
create index if not exists person_programs_org_idx on person_programs (org_id);
create index if not exists person_programs_user_id_idx on person_programs (user_id);
alter table person_programs enable row level security;

alter table check_ins add column if not exists program_id uuid references programs(id) on delete set null;
create index if not exists check_ins_program_idx on check_ins (program_id) where program_id is not null;

-- A person can only be tagged with a program of their own organization (never a private contact).
create or replace function person_programs_same_org() returns trigger language plpgsql security definer set search_path = public as $$
declare
  porg uuid;
  gorg uuid;
begin
  select p.org_id into porg from people p where p.id = new.person_id;
  select g.org_id into gorg from programs g where g.id = new.program_id;
  if porg is null or gorg is null or porg <> gorg then
    raise exception 'That program belongs to another organization.' using errcode = 'P0001';
  end if;
  new.org_id := gorg;
  return new;
end $$;
drop trigger if exists person_programs_same_org on person_programs;
create trigger person_programs_same_org before insert or update on person_programs for each row execute function person_programs_same_org();

-- A visit's program must be its own organization's. Left empty, it takes the person's program when they have exactly one.
create or replace function check_ins_program() returns trigger language plpgsql security definer set search_path = public as $$
declare
  only_one uuid;
begin
  if new.program_id is not null then
    if new.org_id is null or not exists (select 1 from programs g where g.id = new.program_id and g.org_id = new.org_id) then
      raise exception 'That program belongs to another organization.' using errcode = 'P0001';
    end if;
  elsif tg_op = 'INSERT' and new.org_id is not null then
    select min(pp.program_id::text)::uuid into only_one
      from person_programs pp join programs g on g.id = pp.program_id and g.archived_at is null
     where pp.person_id = new.person_id
    having count(*) = 1;
    new.program_id := only_one;
  end if;
  return new;
end $$;
drop trigger if exists check_ins_program on check_ins;
create trigger check_ins_program before insert or update of program_id, person_id on check_ins for each row execute function check_ins_program();

-- A person who leaves the organization (made private, or moved) leaves its programs.
create or replace function people_leave_programs() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.org_id is distinct from old.org_id then
    delete from person_programs where person_id = new.id and org_id is distinct from new.org_id;
  end if;
  return new;
end $$;
drop trigger if exists people_leave_programs on people;
create trigger people_leave_programs after update of org_id on people for each row execute function people_leave_programs();

drop trigger if exists programs_audit on programs;
create trigger programs_audit after insert or update or delete on programs for each row execute function audit_client_change();
drop trigger if exists person_programs_audit on person_programs;
create trigger person_programs_audit after insert or delete on person_programs for each row execute function audit_client_change();

do $$
begin
  create or replace function app_private.app_org_manager(o uuid) returns boolean
    language sql stable security definer set search_path = public as
    'select o is not null and exists (select 1 from memberships m
       where m.org_id = o and m.user_id = auth.uid() and m.active and m.role in (''admin'', ''supervisor''))';
  if not exists (select 1 from pg_policies where tablename = 'programs' and policyname = 'org read') then
    create policy "org read" on programs for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'programs' and policyname = 'managers') then
    create policy "managers" on programs for all to authenticated
      using (app_private.app_org_manager(org_id)) with check (app_private.app_org_manager(org_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'person_programs' and policyname = 'org read') then
    create policy "org read" on person_programs for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
  -- Admins and Managers tag anyone in the organization; Members tag the clients they own.
  if not exists (select 1 from pg_policies where tablename = 'person_programs' and policyname = 'tag') then
    create policy "tag" on person_programs for all to authenticated
      using (app_private.app_org_manager(org_id) or (app_private.app_org_member(org_id) and exists (select 1 from people p where p.id = person_id and p.user_id = (select auth.uid()))))
      with check (app_private.app_org_manager(org_id) or (app_private.app_org_member(org_id) and exists (select 1 from people p where p.id = person_id and p.user_id = (select auth.uid()))));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null; -- Neon deployments have no Supabase schema or roles.
end $$;

-- A scheduled report can cover one program (Programs & grants, Nov 30, 2026).
alter table report_schedules add column if not exists program_id uuid references programs(id) on delete set null;

-- Payment links on visits (Nov 30, 2026; lib/payments.ts). A business or individual connects their own
-- Stripe account (Stripe Connect: their full Stripe dashboard, they pay Stripe's fees, Stripe covers
-- losses). One connection per organization (its Admins manage it) or per individual. Server-only table.
create table if not exists stripe_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  stripe_account_id text not null unique,
  charges_enabled boolean not null default false,
  details_submitted boolean not null default false,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((org_id is null) <> (user_id is null))
);
create unique index if not exists stripe_connections_owner_idx on stripe_connections (coalesce(org_id, user_id));
create index if not exists stripe_connections_user_id_idx on stripe_connections (user_id);
create index if not exists stripe_connections_created_by_idx on stripe_connections (created_by);
alter table stripe_connections enable row level security;

-- A visit with a price can carry a payment link; the Connect webhook marks it paid.
alter table check_ins add column if not exists payment_status text check (payment_status in ('unpaid', 'link_sent', 'paid'));
alter table check_ins add column if not exists payment_link_id text;
alter table check_ins add column if not exists payment_link_url text;
alter table check_ins add column if not exists paid_at timestamptz;
alter table check_ins add column if not exists paid_cents int check (paid_cents is null or paid_cents >= 0);
create unique index if not exists check_ins_payment_link_idx on check_ins (payment_link_id) where payment_link_id is not null;

-- Surfdesk Referrals (Nov 30, 2026). Removed from the app Dec 2, 2026 (code deleted, tables and data kept). A business's or nonprofit's customers
-- send friends through a public link (/r/<org_code>) or a personal advocate link (/r/<org_code>/<token>).
-- Separate from partner-agency referrals (the referrals table, /refer/<code>). One program per
-- organization. Free tier: 1 program, 10 referrals a calendar month, badge always on; Business adds
-- unlimited referrals, advocate links, CRM webhooks and the conversion API (lib/org-plan.ts decides).
create table if not exists referral_programs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique references organizations(id) on delete cascade,
  org_code text not null unique check (org_code ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  enabled boolean not null default true,
  headline text not null default 'Refer a friend' check (length(headline) between 1 and 120),
  description text check (description is null or length(description) <= 600),
  referrer_reward_label text check (referrer_reward_label is null or length(referrer_reward_label) <= 80),
  referred_offer_label text check (referred_offer_label is null or length(referred_offer_label) <= 80),
  milestone_type text not null default 'first_visit' check (milestone_type in ('first_visit', 'manual')),
  show_branding boolean not null default true,
  webhook_url text check (webhook_url is null or (webhook_url like 'https://%' and length(webhook_url) <= 500)),
  webhook_secret text,
  webhook_contacts boolean not null default false,
  api_key_hash text unique,
  api_key_hint text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table referral_programs enable row level security;

create table if not exists referral_advocates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  person_id uuid not null unique references people(id) on delete cascade,
  advocate_token text not null unique check (length(advocate_token) between 16 and 64),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists referral_advocates_org_idx on referral_advocates (org_id);
create index if not exists referral_advocates_created_by_idx on referral_advocates (created_by);
alter table referral_advocates enable row level security;

create table if not exists customer_referrals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  program_id uuid references referral_programs(id) on delete set null,
  advocate_person_id uuid references people(id) on delete set null,
  referrer_name text check (referrer_name is null or length(referrer_name) between 1 and 120),
  referrer_contact text check (referrer_contact is null or length(referrer_contact) <= 200),
  first_name text not null check (length(first_name) between 1 and 80),
  last_name text check (last_name is null or length(last_name) <= 80),
  email text check (email is null or length(email) <= 254),
  phone text check (phone is null or length(phone) <= 40),
  note text check (note is null or length(note) <= 1000),
  referred_person_id uuid references people(id) on delete set null,
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'reward_earned', 'reward_redeemed', 'declined')),
  source text not null default 'link' check (source in ('link', 'advocate', 'staff')),
  handled_by uuid references users(id) on delete set null,
  accepted_at timestamptz,
  reward_earned_at timestamptz,
  reward_redeemed_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_referrals_org_idx on customer_referrals (org_id, created_at desc);
create index if not exists customer_referrals_status_idx on customer_referrals (org_id, status);
create index if not exists customer_referrals_referred_idx on customer_referrals (referred_person_id) where referred_person_id is not null;
create index if not exists customer_referrals_advocate_idx on customer_referrals (advocate_person_id) where advocate_person_id is not null;
create index if not exists customer_referrals_program_idx on customer_referrals (program_id);
create index if not exists customer_referrals_handled_by_idx on customer_referrals (handled_by);
create index if not exists customer_referrals_ip_idx on customer_referrals (ip_hash, created_at desc);
alter table customer_referrals enable row level security;

-- Webhook outbox: sent by the 5-minute job (and right away when possible), one retry. Server-only.
create table if not exists referral_webhook_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  referral_id uuid references customer_referrals(id) on delete cascade,
  event text not null check (event in ('referral.submitted', 'referral.reward_earned', 'referral.test')),
  attempts int not null default 0,
  sent_at timestamptz,
  failed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
alter table referral_webhook_events add column if not exists claim_token uuid;
alter table referral_webhook_events add column if not exists available_at timestamptz not null default now();
create index if not exists referral_webhook_events_todo_idx on referral_webhook_events (created_at) where sent_at is null and failed_at is null;
create index if not exists referral_webhook_events_org_idx on referral_webhook_events (org_id);
create index if not exists referral_webhook_events_referral_idx on referral_webhook_events (referral_id);
alter table referral_webhook_events enable row level security;

-- People on a referral (the advocate, the friend once added) must belong to the referral's organization.
create or replace function customer_referrals_same_org() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.advocate_person_id is not null and not exists (select 1 from people p where p.id = new.advocate_person_id and p.org_id = new.org_id) then
    raise exception 'That person belongs to another organization.' using errcode = 'P0001';
  end if;
  if new.referred_person_id is not null and not exists (select 1 from people p where p.id = new.referred_person_id and p.org_id = new.org_id) then
    raise exception 'That person belongs to another organization.' using errcode = 'P0001';
  end if;
  if new.program_id is not null and not exists (select 1 from referral_programs g where g.id = new.program_id and g.org_id = new.org_id) then
    raise exception 'That program belongs to another organization.' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists customer_referrals_same_org on customer_referrals;
create trigger customer_referrals_same_org before insert or update on customer_referrals for each row execute function customer_referrals_same_org();

create or replace function referral_advocates_same_org() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from people p where p.id = new.person_id and p.org_id = new.org_id) then
    raise exception 'That person belongs to another organization.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists referral_advocates_same_org on referral_advocates;
create trigger referral_advocates_same_org before insert or update on referral_advocates for each row execute function referral_advocates_same_org();

-- Automations can listen for a referral earning its reward.
alter table automation_events drop constraint if exists automation_events_kind_check;
alter table automation_events add constraint automation_events_kind_check
  check (kind in ('form_submitted', 'person_added', 'person_exited', 'check_in', 'referral_converted'));

-- First visit → reward earned: when a visit is logged for someone who came in through an accepted
-- referral (and the program counts the first visit), the reward is earned. Works for every way a
-- visit is logged (the form, the command box, the kiosk). Queues automations and the webhook.
create or replace function check_ins_referral_reward() returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  if new.deleted_at is not null or new.org_id is null then return null; end if;
  for r in
    update customer_referrals c set status = 'reward_earned', reward_earned_at = now()
      from referral_programs g
     where c.referred_person_id = new.person_id and c.org_id = new.org_id and c.status = 'accepted'
       and g.id = c.program_id and g.milestone_type = 'first_visit'
    returning c.id, c.org_id, c.handled_by, c.referred_person_id, g.webhook_url
  loop
    perform queue_automation_event('referral_converted', coalesce(r.handled_by, new.user_id), r.org_id, r.referred_person_id, r.id);
    if r.webhook_url is not null then
      insert into referral_webhook_events (org_id, referral_id, event) values (r.org_id, r.id, 'referral.reward_earned');
    end if;
  end loop;
  return null;
end $$;
drop trigger if exists check_ins_referral_reward on check_ins;
create trigger check_ins_referral_reward after insert on check_ins for each row execute function check_ins_referral_reward();

-- Activity log: program edits (field names only, never the secret), advocate links, referral changes.
drop trigger if exists referral_programs_audit on referral_programs;
create trigger referral_programs_audit after insert or update on referral_programs for each row execute function audit_client_change();
drop trigger if exists referral_advocates_audit on referral_advocates;
create trigger referral_advocates_audit after insert or delete on referral_advocates for each row execute function audit_client_change();
drop trigger if exists customer_referrals_audit on customer_referrals;
create trigger customer_referrals_audit after update on customer_referrals for each row execute function audit_client_change();

do $$
begin
  -- Programs hold the webhook secret and API key hash: server-only, no API policy at all.
  -- Referrals and advocate links: readable through the API only by the organization's Admins and Managers.
  if not exists (select 1 from pg_policies where tablename = 'customer_referrals' and policyname = 'managers read') then
    create policy "managers read" on customer_referrals for select to authenticated using (app_private.app_org_manager(org_id));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'referral_advocates' and policyname = 'org read') then
    create policy "org read" on referral_advocates for select to authenticated using (app_private.app_org_viewer(org_id));
  end if;
exception when undefined_function or invalid_schema_name or undefined_object then
  null;
end $$;

-- Apply the same MFA requirement to direct Data API access as to app requests.
-- A restrictive policy is ANDed with the table's existing access policies.
do $$
declare
  target record;
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') or to_regprocedure('auth.uid()') is null then
    return;
  end if;

  create or replace function app_private.session_passed_mfa() returns boolean
    language sql stable security definer set search_path = '' as $mfa$
      select exists (
        select 1 from public.users u where u.id = auth.uid()
          and (not u.mfa_enabled or nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal' = 'aal2')
      );
    $mfa$;
  revoke all on function app_private.session_passed_mfa() from public;
  grant execute on function app_private.session_passed_mfa() to authenticated;

  drop policy if exists "owner" on list_items;
  create policy "owner" on list_items for all to authenticated
    using (user_id = (select auth.uid()))
    with check (
      user_id = (select auth.uid())
      and exists (select 1 from lists l where l.id = list_id and l.user_id = (select auth.uid()) and l.deleted_at is null)
      and (person_id is null or exists (select 1 from people p where p.id = person_id and p.deleted_at is null))
    );

  for target in
    select distinct tablename from pg_policies
     where schemaname = 'public' and ('authenticated' = any(roles) or 'public' = any(roles))
  loop
    execute format('drop policy if exists "require mfa" on public.%I', target.tablename);
    execute format(
      'create policy "require mfa" on public.%I as restrictive for all to authenticated
       using ((select app_private.session_passed_mfa())) with check ((select app_private.session_passed_mfa()))',
      target.tablename
    );
  end loop;
end $$;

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

-- Dec 1, 2026: events without an end time (stored as one hour, shown as start only) and a share link for texting.
alter table public.calendar_invites add column if not exists open_ended boolean not null default false;
alter table public.calendar_invites add column if not exists share_token text;
create unique index if not exists calendar_invites_share_token_idx on public.calendar_invites (share_token) where share_token is not null;

-- "Did it happen?" (lib/actions/day.ts): one answer per appointment and person, so we only ask once. Server-only.
create table if not exists appointment_outcomes (
  user_id uuid not null references users(id) on delete cascade,
  source text not null check (source in ('booking', 'invite')),
  source_id uuid not null,
  person_id uuid not null,
  outcome text not null check (outcome in ('happened', 'no_show', 'dismissed')),
  check_in_id uuid,
  created_at timestamptz not null default now(),
  primary key (source, source_id, person_id)
);
alter table appointment_outcomes enable row level security;
-- Dec 1, 2026: finished appointments are logged as visits automatically (lib/actions/day.ts autoLogAppointments).
alter table appointment_outcomes add column if not exists auto_logged boolean not null default false;

-- Client letters (lib/export/client-letter.ts): each person's goal in one line, and each staff member's
-- job title for the letter's signature (remembered after the first letter).
alter table people add column if not exists goal text check (length(goal) <= 200);
alter table users add column if not exists job_title text check (length(job_title) <= 80);

-- Dec 2, 2026 (Supabase security scan): our database functions are run by triggers and the server only, never
-- through Supabase's public API. Take away the API roles' right to call them directly.
do $$
declare f text;
begin
  foreach f in array array['org_trial_limited(uuid)', 'people_trial_cap()', 'form_submissions_trial_cap()',
    'person_programs_same_org()', 'check_ins_program()', 'people_leave_programs()', 'customer_referrals_same_org()',
    'referral_advocates_same_org()', 'check_ins_referral_reward()'] loop
    if to_regprocedure(f) is null then continue; end if;
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
`;
