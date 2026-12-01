/**
 * "Write it up" (Nov 30, 2026): turn a rough recap into a structured note, reviewed before saving.
 * Formats: DAP, BIRP, GIRP (social services) and a plain Visit summary (businesses, individuals).
 * No SOAP/clinical format on purpose: Surfdesk isn't set up for health records (owner's decision).
 * Plain module (no server imports) so it's tested in scripts/write-up.test.mts.
 */
export type NoteFormat = "dap" | "birp" | "girp" | "summary";
export const NOTE_FORMATS: NoteFormat[] = ["dap", "birp", "girp", "summary"];

export type FormatDef = { key: NoteFormat; label: string; short: string; sections: { key: string; label: string; hint: string }[] };

export const FORMAT_DEFS: Record<NoteFormat, FormatDef> = {
  dap: {
    key: "dap",
    label: "DAP (Data, Assessment, Plan)",
    short: "DAP",
    sections: [
      { key: "data", label: "Data", hint: "What happened and what the person said, facts only." },
      { key: "assessment", label: "Assessment", hint: "Your read on how they're doing and their progress." },
      { key: "plan", label: "Plan", hint: "Next steps, who does what, and when." },
    ],
  },
  birp: {
    key: "birp",
    label: "BIRP (Behavior, Intervention, Response, Plan)",
    short: "BIRP",
    sections: [
      { key: "behavior", label: "Behavior", hint: "What the person said or did; how they presented." },
      { key: "intervention", label: "Intervention", hint: "What you did or offered." },
      { key: "response", label: "Response", hint: "How they responded." },
      { key: "plan", label: "Plan", hint: "Next steps and when." },
    ],
  },
  girp: {
    key: "girp",
    label: "GIRP (Goal, Intervention, Response, Plan)",
    short: "GIRP",
    sections: [
      { key: "goal", label: "Goal", hint: "The goal this meeting worked on." },
      { key: "intervention", label: "Intervention", hint: "What you did or offered." },
      { key: "response", label: "Response", hint: "How they responded and any progress." },
      { key: "plan", label: "Plan", hint: "Next steps and when." },
    ],
  },
  summary: {
    key: "summary",
    label: "Visit summary",
    short: "Summary",
    sections: [
      { key: "summary", label: "What happened", hint: "What you did together and anything important they said." },
      { key: "next", label: "Next steps", hint: "What happens next and when." },
    ],
  },
};

export function isNoteFormat(v: unknown): v is NoteFormat {
  return typeof v === "string" && (NOTE_FORMATS as string[]).includes(v);
}

/** Nonprofits default to DAP; businesses and individuals to a plain visit summary. */
export function defaultFormat(audience: "nonprofit" | "business" | "individual", orgDefault?: string | null): NoteFormat {
  if (isNoteFormat(orgDefault)) return orgDefault;
  return audience === "nonprofit" ? "dap" : "summary";
}

export type WriteUpDraft = { sections: Record<string, string>; followUps: { title: string; due: string | null }[] };

export function buildWriteUpPrompt(input: {
  format: NoteFormat;
  rough: string;
  personName: string;
  /** User's local date, YYYY-MM-DD and weekday. */
  today: string;
  /** This person's own goal, last note and open follow-ups (lib/note-learning.ts clientContextText), if any. */
  context?: string | null;
}): { system: string; user: string } {
  const def = FORMAT_DEFS[input.format];
  const sections = def.sections.map((s) => `"${s.key}": ${s.label}: ${s.hint}`).join("\n");
  const system = `You write clear, professional notes from a staff member's rough recap of a meeting with ${input.personName}.
Format: ${def.label}. Sections:
${sections}
Rules:
- Use only facts in the recap. Never invent details, diagnoses, quotes, times or names. If a section has nothing, write "Not discussed."
- Plain, respectful, objective language. Third person ("${input.personName.split(" ")[0]} said…"). Short sentences. No medical or clinical diagnoses.
- Also list follow-up tasks the recap implies (things the staff member should do), each with a short imperative title and a due date (YYYY-MM-DD) only if one was said or clearly implied ("next week" = 7 days after today). Today is ${input.today}.
${input.context ? `What you already know about ${input.personName.split(" ")[0]} from their own record. Use it only to connect today's recap to their story (progress on their goal, open follow-ups, what changed since last time); never present it as something that happened today, and leave out anything the recap doesn't touch:\n${input.context}\n` : ""}Return ONLY JSON: {"sections":{${def.sections.map((s) => `"${s.key}":string`).join(",")}},"followUps":[{"title":string,"due":"YYYY-MM-DD"|null}]}`;
  return { system, user: input.rough.slice(0, 6000) };
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\r/g, "").slice(0, max) : "");

/** Checks the AI's answer; unknown sections are dropped, follow-ups capped at 5. */
export function coerceWriteUp(raw: unknown, format: NoteFormat): WriteUpDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { sections?: unknown; followUps?: unknown };
  const src = obj.sections && typeof obj.sections === "object" ? (obj.sections as Record<string, unknown>) : {};
  const sections: Record<string, string> = {};
  for (const s of FORMAT_DEFS[format].sections) sections[s.key] = clip(src[s.key], 3000);
  if (!Object.values(sections).some((t) => t && t !== "Not discussed.")) return null;
  const followUps = (Array.isArray(obj.followUps) ? obj.followUps : [])
    .map((f) => {
      const o = (f ?? {}) as { title?: unknown; due?: unknown };
      const title = clip(o.title, 160);
      const due = typeof o.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.due) ? o.due : null;
      return title ? { title, due } : null;
    })
    .filter(Boolean)
    .slice(0, 5) as WriteUpDraft["followUps"];
  return { sections, followUps };
}

/** Without AI: the recap goes in the first section so nothing is lost, and the rest is left to fill in. */
export function plainDraft(format: NoteFormat, rough: string): WriteUpDraft {
  const sections: Record<string, string> = {};
  FORMAT_DEFS[format].sections.forEach((s, i) => (sections[s.key] = i === 0 ? rough.trim() : ""));
  return { sections, followUps: [] };
}

/** The saved note's text: a heading line, then each section. */
export function renderWriteUp(format: NoteFormat, sections: Record<string, string>, dateLabel: string): string {
  const def = FORMAT_DEFS[format];
  const body = def.sections
    .map((s) => `${s.label}: ${(sections[s.key] ?? "").trim() || "Not discussed."}`)
    .join("\n\n");
  return `${def.short === "Summary" ? "Visit summary" : `${def.short} note`} · ${dateLabel}\n\n${body}`;
}
