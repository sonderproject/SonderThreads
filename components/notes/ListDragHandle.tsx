"use client";

import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { GripVertical } from "lucide-react";

const ITEMS = new Set(["listItem", "taskItem"]);

/** Where the list item shown by `li` starts in the document. */
function itemPos(editor: Editor, li: HTMLElement): number | null {
  const p = li.querySelector(":scope > p, :scope > div > p");
  if (!p) return null;
  try {
    const $p = editor.state.doc.resolve(editor.view.posAtDOM(p, 0));
    for (let d = $p.depth; d > 0; d--) if (ITEMS.has($p.node(d).type.name)) return $p.before(d);
  } catch {}
  return null;
}

const siblingsOf = (li: HTMLElement) => [...(li.parentElement?.children ?? [])].filter((c): c is HTMLElement => c.tagName === "LI");

/**
 * Drag to reorder list and checklist items (Dec 8, 2026). A grip shows by the item under the pointer
 * (desktop, to its left) or the line you're on (phones, at the right edge); drag it up or down within
 * its list. Moves the item with anything nested under it. Plain pointer events, no extra library.
 */
export function ListDragHandle({ editor, children }: { editor: Editor; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [li, setLi] = useState<HTMLElement | null>(null);
  const [drag, setDrag] = useState<{ index: number; line: number; top: number; height: number } | null>(null);
  // The item being dragged (never restyled: ProseMirror redraws an item whose markup changes).
  const dragged = useRef<HTMLElement | null>(null);
  const hovering = useRef(false);

  // Phones (and keyboard users): the item the cursor is in.
  useEffect(() => {
    const follow = () => {
      if (hovering.current || drag) return;
      try {
        const at = editor.view.domAtPos(editor.state.selection.from).node;
        const el = (at instanceof HTMLElement ? at : at.parentElement)?.closest("li");
        setLi(el && editor.view.dom.contains(el) && editor.isFocused ? (el as HTMLElement) : null);
      } catch {
        setLi(null);
      }
    };
    editor.on("selectionUpdate", follow);
    editor.on("focus", follow);
    editor.on("blur", follow);
    return () => {
      editor.off("selectionUpdate", follow);
      editor.off("focus", follow);
      editor.off("blur", follow);
    };
  }, [editor, drag]);

  const show = li && box.current?.contains(li) && siblingsOf(li).length > 1 ? li : null;
  let top = 0;
  if (show && box.current) {
    const p = show.querySelector(":scope > p, :scope > div > p") ?? show;
    const r = p.getBoundingClientRect();
    const line = Math.min(r.height, parseFloat(getComputedStyle(p).lineHeight) || r.height);
    top = r.top - box.current.getBoundingClientRect().top + line / 2 - 14;
  }

  function slot(y: number, items: HTMLElement[]) {
    let index = items.length;
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        index = i;
        break;
      }
    }
    const boxTop = box.current!.getBoundingClientRect().top;
    const edge = index < items.length ? items[index].getBoundingClientRect().top : items[items.length - 1].getBoundingClientRect().bottom;
    return { index, line: edge - boxTop };
  }

  function start(e: React.PointerEvent<HTMLButtonElement>) {
    if (!show) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragged.current = show;
    const r = show.getBoundingClientRect();
    const boxTop = box.current!.getBoundingClientRect().top;
    setDrag({ ...slot(e.clientY, siblingsOf(show)), top: r.top - boxTop, height: r.height });
  }
  function move(e: React.PointerEvent) {
    const el = dragged.current;
    if (drag && el) setDrag({ ...drag, ...slot(e.clientY, siblingsOf(el)) });
  }
  function end() {
    const el = dragged.current;
    dragged.current = null;
    if (!drag || !el) return setDrag(null);
    const items = siblingsOf(el);
    const from = itemPos(editor, el);
    const node = from == null ? null : editor.state.doc.nodeAt(from);
    const last = items[items.length - 1];
    const lastPos = itemPos(editor, last);
    const target =
      drag.index < items.length ? itemPos(editor, items[drag.index]) : lastPos == null ? null : lastPos + editor.state.doc.nodeAt(lastPos)!.nodeSize;
    setDrag(null);
    if (from == null || !node || target == null || target === from || target === from + node.nodeSize) return;
    const tr = editor.state.tr.delete(from, from + node.nodeSize);
    tr.insert(tr.mapping.map(target), node);
    editor.view.dispatch(tr.scrollIntoView());
  }

  return (
    <div
      ref={box}
      className="relative"
      onMouseMove={(e) => {
        if (drag) return;
        const el = (e.target as HTMLElement).closest?.("li");
        if (el && editor.view.dom.contains(el)) {
          hovering.current = true;
          setLi(el as HTMLElement);
        }
      }}
      onMouseLeave={() => {
        hovering.current = false;
        if (!drag) setLi(null);
      }}
    >
      {children}
      {show && (
        <button
          type="button"
          aria-label="Drag to move"
          title="Drag to move"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute flex h-7 w-6 cursor-grab touch-none items-center justify-center rounded-md text-text-faint hover:bg-bg-hover hover:text-text active:cursor-grabbing max-sm:right-0 sm:-left-8"
          style={{ top }}
        >
          <GripVertical className="h-4 w-4" aria-hidden />
        </button>
      )}
      {drag && (
        <div
          className="pointer-events-none absolute inset-x-0 rounded-lg"
          style={{ top: drag.top, height: drag.height, background: "var(--surface)", opacity: 0.55 }}
          aria-hidden
        />
      )}
      {drag && <div className="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-accent" style={{ top: drag.line - 1 }} aria-hidden />}
    </div>
  );
}
