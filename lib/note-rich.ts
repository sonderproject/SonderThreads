/**
 * Note text ⇄ the rich editor (Dec 8, 2026). Notes are still stored as plain text (lib/note-format.ts):
 *   ## Heading        # / ## / ### at the start of a line
 *   - item            a bullet (also * or •); "1. item" a numbered list
 *   - [ ] item        a checklist item, "- [x]" ticked
 *   **bold** _italic_ (or *italic*)
 *   two spaces        before a list line nest it one level deeper
 * The editor works on a document tree; this file turns one into the other, so exports, backups, search,
 * cards and the note reading never see anything but plain text. No imports, so the tests run it as is.
 */

export type RichMark = { type: string; attrs?: Record<string, unknown> };
export type RichNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
};

type ListType = "bulletList" | "orderedList" | "taskList";

const CHECK = /^(\s*)[-*]\s+\[( |x|X)\]\s+(.*)$/;
const BULLET = /^(\s*)[-*•]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d+)[.)]\s+(.*)$/;
const HEADING = /^(#{1,3})\s+(.*)$/;
const URL_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
const TRAILING = /[.,;:!?)\]]+$/;
const INLINE = /\*\*(.+?)\*\*|(?<![\w*])_(.+?)_(?!\w)|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/g;

function depthOf(indent: string): number {
  return Math.floor(indent.replace(/\t/g, "  ").length / 2);
}

/** Links inside a stretch of plain text. */
function linkify(text: string, marks: RichMark[]): RichNode[] {
  const out: RichNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const trail = m[0].match(TRAILING)?.[0] ?? "";
    const url = trail ? m[0].slice(0, -trail.length) : m[0];
    if (!url) continue;
    if (m.index! > last) out.push(textNode(text.slice(last, m.index), marks));
    const href = url.startsWith("www.") ? `https://${url}` : url;
    out.push(textNode(url, [...marks, { type: "link", attrs: { href } }]));
    last = m.index! + url.length;
  }
  if (last < text.length) out.push(textNode(text.slice(last), marks));
  return out;
}

function textNode(text: string, marks: RichMark[]): RichNode {
  return marks.length ? { type: "text", text, marks } : { type: "text", text };
}

/** "**bold** and _italic_" → text nodes with marks. */
export function parseInline(text: string, marks: RichMark[] = []): RichNode[] {
  const out: RichNode[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(INLINE.source, "g"))) {
    if (m.index! > last) out.push(...linkify(text.slice(last, m.index), marks));
    const bold = m[1] !== undefined;
    const inner = bold ? m[1] : (m[2] ?? m[3]);
    const mark = bold ? "bold" : "italic";
    out.push(...parseInline(inner, marks.some((k) => k.type === mark) ? marks : [...marks, { type: mark }]));
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(...linkify(text.slice(last), marks));
  return out.filter((n) => n.text);
}

function paragraph(text: string): RichNode {
  const content = parseInline(text);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

/** Plain note text (without the title line) → the editor's document. */
export function textToDoc(text: string): RichNode {
  const blocks: RichNode[] = [];
  // Open lists, one per nesting depth: stack[d] is the list at depth d.
  let stack: { type: ListType; node: RichNode }[] = [];

  for (const line of text.split("\n")) {
    const check = line.match(CHECK);
    const num = !check ? line.match(NUMBERED) : null;
    const bullet = !check && !num ? line.match(BULLET) : null;
    if (!check && !num && !bullet) {
      stack = [];
      const h = line.match(HEADING);
      blocks.push(h ? { type: "heading", attrs: { level: h[1].length }, content: parseInline(h[2]) } : paragraph(line));
      continue;
    }
    const type: ListType = check ? "taskList" : num ? "orderedList" : "bulletList";
    const indent = (check ?? num ?? bullet)![1];
    const words = check ? check[3] : num ? num[3] : bullet![2];
    const item: RichNode = check
      ? { type: "taskItem", attrs: { checked: check[2].toLowerCase() === "x" }, content: [paragraph(words)] }
      : { type: "listItem", content: [paragraph(words)] };

    const depth = Math.min(depthOf(indent), stack.length);
    stack = stack.slice(0, depth + 1);
    if (stack[depth]?.type === type) {
      stack[depth].node.content!.push(item);
      continue;
    }
    stack = stack.slice(0, depth);
    const list: RichNode = { type, content: [item] };
    if (type === "orderedList") list.attrs = { start: Number(num![2]) };
    if (depth === 0) blocks.push(list);
    else {
      const parentItems = stack[depth - 1].node.content!;
      parentItems[parentItems.length - 1].content!.push(list);
    }
    stack.push({ type, node: list });
  }
  return { type: "doc", content: blocks.length ? blocks : [{ type: "paragraph" }] };
}

/** Text nodes → "**bold** _italic_", links back to their address. */
export function inlineToText(nodes: RichNode[] = []): string {
  const segs = nodes
    .filter((n) => n.type === "text" && n.text)
    .map((n) => {
      const marks = n.marks ?? [];
      const link = marks.find((m) => m.type === "link");
      let text = n.text!;
      const href = typeof link?.attrs?.href === "string" ? link.attrs.href : "";
      if (href && href !== text && href !== `https://${text}` && href !== `http://${text}`) text = `${text} (${href})`;
      return { text, b: marks.some((m) => m.type === "bold"), i: marks.some((m) => m.type === "italic") };
    });

  const wrap = (s: string, marker: string) => {
    const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return m[2] ? `${m[1]}${marker}${m[2]}${marker}${m[3]}` : s;
  };
  // Runs of the same flag, joined: italic inside, bold outside.
  const runs = <T,>(list: T[], key: (t: T) => boolean) => {
    const out: { on: boolean; items: T[] }[] = [];
    for (const t of list) {
      const on = key(t);
      if (out.length && out[out.length - 1].on === on) out[out.length - 1].items.push(t);
      else out.push({ on, items: [t] });
    }
    return out;
  };
  return runs(segs, (s) => s.b)
    .map((b) => {
      const inner = runs(b.items, (s) => s.i)
        .map((r) => {
          const t = r.items.map((s) => s.text).join("");
          return r.on ? wrap(t, "_") : t;
        })
        .join("");
      return b.on ? wrap(inner, "**") : inner;
    })
    .join("");
}

function listToLines(list: RichNode, depth: number): string[] {
  const lines: string[] = [];
  const pad = "  ".repeat(depth);
  const start = Number(list.attrs?.start ?? 1) || 1;
  (list.content ?? []).forEach((item, i) => {
    const marker =
      list.type === "taskList" ? `- [${item.attrs?.checked ? "x" : " "}] ` : list.type === "orderedList" ? `${start + i}. ` : "- ";
    const [first, ...rest] = item.content ?? [];
    lines.push(pad + marker + (first?.type === "paragraph" ? inlineToText(first.content) : ""));
    for (const child of rest) {
      if (child.type === "bulletList" || child.type === "orderedList" || child.type === "taskList") lines.push(...listToLines(child, depth + 1));
      else lines.push(...blockToLines(child).map((l) => `${"  ".repeat(depth + 1)}${l}`));
    }
  });
  return lines;
}

function blockToLines(block: RichNode): string[] {
  switch (block.type) {
    case "paragraph":
      return [inlineToText(block.content)];
    case "heading":
      return [`${"#".repeat(Math.min(3, Math.max(1, Number(block.attrs?.level) || 2)))} ${inlineToText(block.content)}`];
    case "bulletList":
    case "orderedList":
    case "taskList":
      return listToLines(block, 0);
    default:
      return (block.content ?? []).flatMap(blockToLines);
  }
}

/** The editor's document → plain note text. Trailing empty lines are dropped. */
export function docToText(doc: RichNode): string {
  return (doc.content ?? []).flatMap(blockToLines).join("\n").replace(/\n+$/, "");
}
