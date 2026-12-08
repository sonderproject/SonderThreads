"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { EditorContent, useEditorState } from "@tiptap/react";
import { useVoiceInput } from "@/components/voice/useVoiceInput";
import { SearchPicker, type PickerOption } from "@/components/ui/SearchPicker";
import { useUndo } from "@/components/ui/UndoToast";
import { NoteText } from "@/components/notes/NoteText";
import { PinIcon } from "@/components/notes/PinIcon";
import { Avatar } from "@/components/ui/Avatar";
import { ShareToTeam } from "@/components/messages/ShareToTeam";
import { createNoteSafe, deleteNote, finishNote, restoreNote, setNotePerson, setNotePinned, updateNoteSafe } from "@/lib/actions/notes";
import { createTaskSafe, deleteTask } from "@/lib/actions/tasks";
import { extractDate, extractRecurrence } from "@/lib/ai/date";
import { TASK_TAG, hasTaskTag, joinTitle, splitTitle, taskTextFromLine } from "@/lib/note-format";
import { Bold, Check, ChevronLeft, Heading2, Italic, List, ListChecks, ListOrdered, ListTodo, Mic, Trash2, X } from "lucide-react";
import { NoteLookMenu, useNoteLook } from "./note-look";
import { NOTE_DRAFT_KEY } from "./open-note";
import { removeTaskTag, setNoteText, useNoteEditor, type MentionMenu } from "./rich-editor";
import { ListDragHandle } from "./ListDragHandle";
import { suggestPerson } from "@/lib/note-smart";
import { autoGrow } from "@/lib/auto-grow";
import type { Note } from "@/lib/types";

const SAVE_DELAY_MS = 800;
type SaveState = "idle" | "unsaved" | "saving" | "saved" | "error";
type Format = "bold" | "italic" | "heading" | "bullet" | "numbered" | "check";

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

  // The writing area: formatted as you type (components/notes/rich-editor.ts), stored as plain text.
  const [typing, setTyping] = useState(false);
  const [mention, setMention] = useState<MentionMenu>(null);
  const editor = useNoteEditor({
    initialText: initial.body,
    autoFocus: !note,
    onChange: change,
    onFocus: () => setTyping(true),
    onBlur: () => {
      setTyping(false);
      void save();
    },
    onSaveNow: () => void save(),
    people,
    onMentionMenu: setMention,
    onMention: (p) => {
      if (!latest.current.personId) void changePerson(p.id);
    },
    onTaskHint: () => void makeTask(),
  });
  // "About Dana Lopez? Link": the note names someone in People and isn't linked to anyone yet.
  const [skipSuggest, setSkipSuggest] = useState<string | null>(null);
  const suggested = personId ? null : (suggestPerson(title, people) ?? suggestPerson(content, people));
  const offer = suggested && suggested.id !== skipSuggest ? suggested : null;
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            heading: e.isActive("heading"),
            bullet: e.isActive("bulletList"),
            numbered: e.isActive("orderedList"),
            check: e.isActive("taskList"),
          }
        : null,
  });

  // "Open full screen" from a quick-note box carries what was already typed.
  useEffect(() => {
    if (note || !editor) return;
    try {
      const draft = sessionStorage.getItem(NOTE_DRAFT_KEY);
      sessionStorage.removeItem(NOTE_DRAFT_KEY);
      if (draft) {
        setNoteText(editor, draft);
        change(draft);
        editor.commands.focus("end");
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  function format(kind: Format) {
    if (!editor) return;
    const c = editor.chain().focus();
    if (kind === "bold") c.toggleBold();
    else if (kind === "italic") c.toggleItalic();
    else if (kind === "heading") c.toggleHeading({ level: 2 });
    else if (kind === "bullet") c.toggleBulletList();
    else if (kind === "numbered") c.toggleOrderedList();
    else c.toggleTaskList();
    c.run();
  }

  // Dictation goes in where the cursor is, and is rewritten in place as the words firm up.
  const spoken = useRef<{ from: number; len: number } | null>(null);
  function putSpoken(text: string) {
    const at = spoken.current;
    if (!editor || !at || !text) return;
    const before = editor.state.doc.textBetween(Math.max(0, at.from - 1), at.from);
    const words = (before && !/\s/.test(before) ? " " : "") + text;
    const to = Math.min(at.from + at.len, editor.state.doc.content.size);
    editor.view.dispatch(editor.state.tr.insertText(words, at.from, to));
    at.len = words.length;
  }
  const voice = useVoiceInput({ onPartial: putSpoken, onFinal: putSpoken, onError: setError });
  const listening = voice.state === "listening";
  function dictate() {
    if (!editor) return;
    setError(null);
    if (listening) return voice.stop();
    editor.commands.focus();
    spoken.current = { from: editor.state.selection.to, len: 0 };
    voice.start();
  }

  // "Make task": the line the cursor is on (or the selected text) becomes a task, dated if it says when.
  const [taskBusy, setTaskBusy] = useState(false);
  async function makeTask() {
    if (!editor) return;
    const { from, to, empty, $to } = editor.state.selection;
    const line = $to.parent.isTextblock ? $to.parent.textContent : "";
    if (empty && hasTaskTag(line)) return setError("That line is already a task.");
    const words = taskTextFromLine(empty ? line : editor.state.doc.textBetween(from, to, " "));
    if (!words) return setError("Tap a line with words on it, then Make task.");
    setError(null);
    setTaskBusy(true);
    // Tag the line at once (it shows as a small pill), and take the tag off again if the task isn't made.
    const tagged = line.trimEnd();
    editor.view.dispatch(editor.state.tr.insertText(TASK_TAG, $to.end()));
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
      if (!r.ok) {
        removeTaskTag(editor, tagged);
        return setError(r.error);
      }
      const due = when.date ? ` for ${new Date(when.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : "";
      undo.show(`Task added${due}`, async () => {
        await deleteTask(r.data.id);
        removeTaskTag(editor, tagged);
      });
    } finally {
      setTaskBusy(false);
    }
  }

  // Phones: while typing, the formatting bar sits just above the on-screen keyboard (thumb reach).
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

  const btn = (on: boolean | undefined) =>
    `flex h-9 min-w-9 shrink-0 items-center max-sm:min-w-8 max-sm:px-1.5 justify-center rounded-full px-2 transition-colors ${
      on ? "bg-accent-soft text-accent" : "text-text-muted hover:bg-bg-hover hover:text-text"
    }`;
  const tools = (
    <>
      <NoteLookMenu look={look} up={barOnKeyboard} />
      {(
        [
          ["bold", Bold, "Bold (Ctrl/⌘+B)"],
          ["italic", Italic, "Italic (Ctrl/⌘+I)"],
          ["heading", Heading2, "Heading (or type ## )"],
          ["bullet", List, "Bullet list (or type - )"],
          ["numbered", ListOrdered, "Numbered list (or type 1. )"],
          ["check", ListChecks, "Checklist (or type [ ] )"],
        ] as const
      ).map(([kind, Icon, tip]) => (
        <button
          key={kind}
          type="button"
          title={tip}
          aria-label={tip}
          aria-pressed={Boolean(active?.[kind])}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => format(kind)}
          className={btn(active?.[kind])}
        >
          <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden />
        </button>
      ))}
      <button
        type="button"
        title={listening ? "Stop dictation" : "Dictate"}
        aria-label={listening ? "Stop dictation" : "Dictate"}
        aria-pressed={listening}
        onMouseDown={(e) => e.preventDefault()}
        onClick={dictate}
        disabled={voice.state === "transcribing"}
        className={`${btn(false)} disabled:opacity-50 ${listening ? "!bg-accent !text-bg animate-pulse" : ""}`}
      >
        <Mic className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden />
      </button>
      <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
      <button
        type="button"
        title="Make the line you're on a task (dated if it says when)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void makeTask()}
        disabled={taskBusy}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-accent transition-colors hover:bg-accent-soft disabled:opacity-60"
      >
        <ListTodo className="h-4 w-4" aria-hidden />
        {taskBusy ? "Adding…" : <><span className="max-sm:hidden">Make task</span><span className="sm:hidden">Task</span></>}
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
            onClick={() => editor?.commands.blur()}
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
                <X className="h-3.5 w-3.5" aria-hidden />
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
          {offer && !pickPerson && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-border bg-accent-soft py-0.5 pl-3 pr-0.5 text-xs text-text-muted">
              About <span className="ml-1 font-medium text-text">{offer.label}</span>?
              <button
                type="button"
                onClick={() => void changePerson(offer.id)}
                className="ml-1 rounded-full bg-accent px-2.5 py-1 font-semibold text-bg hover:bg-accent-strong"
              >
                Link
              </button>
              <button
                type="button"
                onClick={() => setSkipSuggest(offer.id)}
                aria-label="Not about them"
                title="Not about them"
                className="flex h-6 w-6 items-center justify-center rounded-full text-text-faint hover:bg-bg-hover hover:text-text"
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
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
              editor?.commands.focus("start");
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
              ? "note-toolbar fixed inset-x-0 z-40 flex items-center gap-0.5 overflow-x-auto border-t px-2 py-1 font-sans text-[16px] [scrollbar-width:none]"
              : "note-toolbar sticky top-[calc(env(safe-area-inset-top)+4.25rem)] z-10 -mx-2 flex items-center gap-0.5 overflow-x-auto rounded-full border p-1 font-sans text-[16px] [scrollbar-width:none]"
          }
          style={barOnKeyboard ? { bottom: keyboard } : undefined}
        >
          {tools}
        </div>

        {mention && (
          <div
            role="listbox"
            aria-label="People"
            className="fixed z-50 w-60 overflow-hidden rounded-2xl border border-border bg-bg-raised p-1 font-sans text-sm shadow-lg"
            style={{
              left: Math.max(8, Math.min((mention.rect?.left ?? 16) - 8, (typeof window === "undefined" ? 400 : window.innerWidth) - 248)),
              top: (mention.rect?.bottom ?? 120) + 6,
            }}
          >
            {mention.items.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={i === mention.index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mention.pick(p)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left ${i === mention.index ? "bg-accent-soft text-accent" : "text-text hover:bg-bg-hover"}`}
              >
                <Avatar name={p.label} id={p.id} size="xs" />
                <span className="truncate">{p.label}</span>
              </button>
            ))}
          </div>
        )}
        {editor ? (
          <ListDragHandle editor={editor}>
            <EditorContent editor={editor} />
          </ListDragHandle>
        ) : (
          // Shown for the moment before the editor starts, so the note appears at once.
          <div className="note-prose">
            {body.trim() ? <NoteText content={body} collapse={false} className="!text-[1em] leading-[1.6]" /> : null}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
