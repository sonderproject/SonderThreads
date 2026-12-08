import { query, queryOne } from "@/lib/db/client";
import { appUrl } from "@/lib/email";
import { parseIcs, type IcsOccurrence } from "@/lib/ical";
import { open, seal, secretBoxReady } from "@/lib/secret-box";
import {
  APPLE_CALDAV_ROOT,
  GOOGLE_PUSH_SCOPE,
  GOOGLE_READ_SCOPE,
  googleScopes,
  PUSH_CALENDAR_NAME,
  appleCalendarChoices,
  calendarDataIn,
  calendarQueryBody,
  googleCalendarChoices,
  googleEventId,
  googleEventToOccurrence,
  googleTaskEvent,
  hrefIn,
  isAppleCalDavUrl,
  mergeChoices,
  parseMultistatus,
  pushPlan,
  taskHash,
  type ConnectedCalendar,
  type GoogleEvent,
  type Provider,
  type PushTask,
} from "@/lib/calendar-connect-core";

/**
 * Connected calendars (Dec 5, 2026): "Connect Google Calendar" (OAuth) and
 * "Connect Apple Calendar" (iCloud CalDAV with an app-specific password),
 * instead of pasting a private link. Events are read live when the calendar
 * is viewed and never stored; Google also gets a "Surfdesk" calendar with
 * the user's dated, open tasks (written by the reminders job). Secrets are
 * sealed (lib/secret-box.ts) and never leave the server.
 */

const TIMEOUT_MS = 8000;

export class CalendarConnectError extends Error {}

export function googleCalendarConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CALENDAR_CLIENT_ID && process.env.GOOGLE_CALENDAR_CLIENT_SECRET && secretBoxReady());
}
/** On once Google has approved calendar.readonly (owner sets GOOGLE_CALENDAR_READ=on); until then Google connect only adds tasks. */
export function googleReadsEvents(): boolean {
  return process.env.GOOGLE_CALENDAR_READ?.trim().toLowerCase() === "on";
}
export function appleCalendarConfigured(): boolean {
  return secretBoxReady();
}

export type ConnectionRow = {
  id: string;
  user_id: string;
  provider: Provider;
  account_email: string | null;
  secret_enc: string;
  access_token_enc: string | null;
  access_expires_at: string | null;
  calendars: ConnectedCalendar[];
  push_on: boolean;
  push_calendar_id: string | null;
  pushed: Record<string, string>;
  push_synced_at: string | null;
  last_error: string | null;
  last_synced_at: string | null;
};

export async function connectionsFor(userId: string): Promise<ConnectionRow[]> {
  return query<ConnectionRow>(`select * from calendar_connections where user_id = $1 order by provider`, [userId]);
}

async function timedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
}

// ── Google ──────────────────────────────────────────────────────────────

export function googleRedirectUri(): string {
  return `${appUrl()}/api/calendar/google/callback`;
}

export function googleAuthUrl(state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: googleScopes(googleReadsEvents()).join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

type TokenReply = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };

async function googleToken(body: Record<string, string>): Promise<TokenReply> {
  const res = await timedFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET ?? "",
      ...body,
    }),
  });
  return (await res.json().catch(() => ({}))) as TokenReply;
}

async function googleApi<T>(token: string, path: string, init: RequestInit = {}): Promise<{ status: number; data: T | null }> {
  const res = await timedFetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const data = res.status === 204 ? null : ((await res.json().catch(() => null)) as T | null);
  return { status: res.status, data };
}

type CalendarList = { items?: { id?: string; summary?: string; summaryOverride?: string; selected?: boolean; primary?: boolean; accessRole?: string }[] };

/** Finishes "Connect Google Calendar": stores the refresh token and the user's calendars. */
export async function finishGoogleConnect(userId: string, code: string): Promise<void> {
  const t = await googleToken({ code, grant_type: "authorization_code", redirect_uri: googleRedirectUri() });
  if (!t.access_token) throw new CalendarConnectError("Google didn't connect. Please try again.");
  const granted = (t.scope ?? "").split(" ");
  const reads = googleReadsEvents() && granted.includes(GOOGLE_READ_SCOPE);
  if (!granted.includes(GOOGLE_PUSH_SCOPE) || (googleReadsEvents() && !reads)) throw new CalendarConnectError("missing-access");
  const existing = await queryOne<ConnectionRow>(`select * from calendar_connections where user_id = $1 and provider = 'google'`, [userId]);
  const refresh = t.refresh_token ?? open(existing?.secret_enc);
  if (!refresh) throw new CalendarConnectError("Google didn't connect. Please try again.");
  const list = reads ? await googleApi<CalendarList>(t.access_token, "/users/me/calendarList?maxResults=100") : null;
  const items = list?.data?.items ?? [];
  const primary = items.find((c) => c.primary)?.id ?? null;
  const calendars = reads ? mergeChoices(googleCalendarChoices(items, existing?.push_calendar_id ?? null), existing?.calendars ?? []) : [];
  const canPush = true;
  await query(
    `insert into calendar_connections (user_id, provider, account_email, secret_enc, access_token_enc, access_expires_at, calendars, push_on, last_synced_at)
     values ($1, 'google', $2, $3, $4, now() + make_interval(secs => $5), $6::jsonb, $7, now())
     on conflict (user_id, provider) do update set account_email = excluded.account_email, secret_enc = excluded.secret_enc,
       access_token_enc = excluded.access_token_enc, access_expires_at = excluded.access_expires_at, calendars = excluded.calendars,
       push_on = case when $7 then calendar_connections.push_on or calendar_connections.push_synced_at is null else false end,
       last_error = null, last_synced_at = now()`,
    [userId, primary, seal(refresh), seal(t.access_token), Math.max(60, (t.expires_in ?? 3600) - 120), JSON.stringify(calendars), canPush],
  );
}

/** A working access token for this Google connection, refreshing it when it's about to expire. */
async function googleAccess(c: ConnectionRow): Promise<string> {
  const cached = open(c.access_token_enc);
  if (cached && c.access_expires_at && Date.parse(c.access_expires_at) > Date.now() + 60_000) return cached;
  const refresh = open(c.secret_enc);
  if (!refresh) throw new CalendarConnectError("Reconnect Google Calendar in Settings.");
  const t = await googleToken({ refresh_token: refresh, grant_type: "refresh_token" });
  if (!t.access_token) {
    throw new CalendarConnectError(t.error === "invalid_grant" ? "Google access was removed. Reconnect in Settings." : "Couldn't reach Google Calendar.");
  }
  await query(
    `update calendar_connections set access_token_enc = $2, access_expires_at = now() + make_interval(secs => $3) where id = $1`,
    [c.id, seal(t.access_token), Math.max(60, (t.expires_in ?? 3600) - 120)],
  );
  return t.access_token;
}

async function googleEvents(token: string, calendarId: string, from: Date, to: Date): Promise<IcsOccurrence[]> {
  const p = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "500", timeMin: from.toISOString(), timeMax: to.toISOString() });
  const r = await googleApi<{ items?: GoogleEvent[] }>(token, `/calendars/${encodeURIComponent(calendarId)}/events?${p}`);
  if (r.status !== 200) throw new CalendarConnectError("Couldn't read this Google calendar.");
  return (r.data?.items ?? []).map(googleEventToOccurrence).filter((e): e is IcsOccurrence => e !== null);
}

/** Refreshes the list of Google calendars (keeps the user's ticks). */
export async function refreshGoogleCalendars(c: ConnectionRow): Promise<ConnectedCalendar[]> {
  const token = await googleAccess(c);
  const list = await googleApi<CalendarList>(token, "/users/me/calendarList?maxResults=100");
  if (list.status !== 200) throw new CalendarConnectError("Couldn't reach Google Calendar.");
  return mergeChoices(googleCalendarChoices(list.data?.items ?? [], c.push_calendar_id), c.calendars);
}

export async function revokeGoogle(c: ConnectionRow): Promise<void> {
  const refresh = open(c.secret_enc);
  if (!refresh) return;
  await timedFetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: "POST" }).catch(() => undefined);
}

// ── Apple (iCloud CalDAV) ───────────────────────────────────────────────

function basic(email: string, password: string): string {
  return `Basic ${Buffer.from(`${email}:${password}`).toString("base64")}`;
}

/** PROPFIND/REPORT to iCloud, following redirects by hand and only within icloud.com (fetch would drop the password, or send it elsewhere). */
async function dav(url: string, method: "PROPFIND" | "REPORT", depth: "0" | "1", body: string, auth: string): Promise<{ status: number; url: string; xml: string }> {
  let at = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!isAppleCalDavUrl(at)) throw new CalendarConnectError("Couldn't reach Apple Calendar.");
    const res = await timedFetch(at, {
      method,
      redirect: "manual",
      headers: { authorization: auth, depth, "content-type": "application/xml; charset=utf-8" },
      body,
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      at = new URL(res.headers.get("location")!, at).toString();
      continue;
    }
    const xml = await res.text();
    if (xml.length > 5 * 1024 * 1024) throw new CalendarConnectError("That calendar is too large to show.");
    return { status: res.status, url: at, xml };
  }
  throw new CalendarConnectError("Couldn't reach Apple Calendar.");
}

const PRINCIPAL = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`;
const HOME = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>`;
const LIST = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:displayname/><d:resourcetype/><c:supported-calendar-component-set/></d:prop></d:propfind>`;

/** Signs in to iCloud with an app-specific password and lists the event calendars. */
export async function discoverApple(email: string, password: string): Promise<ConnectedCalendar[]> {
  const auth = basic(email, password);
  const p = await dav(APPLE_CALDAV_ROOT, "PROPFIND", "0", PRINCIPAL, auth);
  if (p.status === 401 || p.status === 403) {
    throw new CalendarConnectError("Apple didn't accept that. Use your Apple ID email and an app-specific password (not your usual password).");
  }
  const principal = hrefIn(parseMultistatus(p.xml)[0]?.props["current-user-principal"]);
  if (p.status !== 207 || !principal) throw new CalendarConnectError("Couldn't reach Apple Calendar. Try again in a minute.");
  const h = await dav(new URL(principal, p.url).toString(), "PROPFIND", "0", HOME, auth);
  const home = hrefIn(parseMultistatus(h.xml)[0]?.props["calendar-home-set"]);
  if (!home) throw new CalendarConnectError("Couldn't find your iCloud calendars.");
  const homeUrl = new URL(home, h.url).toString();
  const l = await dav(homeUrl, "PROPFIND", "1", LIST, auth);
  const calendars = appleCalendarChoices(parseMultistatus(l.xml), l.url);
  if (!calendars.length) throw new CalendarConnectError("No calendars found in that iCloud account.");
  return calendars;
}

export async function saveAppleConnection(userId: string, email: string, password: string, calendars: ConnectedCalendar[]): Promise<void> {
  await query(
    `insert into calendar_connections (user_id, provider, account_email, secret_enc, calendars, last_synced_at)
     values ($1, 'apple', $2, $3, $4::jsonb, now())
     on conflict (user_id, provider) do update set account_email = excluded.account_email, secret_enc = excluded.secret_enc,
       calendars = excluded.calendars, last_error = null, last_synced_at = now()`,
    [userId, email, seal(password), JSON.stringify(calendars)],
  );
}

async function appleEvents(c: ConnectionRow, calendarUrl: string, from: Date, to: Date, tz: string): Promise<IcsOccurrence[]> {
  const password = open(c.secret_enc);
  if (!password || !c.account_email) throw new CalendarConnectError("Reconnect Apple Calendar in Settings.");
  const r = await dav(calendarUrl, "REPORT", "1", calendarQueryBody(from, to), basic(c.account_email, password));
  if (r.status === 401 || r.status === 403) throw new CalendarConnectError("Apple sign-in stopped working. Reconnect in Settings.");
  if (r.status !== 207) throw new CalendarConnectError("Couldn't read this Apple calendar.");
  const out: IcsOccurrence[] = [];
  for (const text of calendarDataIn(parseMultistatus(r.xml))) {
    try {
      out.push(...parseIcs(text, from, to, tz));
    } catch {
      // One unreadable event never hides the rest.
    }
    if (out.length > 2000) break;
  }
  return out;
}

// ── Reading for the calendar page ───────────────────────────────────────

const cache = new Map<string, { at: number; events: IcsOccurrence[] }>();
const CACHE_MS = 3 * 60_000;

export type ConnectedEvents = { id: string; name: string; color: number; events: IcsOccurrence[]; error: string | null };

/** Events from every ticked calendar of the user's connections, for one view's range. */
export async function connectedCalendarEvents(userId: string, from: Date, to: Date, tz: string): Promise<ConnectedEvents[]> {
  if (!secretBoxReady()) return [];
  const conns = await connectionsFor(userId);
  const out: ConnectedEvents[] = [];
  await Promise.all(
    conns.map(async (c) => {
      const picked = c.calendars.filter((x) => x.selected);
      let token: string | null = null;
      let connError: string | null = null;
      if (c.provider === "google" && picked.length) {
        token = await googleAccess(c).catch((err) => {
          connError = err instanceof CalendarConnectError ? err.message : "Couldn't reach Google Calendar.";
          return null;
        });
      }
      await Promise.all(
        picked.map(async (cal) => {
          const key = `${userId}|${c.provider}|${cal.id}|${from.toISOString()}|${to.toISOString()}`;
          const hit = cache.get(key);
          let events: IcsOccurrence[] = [];
          let error: string | null = connError;
          if (!error) {
            try {
              if (hit && Date.now() - hit.at < CACHE_MS) events = hit.events;
              else {
                events = c.provider === "google" ? await googleEvents(token!, cal.id, from, to) : await appleEvents(c, cal.id, from, to, tz);
                cache.set(key, { at: Date.now(), events });
                if (cache.size > 300) cache.delete(cache.keys().next().value!);
              }
            } catch (err) {
              error = err instanceof CalendarConnectError ? err.message : `Couldn't read ${cal.name}.`;
            }
          }
          out.push({ id: `${c.provider}-${cal.id}`, name: cal.name, color: cal.color, events, error });
        }),
      );
      const problem = connError ?? out.find((o) => o.id.startsWith(`${c.provider}-`) && o.error)?.error ?? null;
      if (problem !== c.last_error || (!problem && (!c.last_synced_at || Date.now() - Date.parse(c.last_synced_at) > 3_600_000))) {
        await query(
          `update calendar_connections set last_error = $2, last_synced_at = case when $2::text is null then now() else last_synced_at end where id = $1`,
          [c.id, problem],
        ).catch(() => undefined);
      }
    }),
  );
  return out;
}

// ── Writing tasks to Google (reminders job, every 5 minutes) ────────────

/** Dated, open tasks from a week ago to a year ahead: what the "Surfdesk" calendar in Google should hold. */
async function wantedTasks(userId: string): Promise<PushTask[]> {
  return query<PushTask>(
    `select id, title, due_at from tasks
     where user_id = $1 and deleted_at is null and not completed and due_at is not null
       and due_at > now() - interval '7 days' and due_at < now() + interval '365 days'
     order by due_at limit 500`,
    [userId],
  );
}

async function ensurePushCalendar(c: ConnectionRow, token: string): Promise<string> {
  if (c.push_calendar_id) {
    const r = await googleApi(token, `/calendars/${encodeURIComponent(c.push_calendar_id)}`);
    if (r.status === 200) return c.push_calendar_id;
  }
  const made = await googleApi<{ id?: string }>(token, "/calendars", {
    method: "POST",
    body: JSON.stringify({ summary: PUSH_CALENDAR_NAME, description: "Your Surfdesk tasks. Changes here aren't sent back; edit tasks in Surfdesk." }),
  });
  if (!made.data?.id) throw new CalendarConnectError("Couldn't make the Surfdesk calendar in Google.");
  await query(`update calendar_connections set push_calendar_id = $2, pushed = '{}'::jsonb where id = $1`, [c.id, made.data.id]);
  c.pushed = {};
  return made.data.id;
}

/** Mirrors each account's tasks into its "Surfdesk" Google calendar. Only changed tasks cost a request. */
export async function pushTasksToGoogle(): Promise<number> {
  if (!googleCalendarConfigured()) return 0;
  const conns = await query<ConnectionRow>(
    `select * from calendar_connections where provider = 'google' and push_on order by push_synced_at nulls first limit 50`,
  );
  let written = 0;
  const started = Date.now();
  for (const c of conns) {
    if (Date.now() - started > 15_000) break;
    try {
      const desired = await wantedTasks(c.user_id);
      const plan = pushPlan(desired, c.pushed ?? {});
      if (!plan.upsert.length && !plan.remove.length && c.push_calendar_id) {
        await query(`update calendar_connections set push_synced_at = now() where id = $1`, [c.id]);
        continue;
      }
      const token = await googleAccess(c);
      const calId = encodeURIComponent(await ensurePushCalendar(c, token));
      const pushed = { ...(c.pushed ?? {}) };
      const { upsert, remove } = pushPlan(desired, pushed);
      for (const t of upsert) {
        const ev = googleTaskEvent(t, appUrl());
        let r = await googleApi(token, `/calendars/${calId}/events/${ev.id}`, { method: "PUT", body: JSON.stringify(ev) });
        if (r.status === 404) r = await googleApi(token, `/calendars/${calId}/events`, { method: "POST", body: JSON.stringify(ev) });
        if (r.status >= 200 && r.status < 300) {
          pushed[t.id] = taskHash(t);
          written++;
        }
      }
      for (const id of remove) {
        const r = await googleApi(token, `/calendars/${calId}/events/${googleEventId(id)}`, { method: "DELETE" });
        if (r.status < 300 || r.status === 404 || r.status === 410) delete pushed[id];
      }
      await query(`update calendar_connections set pushed = $2::jsonb, push_synced_at = now(), last_error = null where id = $1`, [
        c.id,
        JSON.stringify(pushed),
      ]);
    } catch (err) {
      const msg = err instanceof CalendarConnectError ? err.message : "Couldn't update your Surfdesk calendar in Google.";
      await query(`update calendar_connections set last_error = $2, push_synced_at = now() where id = $1`, [c.id, msg]).catch(() => undefined);
    }
  }
  return written;
}

/** Deletes the "Surfdesk" task calendar we made in Google (only that one; the user's own calendars are never touched). */
export async function removeGoogleTaskCalendar(c: ConnectionRow): Promise<void> {
  if (!c.push_calendar_id) return;
  const token = await googleAccess(c);
  await googleApi(token, `/calendars/${encodeURIComponent(c.push_calendar_id)}`, { method: "DELETE" });
  await query(`update calendar_connections set push_calendar_id = null, pushed = '{}'::jsonb where id = $1`, [c.id]);
}
