import { isValidTimeZone, zoneOffsetMs } from "@/lib/tz";
import type { InviteEvent } from "@/lib/calendar-invite-types";

export type InviteMethod = "REQUEST" | "CANCEL";
export const PRIVATE_INVITE_SUMMARY = "Surfdesk calendar invitation";

function utc(at: Date): string {
  return at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function wall(at: Date, offset: number): string {
  return utc(new Date(at.getTime() + offset)).slice(0, -1);
}

function offsetText(offset: number): string {
  const seconds = Math.abs(offset) / 1000;
  return (offset < 0 ? "-" : "+") + [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60]
    .map((value) => String(value).padStart(2, "0")).join("") + (seconds % 60 ? String(seconds % 60).padStart(2, "0") : "");
}

const timezoneCache = new Map<string, string[]>();

/** Describe the actual offsets and transitions around this event for calendar clients without IANA data. */
function timezoneLines(tz: string, year: number): string[] {
  const key = `${tz}:${year}`;
  const cached = timezoneCache.get(key);
  if (cached) return cached;
  const start = Date.UTC(year - 1, 0, 1);
  const end = Date.UTC(year + 2, 0, 1);
  const day = 86_400_000;
  const lines = ["BEGIN:VTIMEZONE", `TZID:${tz}`];
  const add = (at: number, from: number, to: number) => {
    const kind = from < to ? "DAYLIGHT" : "STANDARD";
    lines.push(`BEGIN:${kind}`, `DTSTART:${wall(new Date(at), from)}`, `TZOFFSETFROM:${offsetText(from)}`,
      `TZOFFSETTO:${offsetText(to)}`, `END:${kind}`);
  };
  let from = zoneOffsetMs(new Date(start), tz);
  add(start, from, from);
  for (let probe = start + day; probe <= end; probe += day) {
    const to = zoneOffsetMs(new Date(probe), tz);
    if (to === from) continue;
    let lo = (probe - day) / 1000;
    let hi = probe / 1000;
    while (hi - lo > 1) {
      const middle = Math.floor((lo + hi) / 2);
      if (zoneOffsetMs(new Date(middle * 1000), tz) === from) lo = middle;
      else hi = middle;
    }
    add(hi * 1000, from, to);
    from = to;
  }
  lines.push("END:VTIMEZONE");
  if (timezoneCache.size >= 64) timezoneCache.clear();
  timezoneCache.set(key, lines);
  return lines;
}

function fold(line: string): string {
  let out = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      out += "\r\n ";
      bytes = 1;
    }
    out += char;
    bytes += size;
  }
  return out;
}

function mailbox(email: string): string {
  if (!/^[^\s@<>:;,"\\]+@[^\s@<>:;,"\\]+$/.test(email)) throw new Error("Invalid calendar email address.");
  return `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
}

function zoneLines(timezone: string) {
  const tz = isValidTimeZone(timezone)
    ? new Intl.DateTimeFormat("en", { timeZone: timezone }).resolvedOptions().timeZone
    : "UTC";
  const dateLine = (name: string, date: Date) => {
    const offset = zoneOffsetMs(date, tz);
    const before = zoneOffsetMs(new Date(date.getTime() - 86_400_000), tz);
    // RFC 5545 interprets an ambiguous wall time as its first occurrence.
    if (tz === "UTC" || (before > offset && zoneOffsetMs(new Date(date.getTime() - (before - offset)), tz) === before)) {
      return `${name}:${utc(date)}`;
    }
    return `${name};TZID=${tz}:${wall(date, offset)}`;
  };
  return { tz, dateLine };
}

/** RFC 5545 text value: escape backslashes, separators and line breaks. */
function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * A plain calendar file for "Add to Apple / Outlook calendar" on the guest and share pages.
 * The person asked for it from a page that already shows the details, so it carries the real
 * title, place and notes (unlike the emailed attachment), and no attendees.
 */
export function makeEventDownloadIcs(
  event: Pick<InviteEvent, "id" | "sequence" | "title" | "description" | "location" | "startsAt" | "endsAt" | "timezone">,
  now = new Date(),
): string {
  const start = new Date(event.startsAt);
  const { tz, dateLine } = zoneLines(event.timezone);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Surfdesk//Calendar Invites//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...(tz === "UTC" ? [] : timezoneLines(tz, start.getUTCFullYear())),
    "BEGIN:VEVENT", `UID:${event.id}@thesurfdesk.app`, `SEQUENCE:${event.sequence}`, `DTSTAMP:${utc(now)}`,
    dateLine("DTSTART", start), dateLine("DTEND", new Date(event.endsAt)),
    `SUMMARY:${icsText(event.title)}`,
    ...(event.location ? [`LOCATION:${icsText(event.location)}`] : []),
    ...(event.description ? [`DESCRIPTION:${icsText(event.description)}`] : []),
    "STATUS:CONFIRMED", "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT15M", `DESCRIPTION:${icsText(event.title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

/** Google Calendar link with the real details, for pages that already show them. */
export function googleEventUrl(event: Pick<InviteEvent, "title" | "description" | "location" | "startsAt" | "endsAt" | "timezone">): string {
  const params = new URLSearchParams({
    action: "TEMPLATE", text: event.title, ctz: event.timezone,
    dates: `${utc(new Date(event.startsAt))}/${utc(new Date(event.endsAt))}`,
  });
  if (event.location) params.set("location", event.location);
  if (event.description) params.set("details", event.description);
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** One private iTIP attachment per recipient. Event details stay on its private RSVP page. */
export function makeCalendarInviteIcs(
  event: InviteEvent,
  organizer: string,
  attendee: string,
  method: InviteMethod,
  now = new Date(),
): string {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const { tz, dateLine } = zoneLines(event.timezone);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Surfdesk//Calendar Invites//EN", "CALSCALE:GREGORIAN", `METHOD:${method}`,
    ...(tz === "UTC" ? [] : timezoneLines(tz, start.getUTCFullYear())),
    "BEGIN:VEVENT", `UID:${event.id}@thesurfdesk.app`, `SEQUENCE:${event.sequence}`, `DTSTAMP:${utc(now)}`,
    dateLine("DTSTART", start), dateLine("DTEND", end),
    `SUMMARY:${PRIVATE_INVITE_SUMMARY}`, `ORGANIZER:${mailbox(organizer)}`, `ATTENDEE;RSVP=TRUE:${mailbox(attendee)}`,
    ...(method === "CANCEL" ? ["STATUS:CANCELLED"] : [
      "STATUS:CONFIRMED", "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT15M",
      `DESCRIPTION:${PRIVATE_INVITE_SUMMARY}`, "END:VALARM",
    ]),
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

export function googleInviteUrl(event: Pick<InviteEvent, "startsAt" | "endsAt" | "timezone">): string {
  const params = new URLSearchParams({
    action: "TEMPLATE", text: PRIVATE_INVITE_SUMMARY, ctz: event.timezone,
    dates: `${utc(new Date(event.startsAt))}/${utc(new Date(event.endsAt))}`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
