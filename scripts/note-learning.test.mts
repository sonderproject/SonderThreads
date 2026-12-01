import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientContextText, genericTitle, learnablePhrases, nameWords, offerLearned, usualFollowUps, LEARNED_PER_ROLE,
} from "../lib/note-learning.ts";

test("learns clauses from a note, skipping short bits, numbers, emails and links", () => {
  const out = learnablePhrases([
    { role: "did", text: "Discussed next steps for the job search. Ok. Called 555-123-4567; emailed him at a@b.com" },
    { role: "plan", text: "- check in again in two weeks\nsee https://example.com for forms" },
  ]);
  assert.deepEqual(out, [
    { role: "did", phrase: "Discussed next steps for the job search" },
    { role: "plan", phrase: "Check in again in two weeks" },
  ]);
});

test("offers only phrases used for 3+ different people, with no client names", () => {
  const names = nameWords(["Cristian Figueroa", "Maria Lopez", "Al"]);
  const offered = offerLearned([
    { role: "did", phrase: "Discussed next steps for the job search", people: 4, uses: 9 },
    { role: "did", phrase: "Helped Maria fill out the application", people: 5, uses: 12 },
    { role: "did", phrase: "Reviewed his resume together", people: 2, uses: 20 },
    { role: "plan", phrase: "Check in again in two weeks", people: 3, uses: 3 },
    { role: "plan", phrase: "Already a starter phrase", people: 6, uses: 6 },
  ], names, new Set(["already a starter phrase"]));
  assert.deepEqual(offered.did, ["Discussed next steps for the job search"]);
  assert.deepEqual(offered.plan, ["Check in again in two weeks"]);
  assert.ok(!names.has("al"), "very short names aren't used for matching");
});

test("at most a few learned phrases per section, most used first", () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ role: "how" as const, phrase: `Pattern number ${i} here`, people: 3, uses: i }));
  const offered = offerLearned(rows, new Set(), new Set());
  assert.equal(offered.how.length, LEARNED_PER_ROLE);
  assert.equal(offered.how[0], "Pattern number 7 here");
});

test("task titles become habits across people, with the usual number of days", () => {
  assert.equal(genericTitle({ title: "Check in with Maria", firstName: "Maria", displayName: "Maria Lopez" }), "Check in with {first}");
  assert.equal(genericTitle({ title: "Get Cristian's new phone number", firstName: "Cristian", displayName: "Cristian Figueroa" }), "Get {first}'s new phone number");
  const past = [
    { title: "Check in with Maria", personId: "1", firstName: "Maria", displayName: "Maria Lopez", days: 14 },
    { title: "Check in with Tom", personId: "2", firstName: "Tom", displayName: "Tom Becker", days: 13 },
    { title: "Check in with Aisha", personId: "3", firstName: "Aisha", displayName: "Aisha Khan", days: 15 },
    { title: "Check in with Maria", personId: "1", firstName: "Maria", displayName: "Maria Lopez", days: 30 },
    { title: "Send Tom the invoice", personId: "2", firstName: "Tom", displayName: "Tom Becker", days: 1 },
  ];
  assert.deepEqual(usualFollowUps(past, "Cristian", []), [{ title: "Check in with Cristian", days: 14, people: 3 }]);
  assert.deepEqual(usualFollowUps(past, "Cristian", ["check in with cristian"]), [], "skips one that's already open");
});

test("the AI only gets this one person's own context", () => {
  assert.equal(clientContextText({ goal: null, lastNote: null, openTasks: [] }), null);
  const text = clientContextText({ goal: "Get his guard card", lastNote: { date: "Dec 1", text: "Getting a phone,\ncoming back tomorrow" }, openTasks: ["Get Cristian's new phone number"] });
  assert.equal(text, "Goal: Get his guard card\nLast note (Dec 1): Getting a phone, coming back tomorrow\nOpen follow-ups: Get Cristian's new phone number");
});
