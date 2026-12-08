"use client";

import { useRef } from "react";
import { Extension, type Editor } from "@tiptap/core";
import { useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { TASK_TAG } from "@/lib/note-format";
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
