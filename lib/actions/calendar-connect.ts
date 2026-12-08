"use server";

import { revalidatePath } from "next/cache";
import { query, queryOne } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { assertCanWrite } from "@/lib/billing";
import { logEvent } from "@/lib/events";
import { toActionResult, type ActionResult } from "@/lib/validation";
import {
  CalendarConnectError,
  appleCalendarConfigured,
  connectionsFor,
  discoverApple,
  googleCalendarConfigured,
  googleReadsEvents,
  refreshGoogleCalendars,
  removeGoogleTaskCalendar,
  revokeGoogle,
  saveAppleConnection,
  type ConnectionRow,
} from "@/lib/calendar-connect";
import { MAX_SELECTED, mergeChoices, type ConnectedCalendar, type Provider } from "@/lib/calendar-connect-core";

export type CalendarConnectionView = {
  provider: Provider;
  email: string | null;
  calendars: ConnectedCalendar[];
  pushOn: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
};

export type CalendarConnectState = { google: boolean; googleReads?: boolean; apple: boolean; connections: CalendarConnectionView[] };

function view(c: ConnectionRow): CalendarConnectionView {
  return { provider: c.provider, email: c.account_email, calendars: c.calendars, pushOn: c.push_on, lastError: c.last_error, lastSyncedAt: c.last_synced_at };
}

/** What Settings → Calendar and the Calendar page show (never a token or password). */
export async function calendarConnectState(): Promise<CalendarConnectState> {
  const userId = await requireUserId();
  const google = googleCalendarConfigured();
  const apple = appleCalendarConfigured();
  const connections = google || apple ? (await connectionsFor(userId)).map(view) : [];
  return { google, googleReads: google && googleReadsEvents(), apple, connections };
}

async function mine(userId: string, provider: Provider): Promise<ConnectionRow> {
  const c = await queryOne<ConnectionRow>(`select * from calendar_connections where user_id = $1 and provider = $2`, [userId, provider]);
  if (!c) throw new CalendarConnectError("That calendar isn't connected.");
  return c;
}

function done() {
  revalidatePath("/calendar");
  revalidatePath("/settings/calendar");
}

export async function connectAppleCalendar(params: { email: string; password: string }): Promise<ActionResult<number>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    await assertCanWrite();
    if (!appleCalendarConfigured()) throw new CalendarConnectError("Apple Calendar isn't available yet.");
    const email = params.email.trim().toLowerCase();
    // App-specific passwords look like abcd-efgh-ijkl-mnop; people often paste them with spaces.
    const password = params.password.replace(/\s+/g, "");
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) throw new CalendarConnectError("Enter the email of your Apple ID.");
    if (password.length < 8 || password.length > 64) throw new CalendarConnectError("Paste the app-specific password Apple made for you.");
    const existing = await queryOne<ConnectionRow>(`select * from calendar_connections where user_id = $1 and provider = 'apple'`, [userId]);
    const calendars = mergeChoices(await discoverApple(email, password), existing?.account_email === email ? existing.calendars : []);
    await saveAppleConnection(userId, email, password, calendars);
    await logEvent("calendar.connected", "Connected Apple Calendar", { meta: { provider: "apple", userId } });
    done();
    return calendars.filter((c) => c.selected).length;
  });
}

export async function setConnectedCalendar(provider: Provider, calendarId: string, selected: boolean): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const c = await mine(userId, provider);
    if (!c.calendars.some((x) => x.id === calendarId)) throw new CalendarConnectError("That calendar isn't in this account.");
    const next = c.calendars.map((x) => (x.id === calendarId ? { ...x, selected } : x));
    if (next.filter((x) => x.selected).length > MAX_SELECTED) throw new CalendarConnectError(`Show up to ${MAX_SELECTED} calendars at a time.`);
    await query(`update calendar_connections set calendars = $2::jsonb where id = $1`, [c.id, JSON.stringify(next)]);
    done();
    return null;
  });
}

export async function setConnectedCalendarColor(provider: Provider, calendarId: string, color: number): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const c = await mine(userId, provider);
    const slot = Math.min(4, Math.max(1, Math.round(color) || 1));
    const next = c.calendars.map((x) => (x.id === calendarId ? { ...x, color: slot } : x));
    await query(`update calendar_connections set calendars = $2::jsonb where id = $1`, [c.id, JSON.stringify(next)]);
    done();
    return null;
  });
}

/** Google only: put dated tasks on a "Surfdesk" calendar in Google (on by default). */
export async function setGoogleTaskSync(on: boolean): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const c = await mine(userId, "google");
    if (!on) await removeGoogleTaskCalendar(c).catch(() => undefined);
    await query(`update calendar_connections set push_on = $2, push_synced_at = null where id = $1`, [c.id, on]);
    done();
    return null;
  });
}

/** Picks up calendars added in Google since connecting. */
export async function refreshConnectedCalendars(provider: Provider): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const c = await mine(userId, provider);
    if (provider !== "google") throw new CalendarConnectError("Connect Apple Calendar again to pick up new calendars.");
    const calendars = await refreshGoogleCalendars(c);
    await query(`update calendar_connections set calendars = $2::jsonb, last_error = null where id = $1`, [c.id, JSON.stringify(calendars)]);
    done();
    return null;
  });
}

/** Disconnects: Google also loses its "Surfdesk" task calendar and our access; nothing in the user's own calendars changes. */
export async function disconnectCalendar(provider: Provider): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const c = await mine(userId, provider);
    if (provider === "google") {
      await removeGoogleTaskCalendar(c).catch(() => undefined);
      await revokeGoogle(c);
    }
    await query(`delete from calendar_connections where id = $1 and user_id = $2`, [c.id, userId]);
    await logEvent("calendar.disconnected", `Disconnected ${provider === "google" ? "Google" : "Apple"} Calendar`, { meta: { provider, userId } });
    done();
    return null;
  });
}
