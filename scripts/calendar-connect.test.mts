import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  appleCalendarChoices,
  calendarDataIn,
  googleCalendarChoices,
  googleEventId,
  googleEventToOccurrence,
  hrefIn,
  isAppleCalDavUrl,
  mergeChoices,
  parseMultistatus,
  pushPlan,
  taskHash,
} from "../lib/calendar-connect-core.ts";
import { open, seal, secretBoxReady } from "../lib/secret-box.ts";

test("secrets are sealed and only open with the same key", () => {
  process.env.CALENDAR_TOKEN_KEY = randomBytes(32).toString("base64");
  assert.ok(secretBoxReady());
  const sealed = seal("abcd-efgh-ijkl-mnop");
  assert.ok(!sealed.includes("abcd"), "never stored readable");
  assert.equal(open(sealed), "abcd-efgh-ijkl-mnop");
  assert.notEqual(seal("x"), seal("x"), "fresh nonce each time");
  const [v, iv, tag, body] = sealed.split(".");
  assert.equal(open([v, iv, tag, body.slice(0, -2) + (body.endsWith("A") ? "BB" : "AA")].join(".")), null, "tampering fails");
  process.env.CALENDAR_TOKEN_KEY = randomBytes(32).toString("base64");
  assert.equal(open(sealed), null, "another key can't open it");
  process.env.CALENDAR_TOKEN_KEY = "short";
  assert.equal(secretBoxReady(), false);
  delete process.env.CALENDAR_TOKEN_KEY;
});

test("Google events become calendar items", () => {
  const timed = googleEventToOccurrence({ id: "e1", summary: "Strategy call", location: "Zoom", start: { dateTime: "2026-12-07T09:30:00-08:00" }, end: { dateTime: "2026-12-07T10:00:00-08:00" } });
  assert.equal(timed?.allDay, false);
  assert.equal(timed?.start?.toISOString(), "2026-12-07T17:30:00.000Z");
  assert.equal(timed?.location, "Zoom");
  const allDay = googleEventToOccurrence({ id: "e2", summary: "Trip", start: { date: "2026-12-10" }, end: { date: "2026-12-12" } });
  assert.deepEqual([allDay?.startDay, allDay?.endDay], ["2026-12-10", "2026-12-12"], "end is the day after, like .ics");
  assert.equal(googleEventToOccurrence({ id: "e3", start: { date: "2026-12-10" } })?.endDay, "2026-12-11");
  assert.equal(googleEventToOccurrence({ id: "e4", start: { dateTime: "2026-12-07T09:00:00Z" } })?.title, "Busy", "untitled");
  assert.equal(googleEventToOccurrence({ id: "e5", status: "cancelled", start: { date: "2026-12-10" } }), null);
});

test("Google calendars: picks what's shown in Google, never our task calendar, keeps the user's ticks", () => {
  const list = googleCalendarChoices(
    [
      { id: "me@gmail.com", summary: "me@gmail.com", primary: true, selected: true },
      { id: "holidays", summary: "Holidays", selected: false },
      { id: "surfdesk-cal", summary: "Surfdesk", selected: true },
      { id: "work", summary: "Work", summaryOverride: "Work (shared)", selected: true },
    ],
    "surfdesk-cal",
  );
  assert.deepEqual(list.map((c) => [c.id, c.selected]), [["me@gmail.com", true], ["holidays", false], ["work", true]]);
  assert.equal(list[2].name, "Work (shared)");
  const merged = mergeChoices([...list, { id: "new", name: "New", color: 4, selected: true }], [{ ...list[0], selected: false, color: 3 }]);
  assert.deepEqual(merged.map((c) => [c.id, c.selected, c.color]), [["me@gmail.com", false, 3], ["holidays", false, 2], ["work", false, 3], ["new", false, 4]]);
});

const MULTISTATUS = `<?xml version="1.0" encoding="UTF-8"?>
<multistatus xmlns="DAV:">
  <response><href>/123/calendars/</href><propstat><prop><resourcetype><collection/></resourcetype><displayname>Home</displayname></prop><status>HTTP/1.1 200 OK</status></propstat></response>
  <response><href>/123/calendars/home/</href><propstat><prop><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><displayname>Home &amp; Family</displayname><B:supported-calendar-component-set xmlns:B="urn:ietf:params:xml:ns:caldav"><B:comp name="VEVENT"/></B:supported-calendar-component-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>
  <response><href>/123/calendars/tasks/</href><propstat><prop><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><displayname>Reminders</displayname><B:supported-calendar-component-set xmlns:B="urn:ietf:params:xml:ns:caldav"><B:comp name="VTODO"/></B:supported-calendar-component-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>
  <response><href>https://evil.example.com/cal/</href><propstat><prop><resourcetype><calendar/></resourcetype><displayname>Elsewhere</displayname></prop><status>HTTP/1.1 200 OK</status></propstat></response>
  <response><href>/123/calendars/inbox/</href><propstat><prop><resourcetype><collection/><schedule-inbox/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat><propstat><prop><displayname/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>
</multistatus>`;

test("Apple: lists only event calendars on iCloud", () => {
  const cals = appleCalendarChoices(parseMultistatus(MULTISTATUS), "https://p57-caldav.icloud.com:443/123/calendars/");
  assert.deepEqual(cals.map((c) => [c.id, c.name, c.selected]), [["https://p57-caldav.icloud.com/123/calendars/home/", "Home & Family", true]]);
});

test("Apple: finds the principal and home, and reads events from a REPORT", () => {
  const principal = parseMultistatus(
    `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/123/principal/</d:href></d:current-user-principal></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
  );
  assert.equal(hrefIn(principal[0].props["current-user-principal"]), "/123/principal/");
  const report = parseMultistatus(
    `<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>/123/calendars/home/a.ics</href><propstat><prop><C:calendar-data><![CDATA[BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a
SUMMARY:Dentist
DTSTART:20261207T170000Z
END:VEVENT
END:VCALENDAR]]></C:calendar-data></prop><status>HTTP/1.1 200 OK</status></propstat></response><response><href>/123/calendars/home/b.ics</href><propstat><prop><C:calendar-data>BEGIN:VCALENDAR&#13;
SUMMARY:Lunch &amp; learn&#13;
END:VCALENDAR</C:calendar-data></prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`,
  );
  const data = calendarDataIn(report);
  assert.equal(data.length, 2);
  assert.ok(data[0].includes("SUMMARY:Dentist"));
  assert.ok(data[1].includes("Lunch & learn"));
});

test("Apple passwords only ever go to iCloud over https", () => {
  assert.ok(isAppleCalDavUrl("https://caldav.icloud.com/"));
  assert.ok(isAppleCalDavUrl("https://p57-caldav.icloud.com:443/123/calendars/"));
  assert.ok(!isAppleCalDavUrl("http://caldav.icloud.com/"));
  assert.ok(!isAppleCalDavUrl("https://icloud.com.evil.com/"));
  assert.ok(!isAppleCalDavUrl("https://evilicloud.com/"));
  assert.ok(!isAppleCalDavUrl("https://u:p@caldav.icloud.com/"));
});

test("tasks to Google: only changes are sent, and done/deleted tasks are taken off", () => {
  const a = { id: "11111111-2222-3333-4444-555555555555", title: "Call back", due_at: "2026-12-07T17:00:00Z" };
  const b = { id: "66666666-7777-8888-9999-000000000000", title: "Proposal", due_at: "2026-12-08T17:00:00Z" };
  assert.match(googleEventId(a.id), /^[0-9a-v]{5,1024}$/, "a valid Google event id");
  const first = pushPlan([a, b], {});
  assert.deepEqual([first.upsert.length, first.remove.length], [2, 0]);
  const pushed = { [a.id]: taskHash(a), [b.id]: taskHash(b) };
  assert.deepEqual(pushPlan([a, b], pushed), { upsert: [], remove: [] }, "nothing changed: no requests");
  const moved = { ...a, due_at: "2026-12-09T17:00:00Z" };
  assert.deepEqual(pushPlan([moved], pushed), { upsert: [moved], remove: [b.id] }, "moved task rewritten, finished task removed");
});

test("Google asks only for its own task calendar until event reading is switched on", async () => {
  const { googleScopes, GOOGLE_PUSH_SCOPE, GOOGLE_READ_SCOPE } = await import("../lib/calendar-connect-core.ts");
  assert.deepEqual(googleScopes(false), [GOOGLE_PUSH_SCOPE]);
  assert.deepEqual(googleScopes(true), [GOOGLE_READ_SCOPE, GOOGLE_PUSH_SCOPE]);
});
