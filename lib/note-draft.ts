/**
 * Notes that write themselves (Nov 30, 2026): a ready-made draft from a visit, tap-to-fill phrases,
 * and "Same as last time". Plain module (no server imports); tested in scripts/note-draft.test.mts.
 *
 * Privacy: drafts use only this person's own visit and notes. Phrases are a fixed starter list plus
 * an Admin's own list; the team "learns" only how often each phrase is tapped, never from what
 * other clients' notes say. Private task titles are never copied into a note.
 */
import { FORMAT_DEFS, type NoteFormat } from "./write-up-shared.ts";

/** What part of a note a section is, so phrases fit any format. */
export type SectionRole = "what" | "did" | "how" | "plan";

const ROLE: Record<string, SectionRole> = {
  data: "what",
  behavior: "what",
  summary: "what",
  goal: "what",
  intervention: "did",
  assessment: "how",
  response: "how",
  plan: "plan",
  next: "plan",
};
export const roleOf = (sectionKey: string): SectionRole => ROLE[sectionKey] ?? "what";

/** A tap-to-fill phrase. `task` also makes a follow-up task (`days` from today; null = no date). */
export type Phrase = {
  text: string;
  task?: { title: string; days: number | null };
  /** Learned from this user's own notes (lib/note-learning.ts), shown first. */
  mine?: boolean;
};

const NONPROFIT: Record<SectionRole, Phrase[]> = {
  what: [
    { text: "Attended a scheduled meeting." },
    { text: "Walk-in visit." },
    { text: "Phone check-in." },
    { text: "Home visit." },
    { text: "Reviewed progress on goals." },
    { text: "Did not attend (no-show)." },
  ],
  did: [
    { text: "Provided resource referrals." },
    { text: "Helped complete paperwork." },
    { text: "Helped with job search and resume." },
    { text: "Connected with housing resources." },
    { text: "Reviewed budget together." },
    { text: "Provided transportation support." },
  ],
  how: [
    { text: "Engaged and cooperative." },
    { text: "Making steady progress." },
    { text: "Goals met." },
    { text: "Goals partly met." },
    { text: "Needs more support with next steps." },
    { text: "Expressed concerns about housing." },
  ],
  plan: [
    { text: "Follow up in 1 week.", task: { title: "Follow up with {first}", days: 7 } },
    { text: "Follow up in 2 weeks.", task: { title: "Follow up with {first}", days: 14 } },
    { text: "Schedule the next meeting.", task: { title: "Schedule next meeting with {first}", days: null } },
    { text: "Send resource list.", task: { title: "Send {first} the resource list", days: 1 } },
    { text: "Check in by phone in a few days.", task: { title: "Call {first} to check in", days: 3 } },
  ],
};

const BUSINESS: Record<SectionRole, Phrase[]> = {
  what: [
    { text: "Regular appointment." },
    { text: "First visit." },
    { text: "Follow-up visit." },
    { text: "Walk-in." },
    { text: "Rescheduled." },
    { text: "No-show." },
  ],
  did: [{ text: "Completed the service as booked." }, { text: "Went over options and pricing." }],
  how: [{ text: "Happy with the result." }, { text: "Had questions to follow up on." }, { text: "Interested in more services." }],
  plan: [
    { text: "Book the next appointment.", task: { title: "Book next appointment with {first}", days: 1 } },
    { text: "Follow up in 1 week.", task: { title: "Follow up with {first}", days: 7 } },
    { text: "Send a thank-you message.", task: { title: "Send {first} a thank-you", days: 1 } },
    { text: "Send a quote or invoice.", task: { title: "Send {first} a quote or invoice", days: 1 } },
    { text: "Check in next month.", task: { title: "Check in with {first}", days: 30 } },
  ],
};

export type CustomPhrases = Partial<Record<SectionRole, string[]>>;

/** Starter phrases for the audience plus the Admin's own, most-tapped first. */
export function phrasesFor(
  audience: "nonprofit" | "business" | "individual",
  custom: CustomPhrases | null | undefined,
  uses: Record<string, number> = {},
): Record<SectionRole, Phrase[]> {
  const base = audience === "nonprofit" ? NONPROFIT : BUSINESS;
  const out = {} as Record<SectionRole, Phrase[]>;
  for (const role of ["what", "did", "how", "plan"] as SectionRole[]) {
    const own = (custom?.[role] ?? []).map((t) => ({ text: t })).filter((p) => p.text.trim());
    const all = [...own, ...base[role]].filter((p, i, arr) => arr.findIndex((q) => q.text.toLowerCase() === p.text.toLowerCase()) === i);
    out[role] = all
      .map((p, i) => ({ p, i }))
      .sort((a, b) => (uses[b.p.text] ?? 0) - (uses[a.p.text] ?? 0) || a.i - b.i)
      .map((x) => x.p);
  }
  return out;
}

/** Only phrases that really are in the list get counted (so free text never lands in the counts). */
export function knownPhrases(lists: Record<SectionRole, Phrase[]>, used: string[]): string[] {
  const all = new Set(Object.values(lists).flat().map((p) => p.text));
  return [...new Set(used)].filter((t) => all.has(t)).slice(0, 20);
}

/** Admin's list from a textarea: one phrase per line, tidy and capped. */
export function parseCustomPhrases(byRole: Partial<Record<SectionRole, string>>): CustomPhrases {
  const out: CustomPhrases = {};
  for (const role of ["what", "did", "how", "plan"] as SectionRole[]) {
    const lines = (byRole[role] ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/\s+/g, " ").slice(0, 120))
      .filter(Boolean);
    if (lines.length) out[role] = [...new Set(lines)].slice(0, 20);
  }
  return out;
}

export type VisitFacts = {
  firstName: string;
  dateLabel: string;
  service: string | null;
  reason: string | null;
  program: string | null;
  /** The Plan / Next steps of this person's last structured note. */
  lastPlan: string | null;
};

/** A ready-made draft from a visit, in the chosen format. Unknown parts are left for chips or typing. */
export function visitDraft(format: NoteFormat, facts: VisitFacts, audience: "nonprofit" | "business" | "individual"): Record<string, string> {
  const verb = audience === "business" ? `Visit with ${facts.firstName}` : `Met with ${facts.firstName}`;
  const what = (facts.service ?? facts.reason)?.trim();
  const opening = `${verb} on ${facts.dateLabel}${what ? ` for ${what}` : ""}${facts.program ? ` (${facts.program})` : ""}.`;
  const followed = facts.lastPlan ? ` Followed up on the last plan: ${facts.lastPlan.replace(/\s+/g, " ").replace(/\.$/, "")}.` : "";
  const sections: Record<string, string> = {};
  for (const s of FORMAT_DEFS[format].sections) {
    const role = roleOf(s.key);
    if (s.key === "goal") sections[s.key] = facts.lastPlan ? facts.lastPlan.trim() : facts.program ? `Progress in ${facts.program}.` : "";
    else if (role === "what") sections[s.key] = opening + followed;
    else if (role === "did") sections[s.key] = facts.service ? `Provided ${facts.service}.` : "";
    else sections[s.key] = "";
  }
  return sections;
}

/** "Same as last time": the person's last note's sections, mapped onto this format by section or role. */
export function sameAsLast(format: NoteFormat, last: { format: string; sections: Record<string, string> } | null): Record<string, string> | null {
  if (!last) return null;
  const out: Record<string, string> = {};
  const byRole: Partial<Record<SectionRole, string>> = {};
  for (const [k, v] of Object.entries(last.sections)) if (v && !byRole[roleOf(k)]) byRole[roleOf(k)] = v;
  for (const s of FORMAT_DEFS[format].sections) out[s.key] = (last.sections[s.key] ?? byRole[roleOf(s.key)] ?? "").trim();
  return Object.values(out).some(Boolean) ? out : null;
}

/** Sections of a saved note: from its metadata, or read back from the "Label: text" layout. */
export function readSavedSections(content: string, meta: unknown): { format: NoteFormat; sections: Record<string, string> } | null {
  const w = (meta as { writeUp?: { format?: string; sections?: Record<string, string> } } | null)?.writeUp;
  const format = w?.format && w.format in FORMAT_DEFS ? (w.format as NoteFormat) : null;
  if (!format) return null;
  if (w?.sections && typeof w.sections === "object") return { format, sections: w.sections };
  const sections: Record<string, string> = {};
  for (const s of FORMAT_DEFS[format].sections) {
    const m = content.match(new RegExp(`(?:^|\\n)${s.label}: ([\\s\\S]*?)(?=\\n\\n[A-Z][A-Za-z ]+: |$)`));
    if (m) sections[s.key] = m[1].trim() === "Not discussed." ? "" : m[1].trim();
  }
  return { format, sections };
}

/** Append a tapped phrase to a section's text. */
export function addPhrase(current: string, phrase: string): string {
  const t = current.trim();
  if (!t) return phrase;
  if (t.toLowerCase().includes(phrase.toLowerCase())) return t;
  return `${t}${/[.!?]$/.test(t) ? "" : "."} ${phrase}`;
}
