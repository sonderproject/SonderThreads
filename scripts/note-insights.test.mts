import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNoteInsightPrompt, coerceNoteInsights, MAX_INSIGHT_TASKS } from "../lib/ai/note-insights.ts";

// Tuesday Dec 1, 2026, 2:00 PM in Los Angeles (UTC-8 → getTimezoneOffset() = 480).
const now = new Date("2026-12-01T22:00:00Z");
const tzOffset = 480;

test("the prompt gives today's local date, weekday and the note", () => {
  const { system, user } = buildNoteInsightPrompt({ note: "coming back tomorrow", personName: "Cristian Figueroa", now, tzOffset });
  assert.match(user, /2026-12-01 \(Tuesday\), local time 14:00/);
  assert.match(user, /about: Cristian Figueroa/);
  assert.match(user, /coming back tomorrow/);
  assert.match(system, /JSON only/);
  assert.match(system, /Never invent/);
});

test("the note from the owner's example: a visit tomorrow, the new phone number, and the goal", () => {
  const raw = {
    tasks: [
      { title: "Cristian coming in", date: "2026-12-02", time: null, sure: true },
      { title: "Get Cristian's new phone number", date: "2026-12-02", time: null, sure: true },
    ],
    goal: "Get his guard card",
  };
  const out = coerceNoteInsights(raw, { now, tzOffset });
  assert.equal(out.tasks.length, 2);
  // 9 AM local on Dec 2 = 17:00 UTC.
  assert.equal(out.tasks[0].dueAt, "2026-12-02T17:00:00.000Z");
  assert.ok(out.tasks.every((t) => t.sure));
  assert.equal(out.goal, "Get his guard card");
});

test("a time in the note is kept", () => {
  const out = coerceNoteInsights({ tasks: [{ title: "Call with Maria", date: "2026-12-04", time: "15:30", sure: true }] }, { now, tzOffset });
  assert.equal(out.tasks[0].dueAt, "2026-12-04T23:30:00.000Z");
});

test("undated or unsure items become suggestions, never auto-created", () => {
  const out = coerceNoteInsights({ tasks: [
    { title: "Look into guard card classes", date: null, sure: true },
    { title: "Maybe check in next week", date: "2026-12-07", sure: false },
  ] }, { now, tzOffset });
  assert.deepEqual(out.tasks.map((t) => t.sure), [false, false]);
  assert.equal(out.tasks[0].dueAt, null);
});

test("anything malformed or out of range is dropped, never guessed", () => {
  const out = coerceNoteInsights({ tasks: [
    { title: "", date: "2026-12-02", sure: true },
    { title: 42, date: "2026-12-02", sure: true },
    { title: "Yesterday thing", date: "2026-11-30", sure: true },
    { title: "Bad date", date: "2026-02-30", sure: true },
    { title: "Far future", date: "2029-01-01", sure: true },
    { title: "Bad time", date: "2026-12-02", time: "25:00", sure: true },
    { title: "x".repeat(200), date: "2026-12-02", sure: true },
  ], goal: 7 }, { now, tzOffset });
  assert.deepEqual(out.tasks.map((t) => [t.title, t.dueAt, t.sure]), [
    ["Yesterday thing", null, false],
    ["Bad date", null, false],
    ["Far future", null, false],
  ], "bad dates become undated suggestions (and the 3-task cap still applies)");
  const badTime = coerceNoteInsights({ tasks: [{ title: "Bad time", date: "2026-12-02", time: "25:00", sure: true }] }, { now, tzOffset });
  assert.deepEqual(badTime.tasks.map((t) => [t.dueAt, t.sure]), [[null, false]]);
  assert.equal(out.goal, null);
  assert.deepEqual(coerceNoteInsights("not json", { now, tzOffset }), { tasks: [], goal: null });
  assert.deepEqual(coerceNoteInsights(null, { now, tzOffset }), { tasks: [], goal: null });
});

test("at most a few tasks, no duplicates, clean titles", () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ title: `Task ${i}`, date: "2026-12-02", sure: true }));
  assert.equal(coerceNoteInsights({ tasks: many }, { now, tzOffset }).tasks.length, MAX_INSIGHT_TASKS);
  const dup = coerceNoteInsights({ tasks: [
    { title: '"Call Maria"', date: "2026-12-02", sure: true },
    { title: "call maria", date: "2026-12-03", sure: true },
  ] }, { now, tzOffset });
  assert.deepEqual(dup.tasks.map((t) => t.title), ["Call Maria"]);
});
