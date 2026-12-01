import { createHash, randomBytes } from "node:crypto";
import { query, queryOne, transaction } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";
import { isValidTimeZone, zoneOffsetMs } from "@/lib/tz";
import { isUuid } from "@/lib/ids";
import { reserveCalendarInviteQuota } from "@/lib/usage";
import { MAX_CALENDAR_ATTENDEES, type InviteCandidate, type InviteEvent, type InviteFields, type OrganizerAttendee, type RsvpChoice, type RsvpStatus } from "./calendar-invite-types";

type Sql = Parameters<Parameters<typeof transaction>[0]>[0];
async function rows<T>(sql: Sql, text: string, params: unknown[] = []): Promise<T[]> {
  return (await sql(text, params) as { rows: T[] }).rows;
}

type EventRow = {
  id: string; organizer_user_id: string; title: string; description: string | null; location: string | null;
  starts_at: Date; ends_at: Date; timezone: string; sequence: number; status: InviteEvent["status"]; open_ended: boolean;
};
type Attendee = {
  id: string; attendee_type: InviteCandidate["type"]; user_id: string | null; person_id: string | null;
  guest_name: string | null; guest_email: string | null; rsvp_token: string | null; rsvp_status: RsvpStatus;
  removed_at: Date | null;
};
type CandidateRow = { id: string; name: string; type: InviteCandidate["type"]; email: string | null };
type Organizer = { email: string; org_id: string | null };

const eventFields = "i.id, i.organizer_user_id, i.title, i.description, i.location, i.starts_at, i.ends_at, i.timezone, i.sequence, i.status, i.open_ended";
const attendeeFields = "id, attendee_type, user_id, person_id, guest_name, guest_email, rsvp_status, removed_at";

function toEvent(row: EventRow): InviteEvent {
  return {
    id: row.id, organizerId: row.organizer_user_id, title: row.title, description: row.description, location: row.location,
    startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString(), timezone: row.timezone,
    sequence: row.sequence, status: row.status, openEnded: row.open_ended,
  };
}

export class CalendarInviteError extends Error {}

export function inviteWallTime(value: string, timezone: string): string | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) || !isValidTimeZone(timezone)) return null;
  const guess = new Date(value + ":00Z");
  if (!Number.isFinite(guess.getTime()) || guess.toISOString().slice(0, 16) !== value) return null;
  const time = guess.getTime();
  const offsets = new Set([-86_400_000, 0, 86_400_000].map((delta) => zoneOffsetMs(new Date(time + delta), timezone)));
  const matches = [...offsets].map((offset) => time - offset).filter((instant) => (
    new Date(instant + zoneOffsetMs(new Date(instant), timezone)).toISOString().slice(0, 16) === value
  ));
  return matches.length ? new Date(Math.min(...matches)).toISOString() : null;
}

async function calendarRead<T>(userId: string, run: (sql: Sql) => Promise<T>): Promise<T> {
  return transaction(async (sql) => {
    await sql("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId })]);
    await sql("set local role surfdesk_calendar");
    return run(sql);
  });
}

export async function calendarInvitesFor(userId: string, from: Date, to: Date): Promise<(InviteEvent & { rsvp: RsvpStatus | null })[]> {
  return calendarRead(userId, async (sql) => {
    const events = await rows<EventRow & { rsvp_status: RsvpStatus | null }>(sql,
      `select ${eventFields}, a.rsvp_status
         from calendar_invites i left join calendar_invite_attendees a
           on a.invite_id = i.id and a.user_id = $1 and a.removed_at is null
        where i.ends_at > $2 and i.starts_at < $3
          and (i.status = 'active' or i.organizer_user_id = $1)
          and (i.organizer_user_id = $1 or a.rsvp_status <> 'declined')
        order by i.starts_at limit 1000`, [userId, from, to]);
    return events.map((row) => ({ ...toEvent(row), rsvp: row.rsvp_status }));
  });
}

export async function calendarInviteDetail(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const result = await calendarRead(userId, async (sql) => {
    const [entry] = await rows<EventRow>(sql, `select ${eventFields} from calendar_invites i where i.id = $1`, [id]);
    if (!entry) return null;
    const attendees = await rows<Attendee>(sql,
      `select ${attendeeFields} from calendar_invite_attendees where invite_id = $1 and removed_at is null order by id`, [id]);
    return { event: toEvent(entry), attendees };
  });
  if (!result) return null;
  const { event, attendees } = result;
  const organizer = event.organizerId === userId;
  const ids = attendees.flatMap((attendee) => attendee.user_id ? [attendee.user_id] : []);
  const names = organizer && ids.length
    ? await query<{ id: string; name: string | null }>("select id, name from users where id = any($1::uuid[])", [ids])
    : [];
  const nameById = new Map(names.map((entry) => [entry.id, entry.name]));
  const roster: OrganizerAttendee[] = organizer ? attendees.map((attendee) => ({
    id: attendee.id, type: attendee.attendee_type, candidateId: attendee.user_id ?? attendee.person_id,
    email: attendee.attendee_type === "external_person" && !attendee.person_id ? attendee.guest_email : null,
    name: attendee.guest_name ?? (attendee.user_id ? nameById.get(attendee.user_id) : null) ?? "Teammate",
    rsvp: attendee.rsvp_status,
  })) : [];
  return { event, organizer, roster, rsvp: organizer ? null : attendees[0]?.rsvp_status ?? null };
}

const candidateSelect = `
  select u.id, coalesce(nullif(u.name, ''), u.email) as name, 'internal_user' as type, null::text as email
    from memberships own join memberships m on m.org_id = own.org_id and m.active
    join users u on u.id = m.user_id
   where own.user_id = $1 and own.active and u.id <> $1 and u.suspended_at is null
  union all
  select p.id, p.display_name as name, 'external_person' as type, lower(trim(p.email)) as email
    from people p where p.deleted_at is null and nullif(trim(p.email), '') is not null and ${mineOrOrg("$1", "p.")}`;

export async function calendarInviteCandidates(userId: string): Promise<InviteCandidate[]> {
  return (await query<CandidateRow>(`select * from (${candidateSelect}) candidates order by name, id`, [userId]))
    .filter((candidate) => candidate.type === "internal_user" || validGuestEmail(candidate.email))
    .map(({ id, name, type }) => ({ id, name, type }));
}

function validGuestEmail(email: string | null): email is string {
  return Boolean(email && email.length <= 254 && /^[^\s@<>:;,"\\]+@[^\s@<>:;,"\\]+\.[^\s@<>:;,"\\]+$/.test(email));
}

export type CalendarInviteInput = Omit<InviteFields, "openEnded"> & {
  /** No end time chosen (shown as the start time only). */
  openEnded?: boolean;
  internalIds: string[];
  personIds: string[];
  /** Guests typed as an email address, not saved as contacts. */
  guestEmails?: string[];
  inviteId?: string;
  expectedSequence?: number;
};
export type InviteDelivery = {
  event: InviteEvent;
  organizerEmail: string;
  guests: { email: string; token: string; cancelled: boolean }[];
  notices: { userId: string; title: string }[];
};

function validateInvite(input: CalendarInviteInput): void {
  const start = new Date(input.startsAt).getTime();
  const end = new Date(input.endsAt).getTime();
  if (!input.title.trim() || input.title.length > 160 || (input.description?.length ?? 0) > 3000 || (input.location?.length ?? 0) > 250) {
    throw new CalendarInviteError("Check the title, description and location.");
  }
  if (!isValidTimeZone(input.timezone) || !Number.isFinite(start) || !Number.isFinite(end)
      || end <= start || end - start > 31 * 86_400_000 || new Date(start).getUTCFullYear() < 1900 || new Date(end).getUTCFullYear() > 2200) {
    throw new CalendarInviteError("Choose a valid time range of up to 31 days.");
  }
  const ids = [...input.internalIds, ...input.personIds];
  const emails = input.guestEmails ?? [];
  if (ids.length + emails.length > MAX_CALENDAR_ATTENDEES || ids.some((id) => !isUuid(id))) {
    throw new CalendarInviteError(`Choose up to ${MAX_CALENDAR_ATTENDEES} attendees.`);
  }
  if (emails.some((email) => !validGuestEmail(email))) {
    throw new CalendarInviteError("Check the email addresses you typed.");
  }
}

function recipientKey(item: { user_id: string | null; guest_email: string | null }): string {
  return item.user_id ? `user:${item.user_id}` : `email:${item.guest_email?.toLowerCase()}`;
}

async function lockEvent(sql: Sql, inviteId: string, userId: string, sequence: number | undefined): Promise<EventRow> {
  const [event] = await rows<EventRow>(sql,
    `select ${eventFields} from calendar_invites i where id = $1 and organizer_user_id = $2 for update`, [inviteId, userId]);
  if (!event || event.status !== "active") throw new CalendarInviteError("This invitation is no longer available.");
  if (sequence !== event.sequence) throw new CalendarInviteError("This invitation changed. Reopen it before editing.");
  return event;
}

async function recordInviteNotices(sql: Sql, eventId: string, push: InviteDelivery["notices"]): Promise<void> {
  if (!push.length) return;
  await sql(
    `insert into notifications (user_id, type, title, href, payload)
     select n.user_id, 'calendar_invite', n.title, $1, jsonb_build_object('inviteId', $2::uuid)
       from jsonb_to_recordset($3::jsonb) as n(user_id uuid, title text)`,
    [`/calendar/invites/${eventId}`, eventId, JSON.stringify(push.map((n) => ({ user_id: n.userId, title: n.title })))],
  );
}

async function requireInviteQuota(sql: Sql, userId: string, recipients: number): Promise<void> {
  if (!(await reserveCalendarInviteQuota(sql, userId, recipients))) {
    throw new CalendarInviteError("You've reached your calendar invite sending limit. Try again later.");
  }
}

export async function saveCalendarInvite(userId: string, input: CalendarInviteInput): Promise<InviteDelivery> {
  validateInvite(input);
  return transaction(async (sql) => {
    const previous = input.inviteId ? await lockEvent(sql, input.inviteId, userId, input.expectedSequence) : null;
    const [organizer] = await rows<Organizer>(sql,
      `select u.email, (select m.org_id from memberships m where m.user_id = u.id and m.active limit 1) as org_id
         from users u where u.id = $1`, [userId]);
    if (!organizer) throw new CalendarInviteError("Couldn't find your account.");
    const [candidates, existing] = await Promise.all([
      rows<CandidateRow>(sql,
        `select * from (${candidateSelect}) candidates
          where (type = 'internal_user' and id = any($2::uuid[])) or (type = 'external_person' and id = any($3::uuid[]))`,
        [userId, input.internalIds, input.personIds]),
      previous ? rows<Attendee>(sql,
        `select ${attendeeFields}, rsvp_token from calendar_invite_attendees where invite_id = $1`, [previous.id]) : [],
    ]);
    if (candidates.length !== new Set(input.internalIds).size + new Set(input.personIds).size
        || candidates.some((c) => c.type === "external_person" && !validGuestEmail(c.email))) {
      throw new CalendarInviteError("One or more attendees are unavailable or have no valid email address.");
    }

    const byRecipient = new Map(existing.map((item) => [recipientKey(item), item]));
    const desired = new Map<string, {
      old?: Attendee; attendee_type: Attendee["attendee_type"]; user_id: string | null; person_id: string | null;
      guest_name: string | null; guest_email: string | null; rsvp_token: string | null;
    }>();
    for (const c of candidates) {
      const contact = c.type === "external_person";
      const fields = { attendee_type: c.type, user_id: contact ? null : c.id, person_id: contact ? c.id : null,
        guest_name: contact ? c.name : null, guest_email: c.email };
      const key = recipientKey(fields);
      if (desired.has(key)) throw new CalendarInviteError("Choose only one contact per email address.");
      const old = byRecipient.get(key);
      desired.set(key, { ...fields, old, rsvp_token: contact ? old?.rsvp_token ?? randomBytes(32).toString("base64url") : null });
    }
    for (const raw of input.guestEmails ?? []) {
      const email = raw.trim().toLowerCase();
      const fields = { attendee_type: "external_person" as const, user_id: null, person_id: null, guest_name: email, guest_email: email };
      const key = recipientKey(fields);
      if (desired.has(key)) continue; // already invited as a contact with this email
      const old = byRecipient.get(key);
      desired.set(key, { ...fields, old, rsvp_token: old?.rsvp_token ?? randomBytes(32).toString("base64url") });
    }
    const removed = existing.filter((item) => !item.removed_at && !desired.has(recipientKey(item)));
    await requireInviteQuota(sql, userId, desired.size + removed.length);
    await lockCalendarAvailability(sql, userId);

    const values = [input.title.trim(), input.description, input.location, input.startsAt, input.endsAt, input.timezone, Boolean(input.openEnded)];
    const [row] = previous
      ? await rows<EventRow>(sql,
        `update calendar_invites i set title=$1, description=$2, location=$3, starts_at=$4, ends_at=$5, timezone=$6, open_ended=$7,
           sequence=sequence+1, updated_at=now() where id=$8 returning ${eventFields}`, [...values, previous.id])
      : await rows<EventRow>(sql,
        `insert into calendar_invites as i (title, description, location, starts_at, ends_at, timezone, open_ended, organizer_user_id, org_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning ${eventFields}`, [...values, userId, organizer.org_id]);

    const moved = previous && (previous.starts_at.getTime() !== row.starts_at.getTime() || previous.ends_at.getTime() !== row.ends_at.getTime());
    const updated = [...desired.values()].flatMap(({ old, person_id, guest_name }) => old ? [{ id: old.id, person_id, guest_name }] : []);
    if (updated.length) {
      await sql(
        `update calendar_invite_attendees a set person_id=d.person_id, guest_name=d.guest_name, removed_at=null,
            rsvp_status=case when $2 or a.removed_at is not null then 'pending' else a.rsvp_status end,
            responded_at=case when $2 or a.removed_at is not null then null else a.responded_at end
         from jsonb_to_recordset($1::jsonb) as d(id uuid, person_id uuid, guest_name text) where a.id=d.id`,
        [JSON.stringify(updated), Boolean(moved)]);
    }
    const added = [...desired.values()].filter((item) => !item.old);
    if (added.length) {
      await sql(
        `insert into calendar_invite_attendees (invite_id, attendee_type, user_id, person_id, guest_name, guest_email, rsvp_token)
         select $1, d.attendee_type, d.user_id, d.person_id, d.guest_name, d.guest_email, d.rsvp_token
         from jsonb_to_recordset($2::jsonb) as d(attendee_type text, user_id uuid, person_id uuid, guest_name text, guest_email text, rsvp_token text)`,
        [row.id, JSON.stringify(added)]);
    }
    if (removed.length) {
      await sql("update calendar_invite_attendees set removed_at=now() where id=any($1::uuid[])", [removed.map((a) => a.id)]);
    }
    const delivery: InviteDelivery = { event: toEvent(row), organizerEmail: organizer.email, guests: [], notices: [] };
    for (const a of desired.values()) {
      if (a.user_id) delivery.notices.push({ userId: a.user_id, title: a.old && !a.old.removed_at ? "Calendar invitation updated" : "New calendar invitation" });
      if (a.guest_email && a.rsvp_token) delivery.guests.push({ email: a.guest_email, token: a.rsvp_token, cancelled: false });
    }
    for (const a of removed) addCancellation(delivery, a);
    await recordInviteNotices(sql, row.id, delivery.notices);
    return delivery;
  });
}

function addCancellation(delivery: InviteDelivery, attendee: Attendee): void {
  if (attendee.user_id) delivery.notices.push({ userId: attendee.user_id, title: "Calendar invitation cancelled" });
  if (attendee.guest_email && attendee.rsvp_token) {
    delivery.guests.push({ email: attendee.guest_email, token: attendee.rsvp_token, cancelled: true });
  }
}

export async function cancelCalendarInvite(userId: string, id: string, expectedSequence: number): Promise<InviteDelivery> {
  return transaction(async (sql) => {
    await lockEvent(sql, id, userId, expectedSequence);
    const attendees = await rows<Attendee>(sql, `select ${attendeeFields}, rsvp_token from calendar_invite_attendees
      where invite_id=$1 and removed_at is null`, [id]);
    await requireInviteQuota(sql, userId, attendees.length);
    const [org] = await rows<{ email: string }>(sql, "select email from users where id=$1", [userId]);
    const [row] = await rows<EventRow>(sql,
      `update calendar_invites i set status='cancelled', sequence=sequence+1, updated_at=now() where id=$1 returning ${eventFields}`, [id]);
    const delivery: InviteDelivery = { event: toEvent(row), organizerEmail: org.email, guests: [], notices: [] };
    for (const attendee of attendees) addCancellation(delivery, attendee);
    await recordInviteNotices(sql, id, delivery.notices);
    return delivery;
  });
}

export function validRsvpToken(token: string): boolean {
  return /^[\w-]{43}$/.test(token);
}

/** Consume a bounded public-request bucket before resolving a token. */
export async function allowCalendarRsvp(network: string): Promise<boolean> {
  const hash = createHash("sha256").update(`calendar-rsvp:${process.env.CRON_SECRET ?? ""}:${network}`).digest("hex");
  const result = await queryOne(
    `insert into calendar_rsvp_limits (network_hash, hour, count) values ($1, date_trunc('hour', now()), 1)
     on conflict (network_hash, hour) do update set count = calendar_rsvp_limits.count+1
       where calendar_rsvp_limits.count < 90 returning count`, [hash]);
  if (Math.random() < .01) await query("delete from calendar_rsvp_limits where hour < now() - interval '2 days'").catch(() => undefined);
  return result !== null;
}

export type PublicCalendarInvite = InviteFields & { status: InviteEvent["status"]; rsvp: RsvpStatus };
export async function publicCalendarInvite(token: string): Promise<PublicCalendarInvite | null> {
  if (!validRsvpToken(token)) return null;
  const row = await queryOne<Pick<EventRow, "title" | "description" | "location" | "starts_at" | "ends_at" | "timezone" | "status" | "open_ended">
    & { rsvp_status: RsvpStatus; removed_at: Date | null }>(
    `select i.title, i.description, i.location, i.starts_at, i.ends_at, i.timezone, i.status, i.open_ended, a.rsvp_status, a.removed_at
       from calendar_invite_attendees a join calendar_invites i on i.id=a.invite_id
      where a.rsvp_token=$1 and a.attendee_type='external_person'`, [token]);
  if (!row) return null;
  const cancelled = row.status === "cancelled" || row.removed_at !== null;
  return {
    title: cancelled ? "Calendar invitation cancelled" : row.title,
    description: cancelled ? null : row.description, location: cancelled ? null : row.location,
    startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString(), timezone: row.timezone, openEnded: row.open_ended,
    status: cancelled ? "cancelled" : "active", rsvp: row.rsvp_status,
  };
}

/** A guest's "Add to Apple or Outlook calendar" file: the event plus its id and version, nothing about other guests. */
export async function guestInviteDownload(token: string): Promise<SharedCalendarInvite | null> {
  if (!validRsvpToken(token)) return null;
  const row = await queryOne<Omit<EventRow, "organizer_user_id"> & { removed_at: Date | null }>(
    `select i.id, i.title, i.description, i.location, i.starts_at, i.ends_at, i.timezone, i.sequence, i.status, i.open_ended, a.removed_at
       from calendar_invite_attendees a join calendar_invites i on i.id=a.invite_id
      where a.rsvp_token=$1 and a.attendee_type='external_person'`, [token]);
  if (!row || row.removed_at) return null;
  return {
    id: row.id, sequence: row.sequence, title: row.title, description: row.description, location: row.location,
    startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString(), timezone: row.timezone, openEnded: row.open_ended,
    status: row.status,
  };
}

export async function respondToInvite(
  identity: { userId: string; inviteId: string } | { token: string },
  response: RsvpChoice,
): Promise<boolean> {
  const internal = "userId" in identity;
  const match = internal ? "a.user_id=$1 and a.invite_id=$2 and a.attendee_type='internal_user'" : "a.rsvp_token=$1 and a.attendee_type='external_person'";
  if (!internal && !validRsvpToken(identity.token)) return false;
  return transaction(async (sql) => {
    const [event] = await rows<{ id: string; organizer_user_id: string }>(sql,
      `select i.id, i.organizer_user_id from calendar_invites i
       where i.status='active' and i.ends_at>now() and exists (
         select 1 from calendar_invite_attendees a where a.invite_id=i.id and a.removed_at is null and ${match}
       ) for update`, internal ? [identity.userId, identity.inviteId] : [identity.token]);
    if (!event) return false;
    if (internal && response === "accepted") await lockCalendarAvailability(sql, identity.userId);
    const [attendee] = await rows<{ person_id: string | null }>(sql,
      `update calendar_invite_attendees a set rsvp_status=$3, responded_at=now()
        where a.invite_id=$2 and a.removed_at is null and a.rsvp_status<>$3
          and ${internal ? "a.user_id=$1" : "a.rsvp_token=$1"}
        returning person_id`, [internal ? identity.userId : identity.token, event.id, response]);
    if (!attendee) return true;
    const href = `/calendar/invites/${event.id}`;
    await sql("insert into notifications (user_id, type, title, href) values ($1,'calendar_rsvp','Calendar RSVP received',$2)",
      [event.organizer_user_id, href]);
    if (attendee.person_id) {
      await sql(`insert into activity (user_id, type, description, person_id)
        select $1, 'calendar_rsvp', $2, p.id from people p
         where p.id=$3 and p.deleted_at is null and ${mineOrOrg("$1", "p.")}`,
        [event.organizer_user_id, `Calendar invitation response: ${response === "tentative" ? "maybe" : response}.`, attendee.person_id]);
    }
    return true;
  });
}

/** Save a private snapshot. The token grants this event's details, never its attendee records. */
export async function saveGuestCalendarCopy(userId: string, token: string): Promise<string | null> {
  if (!validRsvpToken(token)) return null;
  const copy = await queryOne<{ id: string }>(
    `insert into calendar_invites (organizer_user_id,title,description,location,starts_at,ends_at,timezone,open_ended,saved_from_attendee_id)
     select $1,i.title,i.description,i.location,i.starts_at,i.ends_at,i.timezone,i.open_ended,a.id
       from calendar_invite_attendees a join calendar_invites i on i.id=a.invite_id
      where a.rsvp_token=$2 and a.attendee_type='external_person' and a.removed_at is null and i.status='active'
     on conflict (organizer_user_id,saved_from_attendee_id)
     do update set saved_from_attendee_id=excluded.saved_from_attendee_id returning id`, [userId, token]);
  return copy?.id ?? null;
}

/** Serialize public bookings with writes that create busy intervals. */
export async function lockCalendarAvailability(sql: Sql, userId: string): Promise<void> {
  await sql("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`calendar-availability:${userId}`]);
}

export function inviteBusyFilter(userParam: string): string {
  return `i.status='active' and (i.organizer_user_id=${userParam} or exists (
    select 1 from calendar_invite_attendees a where a.invite_id=i.id and a.user_id=${userParam}
      and a.rsvp_status='accepted' and a.removed_at is null
  ))`;
}

export function calendarBusyIntervals(userId: string, from: Date, to: Date) {
  return query<{ starts_at: Date; ends_at: Date }>(
    `select i.starts_at, i.ends_at from calendar_invites i where i.ends_at>$2 and i.starts_at<$3
      and ${inviteBusyFilter("$1")} order by i.starts_at`, [userId, from, to]);
}

/** The organizer's share link for an invitation (to send by text or any app), made on first use. */
export async function inviteShareToken(userId: string, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const row = await queryOne<{ share_token: string }>(
    `update calendar_invites set share_token = coalesce(share_token, $3)
      where id=$1 and organizer_user_id=$2 and status='active' and saved_from_attendee_id is null
      returning share_token`, [id, userId, randomBytes(32).toString("base64url")]);
  return row?.share_token ?? null;
}

export type SharedCalendarInvite = InviteFields & { id: string; sequence: number; status: InviteEvent["status"] };
/** What anyone with the share link sees: the event only, never who else is invited. */
export async function sharedCalendarInvite(token: string): Promise<SharedCalendarInvite | null> {
  if (!validRsvpToken(token)) return null;
  const row = await queryOne<Omit<EventRow, "organizer_user_id">>(
    `select i.id, i.title, i.description, i.location, i.starts_at, i.ends_at, i.timezone, i.sequence, i.status, i.open_ended
       from calendar_invites i where i.share_token=$1 and i.saved_from_attendee_id is null`, [token]);
  if (!row) return null;
  const cancelled = row.status === "cancelled";
  return {
    id: row.id, sequence: row.sequence, title: cancelled ? "Calendar invitation cancelled" : row.title,
    description: cancelled ? null : row.description, location: cancelled ? null : row.location,
    startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString(), timezone: row.timezone, openEnded: row.open_ended,
    status: row.status,
  };
}

/** Everyone the user can invite by name, with their email: teammates and contacts with a valid email. */
export async function inviteeDirectory(userId: string): Promise<{ id: string; type: InviteCandidate["type"]; name: string; email: string | null }[]> {
  const rows = await query<CandidateRow>(
    `select u.id, coalesce(nullif(u.name, ''), u.email) as name, 'internal_user' as type, lower(u.email) as email
       from memberships own join memberships m on m.org_id = own.org_id and m.active
       join users u on u.id = m.user_id
      where own.user_id = $1 and own.active and u.id <> $1 and u.suspended_at is null
     union all
     select p.id, p.display_name as name, 'external_person' as type, lower(trim(p.email)) as email
       from people p where p.deleted_at is null and nullif(trim(p.email), '') is not null and ${mineOrOrg("$1", "p.")}`,
    [userId]);
  return rows.filter((r) => r.type === "internal_user" || validGuestEmail(r.email));
}
