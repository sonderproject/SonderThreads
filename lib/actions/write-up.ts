"use server";

import { unstable_rethrow } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { queryOne } from "@/lib/db/client";
import { takeQuota } from "@/lib/usage";
import { getMembership } from "@/lib/org";
import { getPerson } from "./people";
import { createNote } from "./notes";
import { createTask } from "./tasks";
import { wallToIso } from "@/lib/ai/planner-shared";
import {
  buildWriteUpPrompt,
  coerceWriteUp,
  defaultFormat,
  isNoteFormat,
  plainDraft,
  renderWriteUp,
  FORMAT_DEFS,
  type NoteFormat,
  type WriteUpDraft,
} from "@/lib/write-up-shared";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** The format "Write it up" starts with: the organization's choice, else by organization type. */
export async function writeUpDefaults(): Promise<{ format: NoteFormat; aiOn: boolean }> {
  const m = await getMembership();
  const row = m?.active ? await queryOne<{ note_format: string | null }>(`select note_format from organizations where id = $1`, [m.orgId]) : null;
  const audience = m?.active ? (m.orgKind === "business" ? "business" : "nonprofit") : "individual";
  return { format: defaultFormat(audience, row?.note_format), aiOn: process.env.AI_PROVIDER === "openai" || process.env.AI_PROVIDER === "anthropic" };
}

/** Turns a rough recap into a draft in the chosen format. Nothing is saved here. */
export async function draftWriteUp(input: { personId: string; rough: string; format: string; tzOffset: number }): Promise<Result<WriteUpDraft & { usedAi: boolean }>> {
  try {
    const userId = await requireUserId();
    const person = await getPerson(input.personId); // only people this user can see
    if (!person) return { ok: false, error: "Couldn't find that person." };
    const format: NoteFormat = isNoteFormat(input.format) ? input.format : "summary";
    const rough = (input.rough ?? "").trim();
    if (rough.length < 5) return { ok: false, error: "Type or say a few words about what happened first." };
    if (rough.length > 6000) return { ok: false, error: "That's too long. Keep the recap under 6,000 characters." };

    const provider = process.env.AI_PROVIDER;
    if ((provider === "openai" || provider === "anthropic") && (await takeQuota(userId, "ai.writeup"))) {
      const wall = new Date(Date.now() - (Number(input.tzOffset) || 0) * 60_000);
      const today = `${wall.toISOString().slice(0, 10)} (${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][wall.getUTCDay()]})`;
      const { system, user } = buildWriteUpPrompt({ format, rough, personName: person.display_name, today });
      try {
        const raw =
          provider === "openai"
            ? await (await import("@/lib/ai/providers/openai")).chatJson(system, user)
            : await (await import("@/lib/ai/providers/anthropic")).completeJson(system, user);
        const draft = coerceWriteUp(raw, format);
        if (draft) return { ok: true, data: { ...draft, usedAi: true } };
      } catch (err) {
        console.error("[write-up] AI draft failed", err instanceof Error ? err.message : err);
      }
    }
    return { ok: true, data: { ...plainDraft(format, rough), usedAi: false } };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't write that up. Try again." };
  }
}

/** Saves the reviewed note on the person, plus any follow-up tasks the user kept. */
export async function saveWriteUp(input: {
  personId: string;
  format: string;
  sections: Record<string, string>;
  followUps: { title: string; due: string | null }[];
  tzOffset: number;
}): Promise<Result<{ tasks: number }>> {
  try {
    const person = await getPerson(input.personId);
    if (!person) return { ok: false, error: "Couldn't find that person." };
    const format: NoteFormat = isNoteFormat(input.format) ? input.format : "summary";
    const sections: Record<string, string> = {};
    for (const s of FORMAT_DEFS[format].sections) sections[s.key] = String(input.sections?.[s.key] ?? "").slice(0, 3000);
    if (!Object.values(sections).some((t) => t.trim())) return { ok: false, error: "The note is empty." };
    const tz = Number(input.tzOffset) || 0;
    const dateLabel = new Date(Date.now() - tz * 60_000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
    await createNote({
      content: renderWriteUp(format, sections, dateLabel),
      personId: person.id,
      category: "case_note",
      aiMetadata: { writeUp: { format } },
      tzOffset: tz,
      scanTasks: false,
    });
    let tasks = 0;
    for (const f of (input.followUps ?? []).slice(0, 5)) {
      const title = String(f?.title ?? "").trim().slice(0, 160);
      if (!title) continue;
      const due = typeof f.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.due) ? wallToIso(`${f.due}T09:00`, tz) : null;
      await createTask({ title, personId: person.id, dueAt: due });
      tasks++;
    }
    return { ok: true, data: { tasks } };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't save the note." };
  }
}
