/** Run against an empty disposable Postgres database. Calendar policies require no Auth stub. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ICAL from "ical.js";
import { query, queryOne, transaction } from "@/lib/db/client";
import { SCHEMA_SQL } from "@/lib/db/schema";
import { calendarInviteEmail } from "@/lib/calendar-invite-email";
import {
  allowCalendarRsvp, calendarBusyIntervals, calendarInviteDetail, calendarInvitesFor, cancelCalendarInvite,
  inviteeDirectory, inviteShareToken, inviteWallTime, publicCalendarInvite, respondToInvite, saveCalendarInvite, saveGuestCalendarCopy,
  sharedCalendarInvite, validRsvpToken,
} from "@/lib/calendar-invites";
import { makeCalendarInviteIcs, makeEventDownloadIcs } from "@/lib/ics-invite";
import { USAGE_LIMITS } from "@/lib/usage";
import { openBookingSlots, type BookingPage } from "@/lib/booking";
import { memberBusyMonth } from "@/lib/team-calendar";
import { dayKey } from "@/lib/tz";

async function main() {
  const migration = readFileSync("db/migrations/20261130_calendar_invites.sql", "utf8");
  assert.ok(SCHEMA_SQL.includes(migration), "the standalone Neon migration matches runtime schema");
  await query("select 1");
  await transaction(async (sql) => { await sql(migration); });
  const users = await query<{ id: string }>(
    "insert into users (email,name) values ('organizer@example.com','Organizer'), ('friend@example.com','Teammate'), ('outsider@example.com','Other') returning id",
  );
  const [organizer, teammate, outsider] = users.map((user) => user.id);
  const [{ id: org }] = await query<{ id: string }>("insert into organizations (name) values ('Invite test') returning id");
  await query("insert into memberships (org_id,user_id,role) values ($1,$2,'admin'),($1,$3,'case_manager'),($1,$4,'supervisor')",
    [org, organizer, teammate, outsider]);
  const [guest, sibling] = await query<{ id: string }>(
    `insert into people (user_id, display_name, first_name, email) values
     ($1,'Private Guest','Private','invitee@example.com'),($1,'Sibling Guest','Sibling','sibling@example.com') returning id`, [organizer],
  );
  await query("insert into tasks (user_id, title) values ($1,'Private task title')", [organizer]);
  const start = new Date(Date.now() + 6 * 86_400_000);
  start.setUTCHours(12, 0, 0, 0);
  const end = new Date(start.getTime() + 3_600_000);
  const rangeStart = new Date(start.getTime() - 86_400_000);
  const rangeEnd = new Date(end.getTime() + 86_400_000);
  const input = {
    title: "Confidential planning", description: "Private agenda", location: "Private room", timezone: "America/Los_Angeles",
    startsAt: start.toISOString(), endsAt: end.toISOString(), internalIds: [teammate], personIds: [guest.id, sibling.id],
  };
  const created = await saveCalendarInvite(organizer, input);
  const id = created.event.id;
  assert.equal(created.event.sequence, 0);
  assert.equal(created.guests.length, 2);
  assert.equal(new Set(created.guests.map((row) => row.token)).size, 2);
  assert.equal((await calendarInviteDetail(organizer, id))?.roster.length, 3);
  assert.equal((await calendarInviteDetail(teammate, id))?.rsvp, "pending");
  assert.deepEqual((await calendarInviteDetail(teammate, id))?.roster, []);
  assert.equal(await calendarInviteDetail(outsider, id), null, "same-org staff aren't participants");
  assert.deepEqual(await calendarInvitesFor(outsider, rangeStart, rangeEnd), []);
  await assert.rejects(transaction(async (sql) => {
    await sql("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: organizer })]);
    await sql("set local role surfdesk_calendar");
    await sql("select rsvp_token from calendar_invite_attendees where invite_id=$1", [id]);
  }), /permission denied/);
  await assert.rejects(transaction(async (sql) => {
    await sql("set local role surfdesk_calendar");
    await sql("select title from tasks");
  }), /permission denied/);
  console.log("PASS Neon RLS, organizer and attendee isolation, and private tasks/tokens");

  const booking: BookingPage = {
    userId: teammate, code: "fixture", enabled: true, title: "Fixture", hours: { [start.getUTCDay()]: [["11:00", "14:00"]] },
    slotMinutes: 30, tz: "UTC", location: "", maxPerDay: null, ownerName: "Teammate",
  };
  const canBook = async () => (await openBookingSlots(booking)).some((slot) => slot.getTime() === start.getTime());
  assert.equal(await canBook(), true);
  assert.equal(await respondToInvite({ userId: outsider, inviteId: id }, "accepted"), false);
  assert.equal(await respondToInvite({ userId: teammate, inviteId: id }, "tentative"), true);
  assert.deepEqual(await calendarBusyIntervals(teammate, rangeStart, rangeEnd), []);
  assert.equal(await respondToInvite({ userId: teammate, inviteId: id }, "accepted"), true);
  assert.equal((await calendarBusyIntervals(teammate, rangeStart, rangeEnd)).length, 1);
  assert.equal(await canBook(), false, "accepted invites block the actual booking slot");
  const team = await memberBusyMonth(org, teammate, dayKey(start, "UTC"), "UTC");
  const busy = team.items.filter((item) => item.kind === "invite");
  assert.equal(busy.length, 1);
  assert.equal(busy[0].title, "Busy");
  assert.equal(busy[0].href, undefined);
  assert.equal((await calendarInvitesFor(teammate, rangeStart, rangeEnd))[0]?.rsvp, "accepted");
  assert.equal(await respondToInvite({ userId: teammate, inviteId: id }, "declined"), true);
  assert.deepEqual(await calendarBusyIntervals(teammate, rangeStart, rangeEnd), []);
  assert.deepEqual(await calendarInvitesFor(teammate, rangeStart, rangeEnd), []);
  assert.equal(await canBook(), true, "declining restores the booking slot");
  console.log("PASS internal RSVP transitions and availability");

  const firstGuest = created.guests.find((row) => row.email === "invitee@example.com")!;
  const publicEvent = await publicCalendarInvite(firstGuest.token);
  assert.equal(publicEvent?.title, input.title);
  assert.deepEqual(Object.keys(publicEvent ?? {}).sort(),
    ["description","endsAt","location","openEnded","rsvp","startsAt","status","timezone","title"]);
  assert.equal(await publicCalendarInvite("not-a-token"), null);
  assert.equal(await respondToInvite({ token: firstGuest.token }, "accepted"), true);
  assert.equal(await respondToInvite({ token: firstGuest.token }, "accepted"), true);
  assert.equal((await publicCalendarInvite(firstGuest.token))?.rsvp, "accepted");
  assert.equal((await queryOne<{ n: number }>("select count(*)::int as n from activity where type='calendar_rsvp' and person_id=$1", [guest.id]))?.n, 1);
  const copy = await saveGuestCalendarCopy(outsider, firstGuest.token);
  assert.ok(copy);
  assert.equal(await saveGuestCalendarCopy(outsider, firstGuest.token), copy);
  assert.equal(await calendarInviteDetail(teammate, copy!), null);
  console.log("PASS public RSVP privacy, organizer activity and idempotent private save");

  const changed = await Promise.allSettled([
    saveCalendarInvite(organizer, { ...input, title: "Updated one", inviteId: id, expectedSequence: 0 }),
    saveCalendarInvite(organizer, { ...input, title: "Updated two", inviteId: id, expectedSequence: 0 }),
  ]);
  assert.equal(changed.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await calendarInviteDetail(organizer, id))?.event.sequence, 1);
  const updated = await saveCalendarInvite(organizer, {
    ...input, startsAt: new Date(start.getTime() + 900_000).toISOString(), inviteId: id, expectedSequence: 1, personIds: [guest.id],
  });
  assert.equal(updated.event.sequence, 2);
  assert.equal((await calendarInviteDetail(teammate, id))?.rsvp, "pending");
  assert.equal((await publicCalendarInvite(created.guests.find((row) => row.email === "sibling@example.com")!.token))?.status, "cancelled");
  const cancelled = await cancelCalendarInvite(organizer, id, 2);
  assert.equal(cancelled.event.sequence, 3);
  assert.equal((await publicCalendarInvite(firstGuest.token))?.status, "cancelled");
  assert.equal(await respondToInvite({ token: firstGuest.token }, "declined"), false);
  console.log("PASS serialized edits, sequence, attendee removal and cancellation");

  const offlineDate = { ...created.event, startsAt: "2027-03-14T17:00:00.000Z", endsAt: "2027-03-14T18:00:00.000Z" };
  const ics = makeCalendarInviteIcs(offlineDate, "organizer@example.com", firstGuest.email, "REQUEST");
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(ics.includes("DTSTART;TZID=America/Los_Angeles:20270314T100000\r\n"));
  const parsed = new ICAL.Component(ICAL.parse(ics));
  const event = parsed.getFirstSubcomponent("vevent")!;
  assert.equal(parsed.getFirstPropertyValue("method"), "REQUEST");
  assert.equal(event.getFirstPropertyValue("uid"), `${id}@thesurfdesk.app`);
  assert.equal(event.getAllProperties("attendee").length, 1);
  assert.equal(event.getFirstProperty("attendee")?.getParameter("rsvp"), "TRUE");
  assert.ok(event.getFirstSubcomponent("valarm"));
  assert.doesNotMatch(ics, /Confidential planning|Private agenda|Private room|sibling@example.com/);
  const message = calendarInviteEmail(created, firstGuest);
  assert.equal(message.replyTo, "organizer@example.com");
  assert.equal(message.attachments[0].contentType, "text/calendar; method=REQUEST");
  assert.match(message.text, /signup\?ref=calendar_invite/);
  assert.doesNotMatch(message.text + message.html, /Confidential planning|sibling@example.com/);
  assert.match(makeCalendarInviteIcs(cancelled.event, "organizer@example.com", firstGuest.email, "CANCEL"), /METHOD:CANCEL\r\n[\s\S]*SEQUENCE:3\r\n/);
  assert.equal(inviteWallTime("2027-03-14T02:15", "America/Los_Angeles"), null);
  assert.equal(inviteWallTime("2027-11-07T01:30", "America/Los_Angeles"), "2027-11-07T08:30:00.000Z");
  console.log("PASS RFC 5545 request/cancel, attachment privacy, attribution and DST");

  // Dec 1, 2026: no end time, guests typed as an email address, share link and calendar download.
  await query("delete from usage_counters where user_id=$1 and kind='calendar_invite'", [organizer]);
  const hangoutInput = {
    title: "Hang out", description: null, location: "Park; north gate", timezone: "America/Los_Angeles",
    startsAt: start.toISOString(), endsAt: end.toISOString(), openEnded: true, internalIds: [], personIds: [guest.id],
    guestEmails: ["Friend@Example.com", "invitee@example.com"],
  };
  const hangout = await saveCalendarInvite(organizer, hangoutInput);
  assert.equal(hangout.event.openEnded, true);
  assert.equal(hangout.guests.length, 2, "a typed email that matches an invited contact isn't added twice");
  const hangoutRoster = (await calendarInviteDetail(organizer, hangout.event.id))!.roster;
  assert.deepEqual(hangoutRoster.map((row) => row.email).sort(), ["friend@example.com", null]);
  await assert.rejects(saveCalendarInvite(organizer, { ...hangoutInput, guestEmails: ["not-an-email"] }), /email/);
  const shareToken = await inviteShareToken(organizer, hangout.event.id);
  assert.ok(shareToken && validRsvpToken(shareToken));
  assert.equal(await inviteShareToken(organizer, hangout.event.id), shareToken, "the share link stays the same");
  assert.equal(await inviteShareToken(teammate, hangout.event.id), null, "only the organizer can share");
  const shared = await sharedCalendarInvite(shareToken!);
  assert.equal(shared?.title, "Hang out");
  assert.equal(shared?.openEnded, true);
  assert.ok(!("rsvp" in (shared ?? {})), "the share page never sees attendees");
  const download = makeEventDownloadIcs(shared!);
  assert.match(download, /METHOD:PUBLISH/);
  assert.match(download, /SUMMARY:Hang out/);
  assert.match(download, /LOCATION:Park\\; north gate/);
  assert.doesNotMatch(download, /ATTENDEE|ORGANIZER|invitee@example.com|friend@example.com/);
  const downloaded = new ICAL.Event(new ICAL.Component(ICAL.parse(download)).getFirstSubcomponent("vevent")!);
  assert.equal(downloaded.summary, "Hang out");
  assert.equal(downloaded.location, "Park; north gate");
  assert.equal(downloaded.startDate.toJSDate().getTime(), start.getTime());
  const edited = await saveCalendarInvite(organizer, {
    ...hangoutInput, inviteId: hangout.event.id, expectedSequence: 0, openEnded: false, guestEmails: ["friend@example.com"],
  });
  assert.equal(edited.guests.filter((row) => row.cancelled).length, 0, "editing keeps typed guests");
  assert.equal(edited.event.openEnded, false);
  await cancelCalendarInvite(organizer, hangout.event.id, 1);
  assert.equal((await sharedCalendarInvite(shareToken!))?.status, "cancelled");
  assert.equal(await inviteShareToken(organizer, hangout.event.id), null, "a cancelled invitation can't be shared");
  console.log("PASS no end time, typed guests, share link and calendar download");

  // Voice invitations look people up here: teammates (with their email) and contacts with an email.
  const directory = await inviteeDirectory(organizer);
  assert.ok(directory.some((d) => d.type === "internal_user" && d.id === teammate && d.email === "friend@example.com"));
  assert.ok(directory.some((d) => d.type === "external_person" && d.id === guest.id && d.email === "invitee@example.com"));
  assert.ok(!directory.some((d) => d.id === organizer), "never yourself");
  console.log("PASS invitee directory for spoken invitations");

  await query("delete from usage_counters where user_id=$1 and kind='calendar_invite'", [organizer]);
  await query(
    `insert into usage_counters (user_id,kind,hour,count) values
     ($1,'calendar_invite',date_trunc('hour',now()) - interval '1 hour',$2)`,
    [organizer, USAGE_LIMITS.calendar_invite.perDay - 2],
  );
  const concurrent = await Promise.allSettled([saveCalendarInvite(organizer, input), saveCalendarInvite(organizer, input)]);
  assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 0);
  const requests = await Promise.all(Array.from({ length: 95 }, () => allowCalendarRsvp("fixture-network")));
  assert.equal(requests.filter(Boolean).length, 90);
  console.log("PASS daily delivery quota and atomic public RSVP rate limit");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
