/**
 * Small helpers that save taps on the note page (Dec 8, 2026):
 *   suggestPerson  the note mentions someone in People → offer to link it in one tap
 *   looksLikeTask  the line reads like a to-do → show a "Task?" hint at its end
 * Plain rules, no AI, nothing sent anywhere. Tested in scripts/note-smart.test.mts.
 */
import { extractDate } from "./ai/date.ts";

export type NamedPerson = { id: string; label: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const said = (text: string, name: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "iu").test(text);

/**
 * The one person the note is clearly about: a full name it mentions, or a first name only one person has
 * (3+ letters). Several fits, or none → null; it never guesses.
 */
export function suggestPerson(text: string, people: NamedPerson[]): NamedPerson | null {
  if (!text.trim() || !people.length) return null;
  const full = people.filter((p) => p.label.trim().includes(" ") && said(text, p.label.trim()));
  if (full.length) return full.length === 1 ? full[0] : null;
  const byFirst = new Map<string, NamedPerson[]>();
  for (const p of people) {
    const first = p.label.trim().split(/\s+/)[0]?.toLowerCase();
    if (first && first.length >= 3) byFirst.set(first, [...(byFirst.get(first) ?? []), p]);
  }
  const hits = [...byFirst.entries()].filter(([first]) => said(text, first));
  if (hits.length !== 1 || hits[0][1].length !== 1) return null;
  return hits[0][1][0];
}

const TODO_START =
  /^(call|text|email|e-mail|send|book|schedule|follow up|followup|remind|pay|buy|order|ask|check|confirm|finish|submit|reply|review|prepare|draft|pick up|drop off|renew|update|cancel|meet|invite)\b/i;

/** A line that reads like a to-do: starts with an action word, or says when ("…Friday", "tomorrow at 9"). */
export function looksLikeTask(line: string, now = new Date(), tz = now.getTimezoneOffset()): boolean {
  const text = line
    .replace(/→ task\s*$/, "")
    .replace(/^\s*([-*•]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,3}\s+)/, "")
    .replace(/\*\*|__/g, "")
    .trim();
  if (text.split(/\s+/).length < 2 || text.length > 160 || /→ task\s*$/.test(line)) return false;
  if (TODO_START.test(text)) return true;
  return extractDate(text, now, tz).date != null;
}
