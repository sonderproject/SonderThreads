"use server";

import { unstable_rethrow } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { query, queryOne } from "@/lib/db/client";
import { takeQuota } from "@/lib/usage";
import { getMembership } from "@/lib/org";
import { getPerson } from "./people";
import { listNotesForPerson } from "./notes";
import { knownPhrases, phrasesFor, readSavedSections, visitDraft, type CustomPhrases, type Phrase, type SectionRole } from "@/lib/note-draft";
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
  /** Tap-to-fill phrases used, so the most-used ones come first next time (counts only). */
  phrases?: string[];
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
      aiMetadata: { writeUp: { format, sections } },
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
    if (input.phrases?.length) await countPhrases(input.phrases).catch(() => undefined);
    return { ok: true, data: { tasks } };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't save the note." };
  }
}

/**
 * Everything a ready-made note needs, with nothing typed: the visit (given, or this person's latest
 * one from the last day), the last structured note's plan, "same as last time", and the phrase lists.
 * Only this person's own visit and notes that the user can already see are used.
 */
export async function noteContext(input: { personId: string; checkInId?: string | null; tzOffset: number; format?: string }): Promise<
  Result<{
    format: NoteFormat;
    aiOn: boolean;
    org: boolean;
    audience: "nonprofit" | "business" | "individual";
    personName: string;
    draft: Record<string, string>;
    hasVisit: boolean;
    last: { format: NoteFormat; sections: Record<string, string> } | null;
    phrases: Record<SectionRole, Phrase[]>;
  }>
> {
  try {
    const userId = await requireUserId();
    const person = await getPerson(input.personId);
    if (!person) return { ok: false, error: "Couldn't find that person." };
    const m = await getMembership();
    const audience = m?.active ? (m.orgKind === "business" ? "business" : "nonprofit") : "individual";
    const scopeId = m?.active ? m.orgId : userId;
    const [org, visit, notes, uses] = await Promise.all([
      m?.active
        ? queryOne<{ note_format: string | null; note_phrases: CustomPhrases | null }>(`select note_format, note_phrases from organizations where id = $1`, [m.orgId])
        : Promise.resolve(null),
      // The visit: the one just logged, else this person's latest from the last day (only visits this user can see).
      queryOne<{ checked_in_at: string; reason: string | null; service: string | null; program: string | null }>(
        `select c.checked_in_at, c.reason, s.name as service, pg.name as program
           from check_ins c
           left join services s on s.id = c.service_id
           left join programs pg on pg.id = c.program_id
          where c.person_id = $1 and c.deleted_at is null
            and ($2::uuid is null or c.id = $2::uuid)
            and ($2::uuid is not null or c.checked_in_at > now() - interval '1 day')
          order by c.checked_in_at desc limit 1`,
        [person.id, input.checkInId && /^[0-9a-f-]{36}$/i.test(input.checkInId) ? input.checkInId : null],
      ),
      listNotesForPerson(person.id),
      query<{ phrase: string; uses: number }>(`select phrase, uses from note_phrase_uses where scope_id = $1`, [scopeId]),
    ]);
    const format = isNoteFormat(input.format) ? input.format : defaultFormat(audience, org?.note_format);
    const lastSaved = notes
      .filter((n) => n.category === "case_note")
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((n) => readSavedSections(n.content, n.ai_metadata))
      .find(Boolean) ?? null;
    const lastPlan = lastSaved ? (lastSaved.sections.plan || lastSaved.sections.next || "").trim() || null : null;
    const tz = Number(input.tzOffset) || 0;
    const when = visit ? new Date(visit.checked_in_at) : new Date();
    const dateLabel = new Date(when.getTime() - tz * 60_000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
    const draft = visitDraft(
      format,
      { firstName: person.first_name || person.display_name.split(" ")[0], dateLabel, service: visit?.service ?? null, reason: visit?.service ? null : visit?.reason ?? null, program: visit?.program ?? null, lastPlan },
      audience,
    );
    return {
      ok: true,
      data: {
        format,
        aiOn: process.env.AI_PROVIDER === "openai" || process.env.AI_PROVIDER === "anthropic",
        org: Boolean(m?.active),
        audience,
        personName: person.display_name,
        draft,
        hasVisit: Boolean(visit),
        last: lastSaved,
        phrases: phrasesFor(audience, org?.note_phrases, Object.fromEntries(uses.map((u) => [u.phrase, u.uses]))),
      },
    };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't start a note." };
  }
}

async function countPhrases(used: string[]): Promise<void> {
  const userId = await requireUserId();
  const m = await getMembership();
  const audience = m?.active ? (m.orgKind === "business" ? "business" : "nonprofit") : "individual";
  const org = m?.active ? await queryOne<{ note_phrases: CustomPhrases | null }>(`select note_phrases from organizations where id = $1`, [m.orgId]) : null;
  const ok = knownPhrases(phrasesFor(audience, org?.note_phrases), used);
  if (!ok.length) return;
  await query(
    `insert into note_phrase_uses (scope_id, phrase, uses) select $1, p, 1 from unnest($2::text[]) as p
     on conflict (scope_id, phrase) do update set uses = note_phrase_uses.uses + 1, last_used_at = now()`,
    [m?.active ? m.orgId : userId, ok],
  );
}
