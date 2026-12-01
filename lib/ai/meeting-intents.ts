import { extractDate } from "./date.ts";
import { findMentionedPerson } from "./providers/fallback.ts";
import type { KnownPerson } from "./providers/types.ts";

/**
 * Two spoken/typed patterns the command box handles before the general parser (Nov 30, 2026):
 *  - "Schedule a meeting at 5 o'clock tomorrow" → a calendar event (no one is invited or emailed).
 *  - "I met with Thomas today and he wants to go through with the proposal" → a note on Thomas,
 *    a logged meeting/visit, and a follow-up task (tomorrow 9 AM unless a follow-up day is said).
 * Pure functions (no database), so they're tested directly in scripts/meeting-intents.test.mts.
 */

const EVENT_NOUN = "meeting|call|appointment|appt|session|consult(?:ation)?|lunch|coffee|dinner|breakfast|event|zoom|interview|demo|check-?in";

/** "schedule a meeting…", "set up a call with…", "book an appointment…", "put a meeting on my calendar…". */
const EVENT_LEAD = new RegExp(
  `^(?:(?:please|can you|could you|let'?s|i need to|i want to|i'd like to)\\s+)?(?:schedule|set up|setup|book|add|put|create|plan|arrange|make)\\s+(?:me\\s+)?(?:a|an|my|the)?\\s*(?:new\\s+)?(${EVENT_NOUN})\\b`,
  "i",
);
/** "meeting with Thomas tomorrow at 5" / "call with the landlord Friday at 3". */
const EVENT_BARE = new RegExp(`^(?:(?:a|an)\\s+)?(${EVENT_NOUN})\\s+(?:with|for)\\b`, "i");

/** "I met with…", "talked to…", "had a call with…", "just got off the phone with…". */
const RECAP = new RegExp(
  "^(?:(?:so|ok(?:ay)?|today|yesterday|this (?:morning|afternoon|evening)|earlier(?: today)?|just now),?\\s+)?" +
    "(?:(?:i|we)\\s+)?(?:just\\s+|finally\\s+|already\\s+)?" +
    "(?:met|sat down|talked|spoke|chatted|caught up|checked in|connected|visited|saw|" +
    "had (?:a |an |our )?(?:quick |good |great )?(?:meeting|call|chat|session|consult(?:ation)?|coffee|lunch|appointment|visit|check-?in|phone call|zoom)|" +
    "got off (?:a |the )?(?:call|phone))\\b",
  "i",
);

const clean = (s: string) => s.replace(/\s*o['’]?\s?clock\b/gi, "").replace(/\s+/g, " ").trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type EventIntent = { title: string; startsAt: string; endsAt: string; personId: string | null };

export function detectEvent(input: string, people: KnownPerson[], now: Date, tzOffset: number): EventIntent | null {
  const text = clean(input.replace(/[.!?]+$/, ""));
  const m = text.match(EVENT_LEAD) ?? text.match(EVENT_BARE);
  if (!m) return null;
  const { date, remaining } = extractDate(text, now, tzOffset);
  if (!date) return null; // no day or time said: leave it to the normal task/note handling
  const noun = m[1].toLowerCase().replace(/^appt$/, "appointment").replace(/^checkin$/, "check-in");
  const person = findMentionedPerson(text, people);
  // What's left after the lead words and the date: "with the landlord about the lease".
  const rest = clean(remaining)
    .replace(new RegExp(`^.*?\\b(${EVENT_NOUN})\\b`, "i"), "")
    .replace(/\b(?:on|for|at|in)\s+(?:my|the)\s+calendar\b/i, "")
    .replace(/^\s*(?:at|on|for)\s*$/i, "")
    .trim();
  let title: string;
  if (person) title = `${cap(noun)} with ${person.displayName}`;
  else if (/^(?:with|for|about|re:?)\b/i.test(rest)) title = `${cap(noun)} ${rest}`;
  else title = cap(noun);
  title = title.replace(/\s+(?:at|on|for)$/i, "").slice(0, 160);
  const startsAt = date;
  const endsAt = new Date(new Date(date).getTime() + 60 * 60_000).toISOString();
  return { title, startsAt, endsAt, personId: person?.id ?? null };
}

export type RecapIntent = {
  personId: string | null;
  /** A name to find or add when the person isn't on file yet ("met with Jordan Blake"). */
  name: string | null;
  note: string;
  /** How many days ago the meeting was (0 today, 1 yesterday). */
  daysAgo: number;
  taskTitle: string;
  taskDueAt: string;
};

/** Tomorrow at 9 AM in the user's local time. */
function tomorrowMorning(now: Date, tzOffset: number): string {
  return extractDate("tomorrow at 9am", now, tzOffset).date!;
}

export function detectRecap(input: string, people: KnownPerson[], now: Date, tzOffset: number): RecapIntent | null {
  const text = input.trim();
  if (!RECAP.test(text)) return null;
  const person = findMentionedPerson(text, people);
  // A new name: the capitalized words right after "with"/"to" ("met with Jordan Blake today").
  const newName = person
    ? null
    : (text.match(/\b(?:with|to)\s+([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)/)?.[1] ?? null);
  if (!person && !newName) return null;
  const who = person?.displayName ?? newName!;
  const daysAgo = /\byesterday\b/i.test(text) ? 1 : 0;

  // The gist for the follow-up: what they want/need/said ("wants to go through with the proposal").
  const gist = text
    .match(/\b(?:he|she|they|who)\s+((?:really\s+|now\s+|still\s+)?(?:wants?|needs?|would like|asked|is (?:ready|interested|thinking)|said|agreed|decided|is going|plans?)\b.*)$/i)?.[1]
    ?.replace(/[.!?]+$/, "")
    .replace(/\band (?:i|we) (?:need|have|should|will|'ll)\b.*$/i, "")
    .trim();
  const followText = text.match(/\bfollow(?:\s|-)?up\b(.*)$/i)?.[1] ?? "";
  const followDate = followText ? extractDate(followText, now, tzOffset).date : null;
  const firstName = person?.firstName ?? who.split(" ")[0];
  const taskTitle = (gist ? `Follow up with ${firstName}: ${gist}` : `Follow up with ${who}`).slice(0, 120);

  return {
    personId: person?.id ?? null,
    name: person ? null : who,
    note: text,
    daysAgo,
    taskTitle,
    taskDueAt: followDate ?? tomorrowMorning(now, tzOffset),
  };
}

/**
 * "Check in Maria", "check Maria in", "log a visit with Maria", "Maria is here", "Maria came in":
 * log a visit/check-in now (Dec 1, 2026). Not when a future time is said ("check-in with Maria
 * tomorrow at 3" stays a calendar event), and not "I checked in with…" (that's a recap, above).
 */
const CHECKIN_LEAD = /^(?:please\s+)?(?:check[\s-]?in\b|(?:log|record|add|mark)\s+(?:a\s+|an\s+|the\s+)?(?:visit|check[\s-]?in|meeting|session|appointment)\b|check\s+[A-Z][\w'’-]*(?:\s+[A-Z][\w'’-]*)?\s+in\b)/i;
const CHECKIN_ARRIVAL = /\b(?:is here|are here|came in|just arrived|has arrived|arrived|showed up|walked in|checked in)\b/i;

export type CheckInIntent = { personId: string | null; name: string | null };

export function detectCheckIn(input: string, people: KnownPerson[], now: Date, tzOffset: number): CheckInIntent | null {
  const text = input.trim().replace(/[.!]+$/, "");
  if (/^(?:i|we)\b/i.test(text)) return null; // "I checked in with Maria…" is a recap
  // "Check in with Maria" / "check in on the order" means follow up (a task), not "she's here now".
  if (/^(?:please\s+)?check[\s-]?in\s+(?:with|on|about)\b/i.test(text)) return null;
  const lead = CHECKIN_LEAD.test(text);
  if (!lead && !CHECKIN_ARRIVAL.test(text)) return null;
  const when = extractDate(text, now, tzOffset).date;
  if (when && new Date(when).getTime() > now.getTime() + 15 * 60_000) return null; // later = calendar, not a visit now
  const person = findMentionedPerson(text, people);
  if (person) return { personId: person.id, name: null };
  if (!lead) return null; // "Someone is here" with no known name: not enough to act on
  // A new name: capitalized words after the lead ("check in Jordan Blake", "log a visit with Jordan").
  const name = text
    .replace(CHECKIN_LEAD, "")
    .trim()
    .replace(/^(?:with|for)\s+/i, "")
    .match(/^([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)/)?.[1] ?? null;
  return name ? { personId: null, name } : null;
}
