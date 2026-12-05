/**
 * Run against an empty disposable Postgres database:
 *   POSTGRES_URL=postgresql://postgres@localhost:54329/st npx tsx --tsconfig tsconfig.json scripts/db-tests/calendar-connect.test.ts
 * Connected calendars (Dec 5, 2026) with Google and iCloud stubbed: connecting stores only sealed secrets, events are
 * read for the view, tasks are mirrored into a "Surfdesk" calendar in Google (changes only), and Apple passwords
 * never leave icloud.com.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { query, queryOne } from "@/lib/db/client";

process.env.CALENDAR_TOKEN_KEY = randomBytes(32).toString("base64");
process.env.GOOGLE_CALENDAR_CLIENT_ID = "test-client";
process.env.GOOGLE_CALENDAR_CLIENT_SECRET = "test-secret";

type Call = { method: string; url: string; auth: string | null; body: string };
const calls: Call[] = [];
const googleEvents = new Map<string, unknown>();
let pushCal: string | null = null;

function json(status: number, data: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = String(input);
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  calls.push({ method, url, auth: headers.get("authorization"), body: String(init.body ?? "") });
  const u = new URL(url);
  if (u.host === "oauth2.googleapis.com" && u.pathname === "/token") {
    return json(200, { access_token: "at-1", refresh_token: "rt-secret", expires_in: 3600, scope: "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.app.created" });
  }
  if (u.host === "www.googleapis.com") {
    const p = decodeURIComponent(u.pathname.replace("/calendar/v3", ""));
    if (p === "/users/me/calendarList") {
      return json(200, { items: [{ id: "me@gmail.com", summary: "me@gmail.com", primary: true }, { id: "holidays", summary: "Holidays", selected: false }] });
    }
    if (p === "/calendars/me@gmail.com/events") {
      return json(200, { items: [{ id: "g1", summary: "Strategy call", start: { dateTime: "2026-12-07T17:00:00Z" }, end: { dateTime: "2026-12-07T17:30:00Z" } }] });
    }
    if (p === "/calendars" && method === "POST") {
      pushCal = "surfdesk-cal";
      return json(200, { id: pushCal });
    }
    const ev = p.match(/^\/calendars\/surfdesk-cal\/events(?:\/(\w+))?$/);
    if (ev) {
      if (method === "PUT") return googleEvents.has(ev[1]) ? json(200, (googleEvents.set(ev[1], JSON.parse(String(init.body))), {})) : json(404, {});
      if (method === "POST") {
        const body = JSON.parse(String(init.body));
        googleEvents.set(body.id, body);
        return json(200, body);
      }
      if (method === "DELETE") return json(googleEvents.delete(ev[1]) ? 204 : 410, {});
    }
    if (p === "/calendars/surfdesk-cal") return json(pushCal ? 200 : 404, {});
  }
  if (u.hostname === "caldav.icloud.com") {
    return new Response(null, { status: 301, headers: { location: "https://p57-caldav.icloud.com/" } });
  }
  if (u.hostname === "p57-caldav.icloud.com") {
    if (headers.get("authorization") !== `Basic ${Buffer.from("me@icloud.com:abcdefghijklmnop").toString("base64")}`) return new Response("", { status: 401 });
    const body = String(init.body);
    const ms = (inner: string) => new Response(`<d:multistatus xmlns:d="DAV:">${inner}</d:multistatus>`, { status: 207 });
    if (body.includes("current-user-principal")) {
      return ms(`<d:response><d:href>/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/9/principal/</d:href></d:current-user-principal></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`);
    }
    if (body.includes("calendar-home-set")) {
      return ms(`<d:response><d:href>/9/principal/</d:href><d:propstat><d:prop><c:calendar-home-set xmlns:c="urn:ietf:params:xml:ns:caldav"><d:href>/9/calendars/</d:href></c:calendar-home-set></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`);
    }
    if (body.includes("displayname")) {
      return ms(`<d:response><d:href>/9/calendars/home/</d:href><d:propstat><d:prop><d:displayname>Home</d:displayname><d:resourcetype><d:collection/><c:calendar xmlns:c="urn:ietf:params:xml:ns:caldav"/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`);
    }
    if (body.includes("calendar-query")) {
      return ms(`<d:response><d:href>/9/calendars/home/a.ics</d:href><d:propstat><d:prop><c:calendar-data xmlns:c="urn:ietf:params:xml:ns:caldav">BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:a
SUMMARY:Dentist
DTSTART:20261208T170000Z
DTEND:20261208T180000Z
END:VEVENT
END:VCALENDAR</c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`);
    }
  }
  throw new Error(`unexpected fetch ${method} ${url}`);
}) as typeof fetch;

async function main() {
  const cc = await import("@/lib/calendar-connect");
  await query("select 1");
  const [user] = await query<{ id: string }>(`insert into users (email, name) values ('cal@example.com', 'Cal') returning id`);

  // Google: connect.
  await cc.finishGoogleConnect(user.id, "code-1");
  const row = await queryOne<{ secret_enc: string; access_token_enc: string; account_email: string; push_on: boolean; calendars: { id: string; selected: boolean }[] }>(
    `select * from calendar_connections where user_id = $1 and provider = 'google'`,
    [user.id],
  );
  assert.ok(row && !row.secret_enc.includes("rt-secret") && !row.access_token_enc.includes("at-1"), "tokens are sealed");
  assert.equal(row.account_email, "me@gmail.com");
  assert.equal(row.push_on, true, "tasks go to Google by default");
  assert.deepEqual(row.calendars.map((c) => [c.id, c.selected]), [["me@gmail.com", true], ["holidays", false]]);

  // Apple: wrong password, then the right one through iCloud's redirect.
  await assert.rejects(cc.discoverApple("me@icloud.com", "wrong-password"), /app-specific password/);
  const appleCals = await cc.discoverApple("me@icloud.com", "abcdefghijklmnop");
  assert.deepEqual(appleCals.map((c) => c.name), ["Home"]);
  await cc.saveAppleConnection(user.id, "me@icloud.com", "abcdefghijklmnop", appleCals);
  const apple = await queryOne<{ secret_enc: string }>(`select secret_enc from calendar_connections where user_id = $1 and provider = 'apple'`, [user.id]);
  assert.ok(!apple?.secret_enc.includes("abcdefghijklmnop"), "Apple password sealed");
  for (const c of calls.filter((x) => x.auth?.startsWith("Basic"))) assert.match(new URL(c.url).hostname, /(^|\.)icloud\.com$/, "password only sent to iCloud");

  // Calendar view: both providers' events.
  const events = await cc.connectedCalendarEvents(user.id, new Date("2026-12-06T00:00:00Z"), new Date("2026-12-13T00:00:00Z"), "UTC");
  const titles = events.flatMap((e) => e.events.map((x) => x.title)).sort();
  assert.deepEqual(titles, ["Dentist", "Strategy call"]);
  assert.ok(events.every((e) => e.error === null));
  assert.ok(!events.some((e) => e.id.includes("holidays")), "unticked calendars aren't read");

  // Tasks → Google.
  const [t1, t2] = await query<{ id: string }>(
    `insert into tasks (user_id, title, due_at) values ($1, 'Call back', now() + interval '1 day'), ($1, 'Proposal', now() + interval '2 days') returning id`,
    [user.id],
  );
  await query(`insert into tasks (user_id, title) values ($1, 'No date')`, [user.id]);
  assert.equal(await cc.pushTasksToGoogle(), 2);
  assert.equal(googleEvents.size, 2);
  const before = calls.length;
  assert.equal(await cc.pushTasksToGoogle(), 0, "nothing changed");
  assert.equal(calls.length, before, "and no Google requests");
  await query(`update tasks set completed = true where id = $1`, [t1.id]);
  await query(`update tasks set title = 'Send proposal' where id = $1`, [t2.id]);
  assert.equal(await cc.pushTasksToGoogle(), 1);
  assert.equal(googleEvents.size, 1, "finished task removed from Google");
  assert.equal((googleEvents.values().next().value as { summary: string }).summary, "Send proposal");
  await query(`delete from tasks where id = $1`, [t2.id]);
  await cc.pushTasksToGoogle();
  assert.equal(googleEvents.size, 0, "a deleted task is removed too");

  console.log("calendar-connect: all checks passed");
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
