"use client";

import { useRef } from "react";
import { Extension, type Editor } from "@tiptap/core";
import { useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion";
import { TASK_TAG } from "@/lib/note-format";
import { looksLikeTask, type NamedPerson } from "@/lib/note-smart";
import { docToText, textToDoc, type RichNode } from "@/lib/note-rich";

const TAG = TASK_TAG.trim();

/** "call Sam → task": the tag shows as a small pill, so a line already made into a task is easy to spot. */
const TaskTagPill = Extension.create({
  name: "taskTagPill",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations(state) {
            const found: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!node.isTextblock) return true;
              const text = node.textContent.trimEnd();
              if (text.endsWith(TAG)) {
                const end = pos + 1 + text.length;
                found.push(Decoration.inline(end - TAG.length, end, { class: "note-task-tag" }));
              }
              return false;
            });
            return DecorationSet.create(state.doc, found);
          },
        },
      }),
    ];
  },
});

/** Like Apple Notes: ticking an item moves it below the open ones; unticking brings it back up. */
const CheckedSink = Extension.create({
  name: "checkedSink",
  addProseMirrorPlugins() {
    const count = (doc: PMNode) => {
      let items = 0;
      let checked = 0;
      doc.descendants((n) => {
        if (n.type.name === "taskItem") {
          items++;
          if (n.attrs.checked) checked++;
        }
        return true;
      });
      return { items, checked };
    };
    return [
      new Plugin({
        appendTransaction(trs, before, after) {
          if (!trs.some((t) => t.docChanged)) return null;
          const a = count(before.doc);
          const b = count(after.doc);
          // Only a tick or untick: the same items, a different number done.
          if (a.items !== b.items || a.checked === b.checked) return null;
          const lists: { pos: number; node: PMNode }[] = [];
          after.doc.descendants((n, pos) => {
            if (n.type.name !== "taskList") return true;
            const kids: PMNode[] = [];
            n.forEach((k) => void kids.push(k));
            const firstDone = kids.findIndex((k) => k.attrs.checked);
            if (firstDone !== -1 && kids.slice(firstDone).some((k) => !k.attrs.checked)) lists.push({ pos, node: n });
            return true;
          });
          if (!lists.length) return null;
          const tr = after.tr;
          for (const { pos, node } of lists.reverse()) {
            const kids: PMNode[] = [];
            node.forEach((k) => void kids.push(k));
            const sorted = [...kids.filter((k) => !k.attrs.checked), ...kids.filter((k) => k.attrs.checked)];
            tr.replaceWith(pos + 1, pos + node.nodeSize - 1, Fragment.fromArray(sorted));
          }
          return tr;
        },
      }),
    ];
  },
});

/** "Task?" at the end of the line you're on, when it reads like a to-do. One tap makes it a task. */
function taskHint(onTap: () => void) {
  return Extension.create({
    name: "taskHint",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            decorations(state) {
              const { $head, empty } = state.selection;
              if (!empty || !$head.parent.isTextblock || $head.parent.type.name === "heading") return null;
              const text = $head.parent.textContent;
              // Not while an @name is being typed (its people list is open).
              if (/@[^\s@]*$/.test(text.slice(0, $head.parentOffset)) || !looksLikeTask(text)) return null;
              const end = $head.end();
              const hint = Decoration.widget(
                end,
                () => {
                  const b = document.createElement("button");
                  b.type = "button";
                  b.className = "note-task-hint";
                  b.textContent = "Task?";
                  b.title = "Make this line a task";
                  b.contentEditable = "false";
                  b.addEventListener("mousedown", (e) => e.preventDefault());
                  b.addEventListener("click", (e) => {
                    e.preventDefault();
                    onTap();
                  });
                  return b;
                },
                { side: 1, key: `hint-${end}`, ignoreSelection: true },
              );
              return DecorationSet.create(state.doc, [hint]);
            },
          },
        }),
      ];
    },
  });
}

/** "@Dana Lopez" for someone in People shows as a name chip. Stored as plain text. */
function nameChips(people: () => NamedPerson[]) {
  return Extension.create({
    name: "nameChips",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            decorations(state) {
              const names = people()
                .map((p) => p.label.trim())
                .filter(Boolean)
                .sort((x, y) => y.length - x.length);
              if (!names.length) return null;
              const found: Decoration[] = [];
              state.doc.descendants((node, pos) => {
                if (!node.isTextblock) return true;
                const text = node.textContent;
                let i = text.indexOf("@");
                while (i !== -1) {
                  const rest = text.slice(i + 1).toLowerCase();
                  const name = names.find((n) => rest.startsWith(n.toLowerCase()) && !/[\p{L}\p{N}]/u.test(rest.charAt(n.length)));
                  if (name) found.push(Decoration.inline(pos + 1 + i, pos + 2 + i + name.length, { class: "note-mention" }));
                  i = text.indexOf("@", i + 1);
                }
                return false;
              });
              return DecorationSet.create(state.doc, found);
            },
          },
        }),
      ];
    },
  });
}

export type MentionMenu = {
  items: NamedPerson[];
  index: number;
  rect: DOMRect | null;
  pick: (p: NamedPerson) => void;
} | null;

/** Typing @ lists people; picking one writes "@Name " and tells the page (it links the note to them). */
function mentions(people: () => NamedPerson[], show: (m: MentionMenu) => void, picked: (p: NamedPerson) => void) {
  let current: SuggestionProps<NamedPerson, NamedPerson> | null = null;
  let index = 0;
  const paint = () =>
    show(current && current.items.length ? { items: current.items, index, rect: current.clientRect?.() ?? null, pick: (p) => current?.command(p) } : null);
  return Extension.create({
    name: "mentions",
    addProseMirrorPlugins() {
      return [
        Suggestion<NamedPerson, NamedPerson>({
          editor: this.editor,
          pluginKey: new PluginKey("noteMentions"),
          char: "@",
          allowSpaces: true,
          items: ({ query }) => {
            const q = query.trim().toLowerCase();
            const list = people();
            const starts = list.filter((p) => p.label.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)));
            const has = list.filter((p) => !starts.includes(p) && p.label.toLowerCase().includes(q));
            return [...starts, ...has].slice(0, 6);
          },
          command: ({ editor, range, props }) => {
            editor.chain().focus().insertContentAt(range, [{ type: "text", text: `@${props.label.trim()} ` }]).run();
            picked(props);
          },
          render: () => ({
            onStart: (props) => {
              current = props;
              index = 0;
              paint();
            },
            onUpdate: (props) => {
              current = props;
              index = Math.min(index, Math.max(0, props.items.length - 1));
              paint();
            },
            onExit: () => {
              current = null;
              show(null);
            },
            onKeyDown: ({ event }) => {
              if (!current?.items.length) return false;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                const n = current.items.length;
                index = (index + (event.key === "ArrowDown" ? 1 : n - 1)) % n;
                paint();
                return true;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                current.command(current.items[index]);
                return true;
              }
              if (event.key === "Escape") {
                show(null);
                return true;
              }
              return false;
            },
          }),
        }),
      ];
    },
  });
}

/** Pasted plain text with list, checklist or heading marks comes in formatted. */
const LOOKS_FORMATTED = /(^|\n)\s*([-*•]\s|\d+[.)]\s|#{1,3}\s)|\*\*\S/;

/**
 * The note's writing area (Dec 8, 2026): formatted as you type, like iPhone Notes. Typing "- ", "1. ",
 * "[ ] ", "## " or **bold** turns into the real thing. Reads and writes plain note text (lib/note-rich.ts).
 */
export function useNoteEditor(opts: {
  initialText: string;
  autoFocus: boolean;
  onChange: (text: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onSaveNow: () => void;
  people: NamedPerson[];
  onMentionMenu: (m: MentionMenu) => void;
  onMention: (p: NamedPerson) => void;
  onTaskHint: () => void;
}) {
  const cb = useRef(opts);
  cb.current = opts;
  const self = useRef<Editor | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        hardBreak: false,
        heading: { levels: [1, 2, 3] },
        link: { autolink: true, linkOnPaste: true, openOnClick: true, defaultProtocol: "https" },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: "Start writing…  Type [ ] for a checklist, - for a list" }),
      TaskTagPill,
      CheckedSink,
      taskHint(() => cb.current.onTaskHint()),
      nameChips(() => cb.current.people),
      mentions(
        () => cb.current.people,
        (m) => cb.current.onMentionMenu(m),
        (p) => cb.current.onMention(p),
      ),
    ],
    content: textToDoc(opts.initialText),
    autofocus: opts.autoFocus ? "end" : false,
    editorProps: {
      attributes: { class: "note-prose", "aria-label": "Note", autocapitalize: "sentences", spellcheck: "true" },
      handleKeyDown: (_view, e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          cb.current.onSaveNow();
          return true;
        }
        return false;
      },
      handlePaste: (_view, e) => {
        const data = e.clipboardData;
        const text = data?.getData("text/plain");
        if (!text || data?.getData("text/html") || !LOOKS_FORMATTED.test(text) || !self.current) return false;
        self.current.commands.insertContent((textToDoc(text.replace(/\r\n?/g, "\n")).content ?? []) as never);
        return true;
      },
    },
    onCreate: ({ editor: e }) => {
      self.current = e;
    },
    onUpdate: ({ editor: e }) => cb.current.onChange(docToText(e.getJSON() as RichNode)),
    onFocus: () => cb.current.onFocus(),
    onBlur: () => cb.current.onBlur(),
  });
  return editor;
}

/** Replaces the whole note body (a carried-over draft) without counting it as a keystroke. */
export function setNoteText(editor: Editor, text: string) {
  editor.commands.setContent(textToDoc(text) as never, { emitUpdate: false });
}

/** Takes " → task" off the line that says `line` (the newest such line), e.g. when the task is undone. */
export function removeTaskTag(editor: Editor, line: string) {
  let at: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textContent;
    const trimmed = text.trimEnd();
    if (trimmed.endsWith(TAG) && trimmed.slice(0, -TAG.length).trimEnd() === line.trimEnd()) {
      const end = pos + 1 + trimmed.length;
      at = { from: end - TASK_TAG.length, to: pos + 1 + text.length };
    }
    return false;
  });
  if (at) editor.view.dispatch(editor.state.tr.delete((at as { from: number }).from, (at as { to: number }).to));
}
