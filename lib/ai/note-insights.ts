/**
 * The AI read of a new note (Dec 1, 2026): it reads a note the way an assistant would and pulls out
 * what should happen next, e.g. "coming back tomorrow, getting a phone" → "Cristian coming in"
 * tomorrow and "Get Cristian's new phone number". Clear, dated items become tasks with an Undo;
 * the rest are one-tap suggestions; a stated goal fills an empty profile Goal. Plain module (no
 * server or AI calls) so it can be tested: lib/actions/notes.ts sends the prompt and passes the
 * reply to coerceNoteInsights, which checks every field and drops anything it can't trust.
 */

export const MAX_INSIGHT_TASKS = 3;

export type InsightTask = { title: string; dueAt: string | null; sure: boolean };
export type NoteInsights = { tasks: InsightTask[]; goal: string | null };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The user's wall-clock "now" from the browser's getTimezoneOffset() (minutes, UTC minus local). */
function wallNow(now: Date, tzOffset: number): Date {
  return new Date(now.getTime() - tzOffset * 60_000);
}

export function buildNoteInsightPrompt(input: {
  note: string;
  personName: string | null;
  now: Date;
  tzOffset: number;
}): { system: string; user: string } {
  const wall = wallNow(input.now, input.tzOffset);
  const today = `${wall.toISOString().slice(0, 10)} (${WEEKDAYS[wall.getUTCDay()]}), local time ${wall.toISOString().slice(11, 16)}`;
  const system = [
    "You are the assistant inside an organizer app. The user just saved a note. Decide what they will",
    "want to remember or do because of it, the way a sharp assistant would, and nothing more.",
    "Reply with JSON only: {\"tasks\": [{\"title\": string, \"date\": \"YYYY-MM-DD\" | null, \"time\": \"HH:MM\" | null, \"sure\": boolean}], \"goal\": string | null}.",
    "Rules:",
    `- At most ${MAX_INSIGHT_TASKS} tasks. Usually 0 or 1. Return {"tasks": [], "goal": null} when nothing needs doing.`,
    "- Only what the note says or clearly implies. Never invent people, places, times or facts.",
    "- Someone coming in, visiting, calling or meeting at a time: a task titled like \"Maria coming in\" or \"Call with Maria\" on that date.",
    "- Something to get or check next time (a new phone number, a document, a payment): a short task for that same date, e.g. \"Get Maria's new phone number\".",
    "- Things the user said they will do: a short imperative task (\"Send Maria the quote\").",
    "- Dates are the user's local dates. Resolve \"tomorrow\", \"Friday\", \"next week\" (next Monday) from today. Use null when there's no date.",
    "- time only when the note gives one (\"at 3\" means 15:00 unless it says morning).",
    "- sure: true only when the note clearly says it will happen on that date; false for maybes, wishes and ideas.",
    "- goal: the person's longer-term aim in under 10 words (\"Get his guard card\") when the note states one, else null.",
    "- Titles under 80 characters, plain words, the person's first name, no quotes, no emoji.",
    "- Never medical, diagnostic or legal advice; never contact anyone.",
  ].join("\n");
  const user = [
    `Today: ${today}`,
    input.personName ? `The note is about: ${input.personName}` : "The note isn't about a specific person.",
    "Note:",
    input.note.slice(0, 4000),
  ].join("\n");
  return { system, user };
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "");
  return text && text.length <= max ? text : null;
}

/** Turns the AI's local date (and optional time, 9 AM by default) into an instant, within the next year. */
function dueInstant(date: unknown, time: unknown, now: Date, tzOffset: number): string | null {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  let hour = 9;
  let minute = 0;
  if (typeof time === "string" && /^\d{1,2}:\d{2}$/.test(time)) {
    [hour, minute] = time.split(":").map(Number);
    if (hour > 23 || minute > 59) return null;
  }
  const wallMs = Date.UTC(y, m - 1, d, hour, minute);
  const check = new Date(wallMs);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  const at = wallMs + tzOffset * 60_000;
  const today = wallNow(now, tzOffset).toISOString().slice(0, 10);
  if (date < today || at > now.getTime() + 366 * 86_400_000) return null;
  return new Date(at).toISOString();
}

/** Checks every field of the AI's reply; anything malformed is dropped, never guessed. */
export function coerceNoteInsights(raw: unknown, opts: { now: Date; tzOffset: number }): NoteInsights {
  const empty: NoteInsights = { tasks: [], goal: null };
  if (!raw || typeof raw !== "object") return empty;
  const obj = raw as { tasks?: unknown; goal?: unknown };
  const tasks: InsightTask[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(obj.tasks) ? obj.tasks : []) {
    if (tasks.length >= MAX_INSIGHT_TASKS || !item || typeof item !== "object") continue;
    const t = item as { title?: unknown; date?: unknown; time?: unknown; sure?: unknown };
    const title = cleanText(t.title, 120);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const dueAt = dueInstant(t.date, t.time, opts.now, opts.tzOffset);
    tasks.push({ title, dueAt, sure: t.sure === true && dueAt !== null });
  }
  return { tasks, goal: cleanText(obj.goal, 120) };
}
