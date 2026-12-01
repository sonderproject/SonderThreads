/**
 * Notes that get smarter with use (Dec 1, 2026). Plain module (no server calls) so it can be tested.
 *
 * - Learned phrases: the clauses you write in your notes, remembered per user with how many different
 *   people you've used each one for. A phrase is offered as a tap-to-add chip only once you've used it
 *   for at least LEARN_MIN_PEOPLE different people and it holds no name from your People list, so what
 *   comes back is your way of writing, never one client's details in another client's note.
 * - Usual follow-ups: tasks you keep setting for different people a similar number of days out
 *   ("Check in with {first}" 14 days later), offered for the next note with one tap.
 */
import type { SectionRole } from "./note-draft.ts";

export const LEARN_MIN_PEOPLE = 3;
export const LEARNED_PER_ROLE = 4;
export const MAX_PHRASES_PER_NOTE = 12;

export type LearnedRow = { role: SectionRole; phrase: string; people: number; uses: number };

/** Clauses worth remembering from a saved note: 3 to 12 words, under 80 characters, cleaned up. */
export function learnablePhrases(sections: { role: SectionRole; text: string }[]): { role: SectionRole; phrase: string }[] {
  const out: { role: SectionRole; phrase: string }[] = [];
  const seen = new Set<string>();
  for (const { role, text } of sections) {
    // A clause holding a link or an email address is dropped whole ("example.com" never leaves a stray "com…").
    for (const piece of text.replace(/https?:\/\/\S+|\S+@\S+/gi, "\u0001").split(/[\n.;!?]+/)) {
      if (piece.includes("\u0001")) continue;
      const phrase = piece.replace(/\s+/g, " ").trim().replace(/^[-*•,:\s]+|[,:\s]+$/g, "");
      const words = phrase.split(" ").filter(Boolean).length;
      if (words < 3 || words > 12 || phrase.length > 80) continue;
      if (/\d{3,}|@|https?:/i.test(phrase)) continue; // phone numbers, emails, links: never patterns
      const key = `${role}:${phrase.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ role, phrase: phrase[0].toUpperCase() + phrase.slice(1) });
      if (out.length >= MAX_PHRASES_PER_NOTE) return out;
    }
  }
  return out;
}

/** Name words (3+ letters) from the user's People list, for keeping client details out of chips. */
export function nameWords(names: string[]): Set<string> {
  const out = new Set<string>();
  for (const n of names) for (const w of n.toLowerCase().split(/[^\p{L}'-]+/u)) if (w.length >= 3) out.add(w);
  return out;
}

/** The learned phrases to offer, per section role: used for enough different people, no names, not already listed. */
export function offerLearned(rows: LearnedRow[], names: Set<string>, alreadyListed: Set<string>): Record<SectionRole, string[]> {
  const out: Record<SectionRole, string[]> = { what: [], did: [], how: [], plan: [] };
  const sorted = [...rows].sort((a, b) => b.uses - a.uses || b.people - a.people);
  for (const row of sorted) {
    if (row.people < LEARN_MIN_PEOPLE || out[row.role].length >= LEARNED_PER_ROLE) continue;
    const lower = row.phrase.toLowerCase();
    if (alreadyListed.has(lower)) continue;
    if (lower.split(/[^\p{L}'-]+/u).some((w) => names.has(w))) continue;
    out[row.role].push(row.phrase);
  }
  return out;
}

export type PastTask = { title: string; personId: string; firstName: string; displayName: string; days: number };
export type UsualFollowUp = { title: string; days: number; people: number };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A task title with the person's name swapped for {first}, so the same habit matches across people. */
export function genericTitle(t: Pick<PastTask, "title" | "firstName" | "displayName">): string {
  let title = t.title.trim();
  for (const name of [t.displayName, t.firstName].filter((n) => n && n.length >= 2)) {
    title = title.replace(new RegExp(`\\b${escape(name)}(?:'s)?\\b`, "gi"), (m) => (m.toLowerCase().endsWith("'s") ? "{first}'s" : "{first}"));
  }
  return title.replace(/\s+/g, " ");
}

/** Follow-ups you set for at least LEARN_MIN_PEOPLE people, with the usual number of days, for this person. */
export function usualFollowUps(tasks: PastTask[], firstName: string, openTitles: string[], limit = 3): UsualFollowUp[] {
  const groups = new Map<string, { people: Set<string>; days: number[] }>();
  for (const t of tasks) {
    if (t.days < 0 || t.days > 180) continue;
    const key = genericTitle(t);
    if (!key.includes("{first}") && key.split(" ").length < 2) continue;
    const g = groups.get(key.toLowerCase()) ?? { people: new Set(), days: [] };
    if (!groups.has(key.toLowerCase())) groups.set(key.toLowerCase(), g);
    g.people.add(t.personId);
    g.days.push(t.days);
    (g as { title?: string }).title ??= key;
  }
  const open = new Set(openTitles.map((t) => t.toLowerCase()));
  return [...groups.values()]
    .filter((g) => g.people.size >= LEARN_MIN_PEOPLE)
    .map((g) => {
      const days = [...g.days].sort((a, b) => a - b)[Math.floor((g.days.length - 1) / 2)];
      const title = ((g as { title?: string }).title ?? "").replace(/\{first\}/g, firstName);
      return { title, days, people: g.people.size };
    })
    .filter((f) => f.title && !open.has(f.title.toLowerCase()))
    .sort((a, b) => b.people - a.people)
    .slice(0, limit);
}

/** What the AI draft may know about this one person (their own goal, last note, open tasks), kept short. */
export function clientContextText(c: { goal: string | null; lastNote: { date: string; text: string } | null; openTasks: string[] }): string | null {
  const lines: string[] = [];
  if (c.goal) lines.push(`Goal: ${c.goal}`);
  if (c.lastNote) lines.push(`Last note (${c.lastNote.date}): ${c.lastNote.text.replace(/\s+/g, " ").slice(0, 500)}`);
  if (c.openTasks.length) lines.push(`Open follow-ups: ${c.openTasks.slice(0, 5).join("; ")}`);
  return lines.length ? lines.join("\n") : null;
}
