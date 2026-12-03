// Note title, checklist and "make a task" helpers (lib/note-format.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasTaskTag, joinTitle, lineAt, splitTitle, tagTaskLine, taskTextFromLine, toggleCheckLine } from "../lib/note-format.ts";

test("title line round-trips and never swallows a normal first line", () => {
  assert.deepEqual(splitTitle("# Budget\nline 1\nline 2"), { title: "Budget", body: "line 1\nline 2" });
  assert.deepEqual(splitTitle("# Budget"), { title: "Budget", body: "" });
  assert.deepEqual(splitTitle("Just text\n# not a title"), { title: "", body: "Just text\n# not a title" });
  assert.deepEqual(splitTitle("## Sub heading\nx"), { title: "", body: "## Sub heading\nx" });
  for (const c of ["# T\nbody", "# T", "plain", "", "# T\n\n- [ ] a"]) {
    const { title, body } = splitTitle(c);
    assert.equal(joinTitle(title, body), c);
  }
  assert.equal(joinTitle("  ", "body"), "body");
  assert.equal(joinTitle("Two\nlines", ""), "# Two lines");
});

test("checklist items tick and untick; other lines are untouched", () => {
  const c = "Groceries\n- [ ] milk\n- [x] eggs\n  * [ ] nested\n- plain";
  assert.equal(toggleCheckLine(c, 1), "Groceries\n- [x] milk\n- [x] eggs\n  * [ ] nested\n- plain");
  assert.equal(toggleCheckLine(c, 2), "Groceries\n- [ ] milk\n- [ ] eggs\n  * [ ] nested\n- plain");
  assert.equal(toggleCheckLine(c, 3), "Groceries\n- [ ] milk\n- [x] eggs\n  - [x] nested\n- plain");
  assert.equal(toggleCheckLine(c, 4), c);
  assert.equal(toggleCheckLine(c, 0), c);
  assert.equal(toggleCheckLine(c, 99), c);
});

test("a line becomes clean task text and gets tagged once", () => {
  assert.equal(taskTextFromLine("- [ ] **Call** Sam back Friday"), "Call Sam back Friday");
  assert.equal(taskTextFromLine("2. Send the _proposal_"), "Send the proposal");
  assert.equal(taskTextFromLine("# Book venue → task"), "Book venue");
  const text = "a\ncall Sam\nb";
  const { start } = lineAt(text, 4);
  assert.equal(start, 2);
  const tagged = tagTaskLine(text, start);
  assert.equal(tagged, "a\ncall Sam → task\nb");
  assert.ok(hasTaskTag(lineAt(tagged, 4).text));
  assert.equal(tagTaskLine(tagged, start), tagged);
  assert.equal(tagTaskLine(tagged, start, true), text);
});
