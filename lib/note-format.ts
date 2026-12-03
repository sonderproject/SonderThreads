/**
 * Plain helpers for note text (Dec 3, 2026): the title line, checklists and "make a task from this line".
 * Everything stays in the note's own text, so exports, backups and search keep working unchanged:
 *   # Title           the first line, when it's a heading, is the note's title
 *   - [ ] item        an open checklist item
 *   - [x] item        a ticked one
 *   call Sam → task   a line already turned into a task
 * No imports, so the editor, the cards and the tests share it.
 */

export const CHECK_LINE = /^(\s*)[-*]\s+\[( |x|X)\]\s+/;
export const TASK_TAG = " → task";

/** "# Title\nbody" → { title: "Title", body: "body" }. No heading first → no title. */
export function splitTitle(content: string): { title: string; body: string } {
  const m = content.match(/^#\s+([^\n]*)(?:\n|$)/);
  if (!m) return { title: "", body: content };
  return { title: m[1], body: content.slice(m[0].length) };
}

/** The reverse of splitTitle. An empty title leaves the body as it is. */
export function joinTitle(title: string, body: string): string {
  const t = title.replace(/\n/g, " ").trim();
  if (!t) return body;
  return body ? `# ${t}\n${body}` : `# ${t}`;
}

/** Ticks or unticks the checklist item on line `index` (0-based); any other line is left alone. */
export function toggleCheckLine(content: string, index: number): string {
  const lines = content.split("\n");
  const line = lines[index];
  const m = line?.match(CHECK_LINE);
  if (!m) return content;
  const done = m[2].toLowerCase() === "x";
  lines[index] = line.replace(CHECK_LINE, `${m[1]}- [${done ? " " : "x"}] `);
  return lines.join("\n");
}

/** The line around a cursor position: where it starts and ends, and its text. */
export function lineAt(text: string, pos: number): { start: number; end: number; text: string } {
  const start = text.lastIndexOf("\n", pos - 1) + 1;
  const nl = text.indexOf("\n", pos);
  const end = nl === -1 ? text.length : nl;
  return { start, end, text: text.slice(start, end) };
}

/** What a line says, without list markers, a checkbox, heading marks, bold/italic marks or the task tag. */
export function taskTextFromLine(line: string): string {
  return line
    .replace(TASK_TAG, "")
    .replace(CHECK_LINE, "")
    .replace(/^#{1,3}\s+|^\s*[-*•]\s+|^\s*\d+[.)]\s+/, "")
    .replace(/\*\*|__/g, "")
    .replace(/(^|\s)_(\S.*?\S|\S)_(?=\s|$)/g, "$1$2")
    .trim();
}

export function hasTaskTag(line: string): boolean {
  return line.trimEnd().endsWith(TASK_TAG.trim());
}

/** Adds (or, with `remove`, takes off) the task tag at the end of the line that starts at `lineStart`. */
export function tagTaskLine(text: string, lineStart: number, remove = false): string {
  const { end, text: line } = lineAt(text, lineStart);
  const next = remove ? line.replace(/\s*→ task\s*$/, "") : hasTaskTag(line) ? line : `${line.trimEnd()}${TASK_TAG}`;
  return text.slice(0, lineStart) + next + text.slice(end);
}
