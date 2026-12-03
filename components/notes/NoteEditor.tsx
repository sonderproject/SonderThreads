"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Dictate } from "@/components/voice/Dictate";
import { SearchPicker, type PickerOption } from "@/components/ui/SearchPicker";
import { useUndo } from "@/components/ui/UndoToast";
import { NoteText } from "@/components/notes/NoteText";
import { PinIcon } from "@/components/notes/PinIcon";
import { ShareToTeam } from "@/components/messages/ShareToTeam";
import { createNoteSafe, deleteNote, finishNote, restoreNote, setNotePerson, setNotePinned, updateNoteSafe } from "@/lib/actions/notes";
import { createTaskSafe, deleteTask } from "@/lib/actions/tasks";
import { extractDate, extractRecurrence } from "@/lib/ai/date";
import { CHECK_LINE, hasTaskTag, joinTitle, lineAt, splitTitle, tagTaskLine, taskTextFromLine, toggleCheckLine } from "@/lib/note-format";
import { Check, ChevronLeft, ListChecks, ListTodo, Trash2 } from "lucide-react";
import { NoteLookMenu, useNoteLook } from "./note-look";
import { PROSE_INPUT } from "@/lib/input-props";
import { autoGrow } from "@/lib/auto-grow";
import type { Note } from "@/lib/types";

const SAVE_DELAY_MS = 800;
/** sessionStorage key for text carried from a quick-note box to /notes/new. */
export const NOTE_DRAFT_KEY = "st_note_draft";
type SaveState = "idle" | "unsaved" | "saving" | "saved" | "error";

/** Wraps the selection in a marker (**bold**, _italic_), or removes it if it's already wrapped. */
function wrapSelection(el: HTMLTextAreaElement, marker: string): { value: string; start: number; end: number } {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const sel = value.slice(s, e);
  const before = value.slice(s - marker.length, s);
  const after = value.slice(e, e + marker.length);
  if (before === marker && after === marker) {
    return { value: value.slice(0, s - marker.length) + sel + value.slice(e + marker.length), start: s - marker.length, end: e - marker.length };
  }
  const text = sel || "text";
  return { value: value.slice(0, s) + marker + text + marker + value.slice(e), start: s + marker.length, end: s + marker.length + text.length };
}

/** Toggles a line prefix ("# ", "- ", "1. ") on every line in the selection. */
function togglePrefix(el: HTMLTextAreaElement, kind: "heading" | "bullet" | "numbered" | "check"): { value: string; start: number; end: number } {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const lineStart = value.lastIndexOf("\n", s - 1) + 1;
  const lineEndIdx = value.indexOf("\n", e);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const pattern =
    kind === "check" ? CHECK_LINE : kind === "heading" ? /^#{1,3}\s+/ : kind === "bullet" ? /^\s*[-*•]\s+(?!\[[ xX]\]\s)/ : /^\s*\d+[.)]\s+/;
  const allHave = lines.every((l) => pattern.test(l));
  const next = lines
    .map((l, i) => {
      const bare = l.replace(/^\s*[-*]\s+\[[ xX]\]\s+|^#{1,3}\s+|^\s*[-*•]\s+|^\s*\d+[.)]\s+/, "");
      if (allHave) return bare;
      return (kind === "heading" ? "## " : kind === "bullet" ? "- " : kind === "check" ? "- [ ] " : `${i + 1}. `) + bare;
    })
    .join("\n");
  const out = value.slice(0, lineStart) + next + value.slice(lineEnd);
  return { value: out, start: lineStart, end: lineStart + next.length };
}

/**
 * A note on its own page (redesigned Dec 3, 2026): a title line, a big writing area that saves by itself
 * as you type, simple formatting (bold, italic, headings, lists, checklists), "Make task" from the line
 * the cursor is on, the person it's about, pin and delete. The title is kept as the note's first line
 * ("# Title", lib/note-format.ts), so nothing changes in how notes are stored. On phones the formatting
 * bar rides just above the keyboard while typing.
 * `note` is null for a brand-new note: it's created on the first save, so nothing empty is ever stored.
 */
export function NoteEditor({
  note,
  people,
  initialPersonId = null,
}: {
  note: Note | null;
  people: PickerOption[];
  initialPersonId?: string | null;
}) {
  const router = useRouter();
  const undo = useUndo();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const initial = splitTitle(note?.content ?? "");
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const content = joinTitle(title, body);
  const titleRef = useRef(title);
  titleRef.current = title;
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const [noteId, setNoteId] = useState<string | null>(note?.id ?? null);
  const [personId, setPersonId] = useState<string | null>(note?.person_id ?? initialPersonId);
  const [pinned, setPinned] = useState(Boolean(note?.pinned_at));
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  // Like iPhone Notes, a saved note opens formatted (ticks, bold, headings); a tap on the text starts editing.
  const [preview, setPreview] = useState(() => !!note?.content.trim());
  const [pickPerson, setPickPerson] = useState(false);

  // Refs so the save queue and the leave-page flush always see the latest values.
  const latest = useRef({ content, personId, noteId });
  latest.current = { content, personId, noteId };
  const savedContent = useRef(note?.content ?? "");
  const createdHere = useRef(false);
  const deleted = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    queue.current = queue.current.then(async () => {
      if (deleted.current) return;
      const { content: text, personId: pid, noteId: id } = latest.current;
      if (text === savedContent.current) return setState((s) => (s === "unsaved" ? "saved" : s));
      if (!text.trim()) return setState("idle"); // empty notes aren't saved; the last saved text stays
      setState("saving");
      const result = id
        ? await updateNoteSafe(id, text)
        : await createNoteSafe({ content: text, personId: pid, tzOffset: new Date().getTimezoneOffset(), scanTasks: false });
      if (result.ok) {
        savedContent.current = text;
        setError(null);
        if (!id) {
          createdHere.current = true;
          latest.current.noteId = result.data.id;
          setNoteId(result.data.id);
          // Give the note its own address without reloading the page (keeps the cursor where it is).
          window.history.replaceState(window.history.state, "", `/notes/${result.data.id}`);
        }
        setState(latest.current.content === text ? "saved" : "unsaved");
      } else {
        setError(result.error);
        setState("error");
      }
    });
    return queue.current;
  }, []);

  /** A change to the writing area (the body). */
  function change(next: string) {
    bodyRef.current = next;
    setBody(next);
    schedule();
  }
  function changeTitle(next: string) {
    titleRef.current = next;
    setTitle(next);
    schedule();
  }
  function schedule() {
    latest.current.content = joinTitle(titleRef.current, bodyRef.current);
    setState("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, SAVE_DELAY_MS);
  }

  // Save on the way out (back button, another page, closing the tab), then look for to-dos
  // in a note that was started here, now that it's finished.
  useEffect(() => {
    const flush = () => {
      if (latest.current.content !== savedContent.current) void save();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
      flush();
      void queue.current.then(() => {
        const id = latest.current.noteId;
        if (id && createdHere.current && !deleted.current) void finishNote(id, new Date().getTimezoneOffset());
      });
    };
  }, [save]);

  // "Open full screen" from a quick-note box carries what was already typed.
  useEffect(() => {
    if (note) return;
    try {
      const draft = sessionStorage.getItem(NOTE_DRAFT_KEY);
      sessionStorage.removeItem(NOTE_DRAFT_KEY);
      if (draft) change(draft);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!preview) autoGrow(textRef.current, Infinity);
  }, [body, preview]);

  // Cursor position to restore right after a formatting change renders (before the next keystroke).
  const pendingSelection = useRef<{ start: number; end: number } | null>(null);
  useLayoutEffect(() => {
    const sel = pendingSelection.current;
    const el = textRef.current;
    if (!sel || !el) return;
    pendingSelection.current = null;
    el.focus();
    el.setSelectionRange(sel.start, sel.end);
  });

  function apply(edit: { value: string; start: number; end: number }) {
    pendingSelection.current = { start: edit.start, end: edit.end };
    change(edit.value);
  }

  function format(kind: "bold" | "italic" | "heading" | "bullet" | "numbered" | "check") {
    const el = textRef.current;
    if (!el) return;
    if (preview) setPreview(false);
    apply(kind === "bold" ? wrapSelection(el, "**") : kind === "italic" ? wrapSelection(el, "_") : togglePrefix(el, kind));
  }

  // Enter in a list continues it; Enter on an empty list item ends the list.
  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "b") return e.preventDefault(), format("bold");
    if (mod && e.key.toLowerCase() === "i") return e.preventDefault(), format("italic");
    if (mod && e.key === "Enter") return e.preventDefault(), void save();
    if (e.key !== "Enter" || e.shiftKey || el.selectionStart !== el.selectionEnd) return;
    const { value, selectionStart: pos } = el;
    const lineStart = value.lastIndexOf("\n", pos - 1) + 1;
    const line = value.slice(lineStart, pos);
    const check = line.match(/^(\s*)[-*]\s+\[[ xX]\]\s+/);
    if (check) {
      e.preventDefault();
      if (line.trim() === check[0].trim()) return apply({ value: value.slice(0, lineStart) + value.slice(pos), start: lineStart, end: lineStart });
      const next = `${check[1]}- [ ] `;
      const at = pos + 1 + next.length;
      return apply({ value: `${value.slice(0, pos)}\n${next}${value.slice(pos)}`, start: at, end: at });
    }
    const bullet = line.match(/^(\s*[-*•]\s+)/);
    const num = line.match(/^(\s*)(\d+)([.)]\s+)/);
    const prefix = bullet ? bullet[1] : num ? `${num[1]}${Number(num[2]) + 1}${num[3]}` : null;
    if (!prefix) return;
    e.preventDefault();
    const own = bullet ? bullet[1] : num![0];
    if (line.trim() === own.trim()) {
      apply({ value: value.slice(0, lineStart) + value.slice(pos), start: lineStart, end: lineStart });
    } else {
      const at = pos + 1 + prefix.length;
      apply({ value: `${value.slice(0, pos)}\n${prefix}${value.slice(pos)}`, start: at, end: at });
    }
  }

  /** Typing "[ ] " (or "[] ") at the start of a line makes it a checklist item. */
  function typed(next: string, cursor: number) {
    const fixed = next.replace(/^(\s*)\[ ?\] /gm, "$1- [ ] ");
    if (fixed !== next) pendingSelection.current = { start: cursor + fixed.length - next.length, end: cursor + fixed.length - next.length };
    change(fixed);
  }

  /** Preview: tick a checklist box (line number within the body). */
  function toggleLine(line: number) {
    change(toggleCheckLine(bodyRef.current, line));
  }

  // "Make task": the line the cursor is on (or the selected text) becomes a task, dated if it says when.
  const [taskBusy, setTaskBusy] = useState(false);
  async function makeTask() {
    const el = textRef.current;
    if (preview || !el) return setError("Tap a line in the note first, then Make task.");
    const text = bodyRef.current;
    const { selectionStart: s, selectionEnd: e } = el;
    const line = lineAt(text, s);
    const raw = s !== e ? text.slice(s, e) : line.text;
    if (s === e && hasTaskTag(line.text)) return setError("That line is already a task.");
    const words = taskTextFromLine(raw);
    if (!words) return setError("Put the cursor on a line with words, then Make task.");
    setError(null);
    setTaskBusy(true);
    try {
      if (!latest.current.noteId) await save();
      const tz = new Date().getTimezoneOffset();
      const rec = extractRecurrence(words);
      const when = extractDate(rec.remaining, new Date(), tz);
      const taskTitle = (when.remaining || words).slice(0, 300);
      const r = await createTaskSafe({
        title: taskTitle.charAt(0).toUpperCase() + taskTitle.slice(1),
        personId: latest.current.personId,
        dueAt: when.date,
        recurrence: rec.recurrence,
        sourceNoteId: latest.current.noteId,
      });
      if (!r.ok) return setError(r.error);
      const lineStart = s !== e ? lineAt(text, e).start : line.start;
      change(tagTaskLine(bodyRef.current, lineStart));
      const due = when.date ? ` for ${new Date(when.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : "";
      undo.show(`Task added${due}`, async () => {
        await deleteTask(r.data.id);
        change(tagTaskLine(bodyRef.current, lineStart, true));
      });
    } finally {
      setTaskBusy(false);
    }
  }

  // Phones: while typing, the formatting bar sits just above the on-screen keyboard (thumb reach).
  const [typing, setTyping] = useState(false);
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setKeyboard(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  const barOnKeyboard = typing && keyboard > 120;
  const look = useNoteLook();
  // The title wraps onto more lines instead of being cut off, at any text size.
  const titleBox = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => autoGrow(titleBox.current, Infinity), [title, look.px, look.face]);

  async function changePerson(next: string | null) {
    setPersonId(next);
    const id = latest.current.noteId;
    if (!id) return; // a new note gets its person when it's first saved
    const result = await setNotePerson(id, next);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  async function togglePin() {
    if (!noteId) await save();
    const id = latest.current.noteId;
    if (!id) return;
    setPinned((p) => !p);
    await setNotePinned(id, !pinned);
  }

  async function remove() {
    const id = latest.current.noteId;
    deleted.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (id) {
      await deleteNote(id);
      undo.show("Note deleted", async () => {
        await restoreNote(id);
        router.refresh();
      });
    }
    router.push("/notes");
    router.refresh();
  }

  function back() {
    if (window.history.length > 1) router.back();
    else router.push("/notes");
  }

  const personName = personId ? people.find((p) => p.id === personId)?.label : null;
  const created = note ? new Date(note.created_at) : null;
  const status = state === "saving" || state === "unsaved" ? "Saving…" : state === "saved" ? "Saved" : state === "error" ? "Not saved" : "";

  const tools = (
    <>
      <NoteLookMenu look={look} up={barOnKeyboard} />
      {(
        [
          ["bold", "B", "Bold (Ctrl/⌘+B)", "font-bold"],
          ["italic", "I", "Italic (Ctrl/⌘+I)", "italic"],
          ["heading", "H", "Heading", "font-semibold"],
          ["bullet", "•", "Bullet list", ""],
          ["numbered", "1.", "Numbered list", "text-xs"],
        ] as const
      ).map(([kind, label, tip, cls]) => (
        <button
          key={kind}
          type="button"
          title={tip}
          aria-label={tip}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => format(kind)}
          className={`flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full px-2 text-sm text-text-muted hover:bg-bg-hover hover:text-text ${cls}`}
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        title="Checklist (or type [ ] at the start of a line)"
        aria-label="Checklist"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => format("check")}
        className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full px-2 text-text-muted hover:bg-bg-hover hover:text-text"
      >
        <ListChecks className="h-4 w-4" aria-hidden />
      </button>
      <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
      <button
        type="button"
        title="Make the line you're on a task (dated if it says when)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void makeTask()}
        disabled={taskBusy}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-accent hover:bg-bg-hover disabled:opacity-60"
      >
        <ListTodo className="h-4 w-4" aria-hidden />
        {taskBusy ? "Adding…" : "Make task"}
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPreview((p) => !p)}
        aria-pressed={preview}
        className={`ml-auto shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${preview ? "bg-accent text-bg" : "text-text-muted hover:bg-bg-hover hover:text-text"}`}
      >
        {preview ? "Edit" : "Preview"}
      </button>
    </>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-24 sm:pb-8">
      {/* Top: back, saved state, pin, share, delete. */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={back}
          className="-ml-2 flex h-9 items-center rounded-full pl-1 pr-2 text-[15px] font-medium text-accent hover:bg-bg-hover"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Notes
        </button>
        <span
          className={`ml-auto flex items-center gap-1 pr-1 text-xs ${state === "error" ? "text-danger" : "text-text-faint"}`}
          aria-live="polite"
        >
          {state === "saved" && <Check className="h-3.5 w-3.5" aria-hidden />}
          {status}
        </span>
        <button
          type="button"
          onClick={togglePin}
          aria-pressed={pinned}
          aria-label={pinned ? "Unpin note" : "Pin note to the top"}
          title={pinned ? "Unpin" : "Pin to the top"}
          className={`flex h-9 w-9 items-center justify-center rounded-full hover:bg-bg-hover ${pinned ? "text-accent" : "text-text-muted hover:text-accent"}`}
        >
          <PinIcon filled={pinned} size={16} />
        </button>
        {noteId && <ShareToTeam kind="note" id={noteId} className="rounded-full px-3 py-1.5 text-sm text-text-muted hover:bg-bg-hover hover:text-accent" />}
        <button
          type="button"
          onClick={remove}
          aria-label="Delete note"
          title="Delete note"
          className="flex h-9 w-9 items-center justify-center rounded-full text-text-muted hover:bg-bg-hover hover:text-danger"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
        {typing && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => textRef.current?.blur()}
            className="rounded-full px-3 py-1.5 text-[15px] font-semibold text-accent hover:bg-bg-hover sm:hidden"
          >
            Done
          </button>
        )}
      </div>

      <div className="card space-y-3 px-4 pb-4 pt-5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:px-1 max-sm:pt-0 max-sm:shadow-none sm:px-12 sm:pb-10 sm:pt-8">
        {/* Who it's about and when, on one quiet line. */}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {personId ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-0.5 pl-3 pr-1">
              <Link href={`/people/${personId}`} className="text-accent hover:underline">
                {personName ?? "Person"}
              </Link>
              <button
                type="button"
                onClick={() => changePerson(null)}
                aria-label="Make this a standalone note"
                title="Remove person"
                className="flex h-7 w-7 items-center justify-center rounded-full text-text-muted hover:bg-bg-hover hover:text-text"
              >
                ✕
              </button>
            </span>
          ) : (
            pickPerson ? (
              <div className="w-full sm:w-64">
                <SearchPicker options={people} onPick={(o) => changePerson(o.id)} placeholder="Who's it about?" emptyMessage="No one by that name" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setPickPerson(true)}
                className="rounded-full border border-dashed border-border px-3 py-1 text-xs text-text-muted hover:border-accent hover:text-accent"
              >
                + Add a person
              </button>
            )
          )}
        </div>

        {/* Like iPhone Notes: the date, small and centred, above the writing. */}
        <p className="pt-1 text-center text-xs text-text-faint">
          {(created ?? new Date()).toLocaleString(undefined, { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
        </p>

        <div className="space-y-2" style={{ fontFamily: look.family, fontSize: look.px }}>

        <textarea
          ref={titleBox}
          rows={1}
          value={title}
          onChange={(e) => changeTitle(e.target.value.replace(/\n/g, " "))}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              textRef.current?.focus();
            }
          }}
          placeholder="Title"
          aria-label="Title"
          maxLength={200}
          enterKeyHint="next"
          className="block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[1.65em] font-bold leading-tight tracking-[-0.015em] text-text outline-none placeholder:font-bold placeholder:text-text-faint focus:ring-0"
        />

        {error && <p className="text-sm text-danger">{error}</p>}

        {/* Formatting: sticky under the top bar; on phones it moves above the keyboard while typing. */}
        <div
          role="toolbar"
          aria-label="Formatting"
          className={
            barOnKeyboard
              ? "fixed inset-x-0 z-40 flex font-sans text-[16px] items-center gap-0.5 overflow-x-auto border-t border-border bg-bg-raised px-2 py-1 shadow-lg [scrollbar-width:none]"
              : "sticky top-[calc(env(safe-area-inset-top)+4.25rem)] z-10 -mx-2 flex font-sans text-[16px] items-center gap-0.5 overflow-x-auto rounded-full border border-border bg-bg-raised p-1 shadow-sm [scrollbar-width:none]"
          }
          style={barOnKeyboard ? { bottom: keyboard } : undefined}
        >
          {tools}
        </div>

        {preview ? (
          <div
            className="min-h-[50vh] cursor-text py-1"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("button, a, [role=checkbox]")) return;
              setPreview(false);
              requestAnimationFrame(() => textRef.current?.focus());
            }}
          >
            {content.trim() ? (
              <>
                {title.trim() && <p className="sr-only">{title}</p>}
                <NoteText content={body} collapse={false} onToggle={toggleLine} className="!text-[1em] leading-[1.55]" />
              </>
            ) : (
              <p className="text-text-faint">Nothing written yet.</p>
            )}
          </div>
        ) : (
          <Dictate value={body} onChange={change}>
            <textarea
              {...PROSE_INPUT}
              ref={textRef}
              autoFocus={!note}
              value={body}
              onChange={(e) => typed(e.target.value, e.target.selectionStart)}
              onFocus={() => setTyping(true)}
              onBlur={() => {
                setTyping(false);
                void save();
              }}
              onKeyDown={onKeyDown}
              placeholder="Start writing… Type [ ] for a checklist."
              aria-label="Note"
              className="block min-h-[50vh] w-full resize-none border-0 bg-transparent px-0 py-1 text-[1em] leading-[1.55] text-text outline-none placeholder:text-text-faint focus:ring-0"
            />
          </Dictate>
        )}
        </div>
      </div>
    </div>
  );
}

/** Opens a new note on its own page, carrying over anything already typed. */
export function openFullScreenNote(router: { push: (href: string) => void }, text: string, personId?: string | null) {
  try {
    if (text.trim()) sessionStorage.setItem(NOTE_DRAFT_KEY, text);
  } catch {}
  router.push(personId ? `/notes/new?person=${personId}` : "/notes/new");
}
