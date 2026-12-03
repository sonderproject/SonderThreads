/**
 * Reading a quick-add box (calendar add box, New task, the + menu's task) the way the command box
 * reads a sentence (Dec 3, 2026). The free word rules run first and answer most titles at once
 * ("Poinsettia Bowl at 2pm", "Call Sam Friday", "Standup every Monday at 9"). Only when they find
 * nothing but the words still sound like a date or time ("lunch with Sam the day after the bowl
 * game") does lib/actions/quick-add.ts ask the AI, through takeQuota. Plain module so it can be
 * tested: scripts/quick-add.test.mts.
 */
import { extractRecurrence, readWhen } from "./ai/date.ts";

export type QuickRecurrence = "daily" | "weekly" | "monthly";
export type QuickTime = { h: number; m: number };
export type QuickRead = {
  title: string;
  /** Local date "YYYY-MM-DD" the text names, or null (the form's own day stays). */
  day: string | null;
  time: QuickTime | null;
  recurrence: QuickRecurrence | null;
  /** A person's name the AI heard; the rules never set it. */
  person: string | null;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The free rules: recurrence, then day and time, stripped from the title. */
export function quickAddRules(text: string, now: Date, tzOffset: number): QuickRead {
  const original = text.replace(/\s+/g, " ").trim();
  const r = extractRecurrence(original);
  const w = readWhen(r.remaining, now, tzOffset);
  const title = w.remaining || r.remaining.trim() || original;
  return { title, day: w.day, time: w.time, recurrence: r.recurrence, person: null };
}

export function rulesFound(read: QuickRead): boolean {
  return Boolean(read.day || read.time || read.recurrence);
}

/**
 * Words that hint at a date or time the rules didn't catch: relative days ("the day after"),
 * parts of the day, holidays, events, numbers, common misspellings. Plain titles ("Call Marcus
 * about interview") never reach the AI.
 */
const DATED = new RegExp(
  [
    "\\d",
    "\\b(?:day|days|week|weeks|weekend|month|months|year|years|morning|afternoon|evening|night|midnight|o'?clock)\\b",
    "\\b(?:before|after|until|till|since|during|ahead of)\\s+(?:the|my|our|his|her|their|\\w+'s)\\b",
    "\\b(?:christmas|xmas|thanksgiving|easter|halloween|new year'?s?|valentine'?s?|memorial day|labor day|independence day|fourth of july|eve)\\b",
    "\\b(?:tmrw|tmr|tmrrw|tomorow|tommorow|tommorrow|2morrow|tonite|2nite|wknd|nxt)\\b",
    "\\b(?:first|second|third|last)\\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|day)\\b",
  ].join("|"),
  "i",
);

export function looksDated(text: string): boolean {
  return DATED.test(text);
}

/** True when the AI is worth asking: the rules found nothing, but the words sound dated. */
export function needsAi(text: string, rules: QuickRead): boolean {
  return !rulesFound(rules) && text.trim().length >= 6 && looksDated(text);
}

function wallToday(now: Date, tzOffset: number): Date {
  return new Date(now.getTime() - tzOffset * 60_000);
}

export function buildQuickAddPrompt(input: {
  text: string;
  pickedDay: string | null;
  now: Date;
  tzOffset: number;
}): { system: string; user: string } {
  const wall = wallToday(input.now, input.tzOffset);
  const today = `${wall.toISOString().slice(0, 10)} (${WEEKDAYS[wall.getUTCDay()]}), local time ${wall.toISOString().slice(11, 16)}`;
  const system = [
    "You read one line a user typed into an organizer's quick-add box and split it into fields.",
    'Reply with JSON only: {"title": string, "date": "YYYY-MM-DD" | null, "time": "HH:MM" | null, "recurrence": "daily" | "weekly" | "monthly" | null, "person": string | null}.',
    "Rules:",
    "- title: the line with the date, time and repeat words removed, in the user's own words. Never add words.",
    "- date: only when the line clearly names a day you can resolve from today (\"the day after tomorrow\", \"next weekend\" = the coming Saturday, \"Christmas Eve\", a well-known event whose date you are sure of this season). Otherwise null. Never guess.",
    "- time: only when the line gives one (\"at 3\" means 15:00 unless it says morning; \"lunch\" alone is not a time). Otherwise null.",
    "- recurrence: only for clear repeats (\"every day\", \"weekly\"). Otherwise null.",
    "- person: a person's name the line is about or with (\"lunch with Sam\" → \"Sam\"), else null. Never a company or event.",
    "- Dates are the user's local dates, from today to one year ahead.",
  ].join("\n");
  const user = [
    `Today: ${today}`,
    input.pickedDay ? `The day already picked in the form: ${input.pickedDay}` : "No day is picked in the form.",
    "Line:",
    input.text.slice(0, 300),
  ].join("\n");
  return { system, user };
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "");
  return text && text.length <= max ? text : null;
}

/** Checks every field of the AI's reply; anything it can't trust falls back to the rules' answer. */
export function coerceQuickAdd(raw: unknown, fallback: QuickRead, opts: { now: Date; tzOffset: number }): QuickRead {
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as Record<string, unknown>;
  const today = wallToday(opts.now, opts.tzOffset).toISOString().slice(0, 10);
  const yearOut = wallToday(new Date(opts.now.getTime() + 366 * 86_400_000), opts.tzOffset).toISOString().slice(0, 10);

  let day: string | null = null;
  if (typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
    const [y, m, d] = r.date.split("-").map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    const real = check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
    if (real && r.date >= today && r.date <= yearOut) day = r.date;
  }

  let time: QuickTime | null = null;
  if (typeof r.time === "string" && /^\d{1,2}:\d{2}$/.test(r.time)) {
    const [h, m] = r.time.split(":").map(Number);
    if (h <= 23 && m <= 59) time = { h, m };
  }

  const recurrence = r.recurrence === "daily" || r.recurrence === "weekly" || r.recurrence === "monthly" ? r.recurrence : null;
  // A title the AI shortened is kept only if it's still there; an empty or invented-looking one isn't.
  const title = cleanText(r.title, 200) ?? fallback.title;
  const person = cleanText(r.person, 80);

  if (!day && !time && !recurrence) return { ...fallback, person: person ?? fallback.person };
  return { title, day, time, recurrence, person };
}

/**
 * The due moment, built on the device (its own clock and daylight-saving rules). The text's day
 * wins over the form's day only when the text names one. A time with no day at all means today,
 * or tomorrow once that time has passed. A day with no time is all-day (local midnight) unless the
 * form has a default hour (the calendar's add box: 9 AM).
 */
export function quickDueAt(
  read: Pick<QuickRead, "day" | "time">,
  pickedDay: string | null,
  opts: { defaultHour?: number | null; now?: Date } = {},
): string | null {
  const now = opts.now ?? new Date();
  const day = read.day ?? pickedDay;
  if (day) {
    const [y, m, d] = day.split("-").map(Number);
    const time = read.time ?? (opts.defaultHour != null ? { h: opts.defaultHour, m: 0 } : null);
    return new Date(y, m - 1, d, time?.h ?? 0, time?.m ?? 0, 0).toISOString();
  }
  if (!read.time) return null;
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), read.time.h, read.time.m, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at.toISOString();
}
