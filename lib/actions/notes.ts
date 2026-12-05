"use server";

import { assertCanWrite } from "@/lib/billing";
import { revalidatePath } from "next/cache";
import { actorQuery, actorQueryOne, mineOrOrg } from "@/lib/db/scope";
import { query, queryOne } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { truncate } from "./helpers";
import { logActivity } from "./activity";
import { touchPersonActivity } from "./people";
import { regenerateSummaryFor } from "@/lib/summary-core";
import { after } from "next/server";
import { createTask } from "./tasks";
import { extractNoteTasks } from "@/lib/ai/note-tasks";
import { buildNoteInsightPrompt, coerceNoteInsights } from "@/lib/ai/note-insights";
import { takeQuota } from "@/lib/usage";
import { notify } from "@/lib/notify";
import {
  createNoteSchema,
  updateNoteSchema,
  validate,
  toActionResult,
  type ActionResult,
} from "@/lib/validation";
import type { Note } from "@/lib/types";
import { fuzzyFilter } from "@/lib/fuzzy";

/** Every column a Note uses. Skips search_vector, which can be as big as the note and is never read. */
const NOTE_COLUMNS = "id, user_id, person_id, content, category, ai_metadata, pinned_at, created_at, updated_at, deleted_at";

export async function createNote(params: {
  content: string;
  personId?: string | null;
  category?: string | null;
  aiMetadata?: Record<string, unknown> | null;
  /** The browser's getTimezoneOffset(), so "Friday" in a note means the user's Friday. */
  tzOffset?: number;
  /** false while a note is still being written on its own page (autosave); finishNote() looks for to-dos once it's done. */
  scanTasks?: boolean;
  /** false when the command box already turned the same words into tasks: only the plain word rules run. */
  smart?: boolean;
}): Promise<Note> {
  const userId = await requireUserId();
  await assertCanWrite();
  const tzOffset = params.tzOffset;
  const scanTasks = params.scanTasks !== false;
  const smart = params.smart !== false;
  params = validate(createNoteSchema, params);
  const note = await queryOne<Note>(
    `insert into notes (user_id, content, person_id, category, ai_metadata)
     values ($1, $2, $3, $4, $5)
     returning ${NOTE_COLUMNS}`,
    [
      userId,
      params.content,
      params.personId ?? null,
      params.category ?? null,
      params.aiMetadata ? JSON.stringify(params.aiMetadata) : null,
    ],
  );

  if (!note) throw new Error("Failed to create note");

  const personId = params.personId ?? null;
  // An AI summary can take seconds; with an AI provider on, write it after the
  // response so saving a note feels instant. The built-in summary is fast, so
  // it runs inline and the profile updates right away.
  const summarize = personId
    ? () => regenerateSummaryFor(userId, personId).catch((err) => console.error("[notes] summary failed", err))
    : null;
  const deferSummary = Boolean(summarize && process.env.AI_PROVIDER);
  if (deferSummary) after(summarize!);
  // Reading the note for follow-ups can take seconds with AI on: do it after the note is saved,
  // so saving feels instant; the tasks and suggestions arrive a moment later (Keep/Undo notice).
  const readLater = scanTasks && smart && aiOn();
  const findTasks = () => tasksFromNote(userId, note, tzOffset, smart).catch((err) => console.error("[notes] finding tasks in note failed", err));
  if (readLater) after(findTasks);

  await Promise.all([
    logActivity({ type: "note_added", description: `Note: ${truncate(params.content)}`, personId, noteId: note.id }),
    personId ? touchPersonActivity(personId) : null,
    summarize && !deferSummary ? summarize() : null,
    // A to-do never stops the note from saving.
    scanTasks && !readLater ? findTasks() : null,
  ]);

  revalidatePath("/");
  revalidatePath("/notes");
  if (params.personId) revalidatePath(`/people/${params.personId}`);

  return note;
}

/**
 * Finds the to-dos in a new note. Ones the note asks for outright
 * ("remind me to…", "todo:") become tasks right away, with a Keep/Undo
 * notification; the rest ("Talk to Marcus about…", "need to work on the
 * deck", a note about Marcus) are offered as suggested tasks on the
 * Notifications page, created only if the user taps Add.
 */
async function tasksFromNote(userId: string, note: Note, tzOffset = 0, smart = true): Promise<void> {
  // With AI on, it reads the note like an assistant would; the word rules below are the fallback.
  if (smart && (await insightsFromNote(userId, note, tzOffset).catch((err) => {
    console.error("[notes] AI read of note failed", err instanceof Error ? err.message : err);
    return false;
  }))) return;
  const people = await query<{ id: string; display_name: string; first_name: string; last_name: string | null }>(
    `select id, display_name, first_name, last_name from people where ${mineOrOrg("$1")} and deleted_at is null`,
    [userId],
  );
  const found = extractNoteTasks(note.content, {
    now: new Date(),
    tzOffset: Number.isFinite(tzOffset) ? Math.max(-840, Math.min(840, tzOffset)) : 0,
    people: people.map((p) => ({ id: p.id, displayName: p.display_name, firstName: p.first_name, lastName: p.last_name })),
    personId: note.person_id,
  });

  for (const t of found) {
    if (!t.explicit) {
      await notify(userId, {
        type: "task_suggestion",
        title: t.title,
        body: "Suggested from your note",
        noteId: note.id,
        personId: t.personId,
        payload: { title: t.title, dueAt: t.dueAt, personId: t.personId, notes: t.notes ?? null },
      });
      continue;
    }
    const task = await createTask({
      title: t.title,
      dueAt: t.dueAt,
      personId: t.personId,
      notes: t.notes ?? null,
      sourceNoteId: note.id,
    });
    await notify(userId, {
      type: "task_from_note",
      title: `New task: ${task.title}`,
      body: "Created from your note",
      href: `/tasks#${task.id}`,
      taskId: task.id,
      noteId: note.id,
      personId: task.person_id,
    });
  }
  if (found.length) revalidatePath("/notifications");
}

/** Client-form-safe wrapper: returns a result instead of throwing, since Next.js redacts thrown Server Action errors before they reach the client in production. */
export async function createNoteSafe(params: Parameters<typeof createNote>[0]): Promise<ActionResult<Note>> {
  return toActionResult(() => createNote(params));
}

/** One note, for its own page. */
export async function getNote(id: string): Promise<Note | null> {
  const userId = await requireUserId();
  return queryOne<Note>(`select ${NOTE_COLUMNS} from notes where ${mineOrOrg("$1")} and id = $2 and deleted_at is null`, [userId, id]);
}

/**
 * The AI read of a new note (lib/ai/note-insights.ts): clear, dated follow-ups ("coming back
 * tomorrow") become tasks with a Keep/Undo notification, less certain ones are suggestions, and a
 * stated goal fills the person's Goal when it's empty. Returns false (so the word rules run instead)
 * when AI is off, over its usage cap, or fails. Only adds tasks and suggestions; never edits the note.
 */
const aiOn = () => process.env.AI_PROVIDER === "openai" || process.env.AI_PROVIDER === "anthropic";

async function insightsFromNote(userId: string, note: Note, tzOffset = 0): Promise<boolean> {
  const provider = process.env.AI_PROVIDER;
  if ((provider !== "openai" && provider !== "anthropic") || note.content.trim().length < 12) return false;
  // Read in the background: a note deleted (or undone) meanwhile gets no follow-ups.
  if (!(await queryOne(`select 1 from notes where id = $1 and deleted_at is null`, [note.id]))) return true;
  if (!(await takeQuota(userId, "ai.note"))) return false;
  const tz = Number.isFinite(tzOffset) ? Math.max(-840, Math.min(840, tzOffset)) : 0;
  const person = note.person_id
    ? await queryOne<{ id: string; display_name: string; first_name: string; goal: string | null }>(
        `select id, display_name, first_name, goal from people where id = $1 and ${mineOrOrg("$2")} and deleted_at is null`,
        [note.person_id, userId],
      )
    : null;
  const now = new Date();
  const { system, user } = buildNoteInsightPrompt({ note: note.content, personName: person?.display_name ?? null, now, tzOffset: tz });
  const call = provider === "openai"
    ? (await import("@/lib/ai/providers/openai")).chatJson(system, user, { kind: "ai.note", userId })
    : (await import("@/lib/ai/providers/anthropic")).completeJson(system, user, { kind: "ai.note", userId });
  const raw = await Promise.race([call, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), 8000))]);
  const insights = coerceNoteInsights(raw, { now, tzOffset: tz });

  for (const t of insights.tasks) {
    if (!t.sure) {
      await notify(userId, {
        type: "task_suggestion",
        title: t.title,
        body: "Suggested from your note",
        noteId: note.id,
        personId: person?.id ?? null,
        payload: { title: t.title, dueAt: t.dueAt, personId: person?.id ?? null, notes: null },
      });
      continue;
    }
    const task = await createTask({ title: t.title, dueAt: t.dueAt, personId: person?.id ?? null, sourceNoteId: note.id });
    await notify(userId, {
      type: "task_from_note",
      title: `New task: ${task.title}`,
      body: "Created from your note",
      href: `/tasks#${task.id}`,
      taskId: task.id,
      noteId: note.id,
      personId: task.person_id,
    });
  }
  let goalSet = false;
  if (person && insights.goal && !person.goal?.trim()) {
    goalSet = Boolean(await queryOne(
      `update people set goal = $1 where id = $2 and (goal is null or trim(goal) = '') returning id`,
      [insights.goal.slice(0, 200), person.id],
    ));
    if (goalSet) {
      await notify(userId, {
        type: "goal_from_note",
        title: `Goal for ${person.first_name}: ${insights.goal}`,
        body: "Added from your note. Change it any time on their profile.",
        href: `/people/${person.id}`,
        noteId: note.id,
        personId: person.id,
      });
    }
  }
  if (insights.tasks.length || goalSet) revalidatePath("/notifications");
  return true;
}

/**
 * Called when someone leaves a note they started on its own page: now that it's
 * written, look for to-dos in it and refresh the person's summary (autosave skipped both).
 */
export async function finishNote(id: string, tzOffset = 0): Promise<void> {
  const userId = await requireUserId();
  const note = await getNote(id);
  if (!note) return;
  const findTasks = () => tasksFromNote(userId, note, tzOffset).catch((err) => console.error("[notes] finding tasks in note failed", err));
  if (aiOn()) after(findTasks);
  else await findTasks();
  if (note.person_id) {
    after(() => regenerateSummaryFor(userId, note.person_id!).catch((err) => console.error("[notes] summary failed", err)));
    revalidatePath(`/people/${note.person_id}`);
  }
  revalidatePath("/notes");
}

/** Links a note to a different person, or makes it standalone (null). */
export async function setNotePerson(id: string, personId: string | null): Promise<ActionResult<Note>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    await assertCanWrite();
    if (personId) {
      const person = await queryOne<{ id: string }>(
        `select id from people where ${mineOrOrg("$1")} and id = $2 and deleted_at is null`,
        [userId, personId],
      );
      if (!person) throw new Error("Person not found");
    }
    const before = await getNote(id);
    if (!before) throw new Error("Note not found");
    const note = await actorQueryOne<Note>(userId,
      `update notes set person_id = $1 where ${mineOrOrg("$2")} and id = $3 and deleted_at is null returning ${NOTE_COLUMNS}`,
      [personId, userId, id],
    );
    if (!note) throw new Error("Note not found");
    if (personId) await touchPersonActivity(personId);
    revalidatePath("/notes");
    for (const p of new Set([before.person_id, personId])) if (p) revalidatePath(`/people/${p}`);
    return note;
  });
}

export async function listRecentNotes(limit = 10): Promise<Note[]> {
  const userId = await requireUserId();
  return query<Note>(
    `select ${NOTE_COLUMNS} from notes where ${mineOrOrg("$1")} and deleted_at is null order by created_at desc limit $2`,
    [userId, limit],
  );
}

export async function listAllNotes(): Promise<Note[]> {
  const userId = await requireUserId();
  return query<Note>(
    `select ${NOTE_COLUMNS} from notes where ${mineOrOrg("$1")} and deleted_at is null order by pinned_at desc nulls last, created_at desc limit 200`,
    [userId],
  );
}

export async function listStandaloneNotes(): Promise<Note[]> {
  const userId = await requireUserId();
  return query<Note>(
    `select ${NOTE_COLUMNS} from notes where ${mineOrOrg("$1")} and person_id is null and deleted_at is null order by created_at desc`,
    [userId],
  );
}

export async function listNotesForPerson(personId: string): Promise<Note[]> {
  const userId = await requireUserId();
  return query<Note>(
    `select ${NOTE_COLUMNS} from notes where ${mineOrOrg("$1")} and person_id = $2 and deleted_at is null order by pinned_at desc nulls last, created_at desc`,
    [userId, personId],
  );
}

export async function updateNote(id: string, content: string): Promise<Note> {
  const userId = await requireUserId();
  await assertCanWrite();
  const params = validate(updateNoteSchema, { content });
  const note = await actorQueryOne<Note>(userId, 
    `update notes set content = $1 where ${mineOrOrg("$2")} and id = $3 and deleted_at is null returning ${NOTE_COLUMNS}`,
    [params.content, userId, id],
  );

  if (!note) throw new Error("Note not found");

  revalidatePath("/notes");
  revalidatePath("/");
  if (note.person_id) revalidatePath(`/people/${note.person_id}`);

  return note;
}

/** Client-form-safe wrapper: returns a result instead of throwing, since Next.js redacts thrown Server Action errors before they reach the client in production. */
export async function updateNoteSafe(id: string, content: string): Promise<ActionResult<Note>> {
  return toActionResult(() => updateNote(id, content));
}

/** Pins a note to the top of the Notes page (and the person's notes), or unpins it. */
export async function setNotePinned(id: string, pinned: boolean): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  const note = await actorQueryOne<Note>(userId,
    `update notes set pinned_at = ${pinned ? "now()" : "null"}
     where ${mineOrOrg("$1")} and id = $2 and deleted_at is null
     returning ${NOTE_COLUMNS}`,
    [userId, id],
  );
  if (!note) throw new Error("Note not found");
  revalidatePath("/notes");
  if (note.person_id) revalidatePath(`/people/${note.person_id}`);
}

/** Soft-deletes a note — the row stays in the database (recoverable) but disappears from every view. */
export async function deleteNote(id: string): Promise<void> {
  await setNoteDeleted(id, true);
}

/** Undoes deleteNote(). */
export async function restoreNote(id: string): Promise<void> {
  await setNoteDeleted(id, false);
}

async function setNoteDeleted(id: string, deleted: boolean): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  const note = await actorQueryOne<Note>(userId, 
    `update notes set deleted_at = ${deleted ? "now()" : "null"}
     where ${mineOrOrg("$1")} and id = $2 and deleted_at is ${deleted ? "null" : "not null"}
     returning ${NOTE_COLUMNS}`,
    [userId, id],
  );
  revalidatePath("/notes");
  revalidatePath("/");
  if (note?.person_id) revalidatePath(`/people/${note.person_id}`);
}

export async function searchNotes(searchQuery: string): Promise<Note[]> {
  const userId = await requireUserId();
  // Typo-tolerant ranking in JS over the most recent notes.
  const notes = await query<Note>(
    `select ${NOTE_COLUMNS} from notes where ${mineOrOrg("$1")} and deleted_at is null order by created_at desc limit 1000`,
    [userId],
  );
  return fuzzyFilter(notes, searchQuery, (n) => [n.content], 20);
}
