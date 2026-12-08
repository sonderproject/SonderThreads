import { test } from "node:test";
import assert from "node:assert/strict";
import { docToText, parseInline, textToDoc } from "../lib/note-rich.ts";

const roundTrip = (s: string) => docToText(textToDoc(s));

test("plain note text comes back exactly the same through the rich editor", () => {
  const samples = [
    "Just a line",
    "First paragraph\n\nSecond after a blank line",
    "## Groceries\n- [ ] milk\n- [x] eggs\n- [ ] bread → task",
    "- one\n- two\n  - nested\n  - [ ] nested check\n- three",
    "1. first\n2. second\n3. third",
    "3. starts at three\n4. next",
    "**Bold** and _italic_ and **_both_** in one line",
    "Call Sam tomorrow at 9 → task",
    "See https://example.com/a?b=1 for details.",
    "# Big\n### Small\nplain",
    "- [ ] \n- ",
    "Ends with list\n- a\n\nThen a paragraph",
  ];
  for (const s of samples) assert.equal(roundTrip(s), s, s);
});

test("lines are read as the right kind of block", () => {
  const doc = textToDoc("## Plan\n- [x] done\n1. a\n• b\nplain");
  assert.deepEqual(
    doc.content!.map((b) => b.type),
    ["heading", "taskList", "orderedList", "bulletList", "paragraph"],
  );
  assert.equal(doc.content![1].content![0].attrs!.checked, true);
});

test("older spellings are tidied, not lost", () => {
  assert.equal(roundTrip("* star bullet\n• dot bullet"), "- star bullet\n- dot bullet");
  assert.equal(roundTrip("1) one\n1) two"), "1. one\n2. two");
  assert.equal(roundTrip("an *italic* word"), "an _italic_ word");
  assert.equal(roundTrip("* [X] shouty tick"), "- [x] shouty tick");
});

test("marks and links", () => {
  const nodes = parseInline("**hi** www.site.com");
  assert.deepEqual(nodes[0].marks, [{ type: "bold" }]);
  assert.equal(nodes[2].marks![0].attrs!.href, "https://www.site.com");
  // A link whose words differ from its address keeps both.
  assert.equal(
    docToText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "here", marks: [{ type: "link", attrs: { href: "https://x.co" } }] }] }] }),
    "here (https://x.co)",
  );
  // Spaces stay outside the marks, so the text reads back the same.
  assert.equal(
    docToText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a " }, { type: "text", text: "bold ", marks: [{ type: "bold" }] }, { type: "text", text: "word" }] }] }),
    "a **bold** word",
  );
  assert.equal(roundTrip("file_name_here and 2*3*4"), "file_name_here and 2*3*4");
});

test("an empty note is one empty line", () => {
  assert.deepEqual(textToDoc(""), { type: "doc", content: [{ type: "paragraph" }] });
  assert.equal(docToText(textToDoc("")), "");
});
