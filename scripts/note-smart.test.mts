import { test } from "node:test";
import assert from "node:assert/strict";
import { looksLikeTask, suggestPerson } from "../lib/note-smart.ts";

const people = [
  { id: "1", label: "Dana Lopez" },
  { id: "2", label: "Sam Reed" },
  { id: "3", label: "Sam Ortiz" },
  { id: "4", label: "Al Green" },
  { id: "5", label: "Priya" },
];

test("a note that names one person offers to link them", () => {
  assert.equal(suggestPerson("Kickoff with Dana Lopez", people)?.id, "1");
  assert.equal(suggestPerson("kickoff with dana", people)?.id, "1");
  assert.equal(suggestPerson("Priya wants two options", people)?.id, "5");
  assert.equal(suggestPerson("Called Sam Ortiz back", people)?.id, "3");
});

test("it never guesses", () => {
  assert.equal(suggestPerson("Call Sam back", people), null, "two Sams");
  assert.equal(suggestPerson("Al said yes", people), null, "first names under 3 letters");
  assert.equal(suggestPerson("Dana and Priya met", people), null, "two people");
  assert.equal(suggestPerson("Danalyn called", people), null, "part of a word");
  assert.equal(suggestPerson("Nothing here", people), null);
});

test("lines that read like to-dos", () => {
  const now = new Date("2026-12-08T15:00:00Z");
  assert.equal(looksLikeTask("Call Sam back", now, 0), true);
  assert.equal(looksLikeTask("- [ ] email the proposal", now, 0), true);
  assert.equal(looksLikeTask("Contract review on Friday", now, 0), true);
  assert.equal(looksLikeTask("She wants two options", now, 0), false);
  assert.equal(looksLikeTask("Call", now, 0), false, "one word");
  assert.equal(looksLikeTask("Call Sam back → task", now, 0), false, "already a task");
});
