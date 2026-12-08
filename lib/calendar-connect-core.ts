import { createHash } from "node:crypto";
import type { IcsOccurrence } from "@/lib/ical";

/**
 * Pure pieces of connected calendars (lib/calendar-connect.ts): turning
 * Google events and Apple (CalDAV) replies into calendar items, and working
 * out which Surfdesk tasks to write to, or take off, the user's Google
 * calendar. No network or database here, so it's tested on its own
 * (scripts/calendar-connect.test.mts).
 */

export type Provider = "google" | "apple";
export type ConnectedCalendar = { id: string; name: string; color: number; selected: boolean };

/** At most this many calendars per connection are shown, so a page view stays quick. */
export const MAX_SELECTED = 10;
export const GOOGLE_READ_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const GOOGLE_PUSH_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
/**
 * Reading events needs calendar.readonly, which Google shows an "unverified
 * app" warning for until it approves us. Until then (GOOGLE_CALENDAR_READ
 * unset) we only ask for our own task calendar, which has no warning.
 */
export function googleScopes(readEvents: boolean): string[] {
  return readEvents ? [GOOGLE_READ_SCOPE, GOOGLE_PUSH_SCOPE] : [GOOGLE_PUSH_SCOPE];
}
export const PUSH_CALENDAR_NAME = "Surfdesk";

export function paletteSlot(i: number): number {
  return (i % 4) + 1;
}

// ── Google ──────────────────────────────────────────────────────────────

type GoogleTime = { date?: string; dateTime?: string };
export type GoogleEvent = { id?: string; status?: string; summary?: string; location?: string; start?: GoogleTime; end?: GoogleTime };

export function googleEventToOccurrence(e: GoogleEvent): IcsOccurrence | null {
  if (!e || e.status === "cancelled" || !e.start) return null;
  const base = { uid: String(e.id ?? ""), title: (e.summary ?? "").trim() || "Busy", location: e.location?.trim() || null };
  if (e.start.date) {
    const endDay = e.end?.date && e.end.date > e.start.date ? e.end.date : nextDay(e.start.date);
    return { ...base, allDay: true, startDay: e.start.date, endDay };
  }
  if (e.start.dateTime) {
    const start = new Date(e.start.dateTime);
    if (Number.isNaN(start.getTime())) return null;
    const end = e.end?.dateTime ? new Date(e.end.dateTime) : undefined;
    return { ...base, allDay: false, start, end: end && !Number.isNaN(end.getTime()) ? end : undefined };
  }
  return null;
}

function nextDay(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

type GoogleListEntry = { id?: string; summary?: string; summaryOverride?: string; selected?: boolean; primary?: boolean; accessRole?: string };

/** The user's Google calendars, picking the ones they already show in Google (never our own task calendar). */
export function googleCalendarChoices(items: GoogleListEntry[], pushCalendarId: string | null): ConnectedCalendar[] {
  const out: ConnectedCalendar[] = [];
  for (const c of items) {
    if (!c.id || c.id === pushCalendarId || out.length >= 50) continue;
    out.push({ id: c.id, name: (c.summaryOverride || c.summary || "Calendar").slice(0, 80), color: paletteSlot(out.length), selected: false });
  }
  let picked = 0;
  for (const [i, c] of out.entries()) {
    const src = items.find((x) => x.id === c.id);
    if (picked < MAX_SELECTED && (src?.primary || src?.selected)) {
      out[i] = { ...c, selected: true };
      picked++;
    }
  }
  return out;
}

/** Keeps the user's earlier ticks and colors when the list is refreshed. */
export function mergeChoices(fresh: ConnectedCalendar[], saved: ConnectedCalendar[]): ConnectedCalendar[] {
  if (!saved.length) return fresh;
  const byId = new Map(saved.map((c) => [c.id, c]));
  return fresh.map((c) => {
    const old = byId.get(c.id);
    return old ? { ...c, selected: old.selected, color: old.color } : { ...c, selected: false };
  });
}

// ── Apple (CalDAV) ──────────────────────────────────────────────────────

export const APPLE_CALDAV_ROOT = "https://caldav.icloud.com/";

/** iCloud's CalDAV only: we send an Apple ID password, so never follow a link anywhere else. */
export function isAppleCalDavUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && (u.hostname === "icloud.com" || u.hostname.endsWith(".icloud.com"));
  } catch {
    return false;
  }
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export type DavResponse = { href: string; props: Record<string, string> };

/** A WebDAV multistatus reply as href + its found properties (raw inner XML, namespace prefixes dropped). */
export function parseMultistatus(xml: string): DavResponse[] {
  const plain = xml.replace(/<(\/?)[A-Za-z][\w.-]*:/g, "<$1").replace(/\sxmlns(:[\w-]+)?="[^"]*"/g, "");
  const out: DavResponse[] = [];
  for (const block of plain.match(/<response\b[^>]*>[\s\S]*?<\/response>/g) ?? []) {
    const href = decodeXml((block.match(/<href\b[^>]*>([\s\S]*?)<\/href>/)?.[1] ?? "").trim());
    const props: Record<string, string> = {};
    for (const ps of block.match(/<propstat\b[^>]*>[\s\S]*?<\/propstat>/g) ?? []) {
      if (!/<status>[^<]*\s200\s/.test(ps)) continue;
      const prop = ps.match(/<prop\b[^>]*>([\s\S]*?)<\/prop>/)?.[1] ?? "";
      for (const m of prop.matchAll(/<([\w-]+)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)/g)) props[m[1]] = m[2] ?? "";
    }
    out.push({ href, props });
  }
  return out;
}

/** The first <href> inside a property, e.g. current-user-principal or calendar-home-set. */
export function hrefIn(propXml: string | undefined): string | null {
  const m = propXml?.match(/<href\b[^>]*>([\s\S]*?)<\/href>/);
  return m ? decodeXml(m[1].trim()) : null;
}

/** Event calendars in a calendar home (skips reminders lists, inbox/outbox, and the home itself). */
export function appleCalendarChoices(responses: DavResponse[], base: string): ConnectedCalendar[] {
  const out: ConnectedCalendar[] = [];
  for (const r of responses) {
    const type = r.props.resourcetype ?? "";
    if (!/<calendar\b/.test(type)) continue;
    const comps = r.props["supported-calendar-component-set"];
    if (comps && !/name="VEVENT"/i.test(comps)) continue;
    const url = new URL(r.href, base).toString();
    if (!isAppleCalDavUrl(url)) continue;
    const name = decodeXml(r.props.displayname ?? "").trim() || "Calendar";
    out.push({ id: url, name: name.slice(0, 80), color: paletteSlot(out.length), selected: out.length < MAX_SELECTED });
    if (out.length >= 50) break;
  }
  return out;
}

/** Each event's iCalendar text from a calendar-query REPORT. */
export function calendarDataIn(responses: DavResponse[]): string[] {
  return responses.map((r) => decodeXml(r.props["calendar-data"] ?? "").trim()).filter((t) => t.includes("BEGIN:VCALENDAR"));
}

/** "20261205T000000Z" for CalDAV time-range filters. */
export function davTime(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function calendarQueryBody(from: Date, to: Date): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">
    <c:time-range start="${davTime(from)}" end="${davTime(to)}"/>
  </c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`;
}

// ── Writing tasks to Google ─────────────────────────────────────────────

export type PushTask = { id: string; title: string; due_at: string };

/** Google event ids allow 0-9 and a-v: "sd" + the task's uuid without dashes. */
export function googleEventId(taskId: string): string {
  return `sd${taskId.replace(/-/g, "").toLowerCase()}`;
}

export function taskHash(t: PushTask): string {
  return createHash("sha1").update(`${t.title}\n${new Date(t.due_at).toISOString()}`).digest("hex").slice(0, 12);
}

/** What changed since the last run: tasks to write (new or edited) and ones to take off (done, deleted, undated). */
export function pushPlan(desired: PushTask[], pushed: Record<string, string>, limit = 50): { upsert: PushTask[]; remove: string[] } {
  const want = new Map(desired.map((t) => [t.id, t]));
  const upsert = desired.filter((t) => pushed[t.id] !== taskHash(t)).slice(0, limit);
  const remove = Object.keys(pushed).filter((id) => !want.has(id)).slice(0, limit);
  return { upsert, remove };
}

export function googleTaskEvent(t: PushTask, appUrl: string) {
  const start = new Date(t.due_at);
  const end = new Date(start.getTime() + 15 * 60_000);
  return {
    id: googleEventId(t.id),
    status: "confirmed",
    summary: t.title.slice(0, 300),
    description: `Task in Surfdesk: ${appUrl}/tasks`,
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
    reminders: { useDefault: false, overrides: [] },
    transparency: "transparent",
  };
}
