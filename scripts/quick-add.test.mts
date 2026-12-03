import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuickAddPrompt, coerceQuickAdd, looksDated, needsAi, quickAddRules, quickDueAt } from "../lib/quick-add.ts";
import { readWhen } from "../lib/ai/date.ts";

// Thursday Dec 3, 2026, 2:00 PM in Los Angeles (UTC-8 → getTimezoneOffset() = 480).
const now = new Date("2026-12-03T22:00:00Z");
const tz = 480;

test("a time in the title is read and stripped (the Poinsettia Bowl bug)", () => {
  const r = quickAddRules("Poinsettia Bowl at 2pm", now, tz);
  assert.deepEqual(r.time, { h: 14, m: 0 });
  assert.equal(r.day, null);
  assert.equal(r.title, "Poinsettia Bowl");
});

test("a named day and time both come out of the title", () => {
  const r = quickAddRules("Call Sam Friday at 3", now, tz);
  assert.equal(r.day, "2026-12-04");
  assert.deepEqual(r.time, { h: 15, m: 0 });
  assert.equal(r.title, "Call Sam");
});

test("repeats are read too", () => {
  const r = quickAddRules("Standup every Monday at 9am", now, tz);
  assert.equal(r.recurrence, "weekly");
  assert.equal(r.day, "2026-12-07");
  assert.deepEqual(r.time, { h: 9, m: 0 });
  assert.equal(r.title, "Standup");
});

test("tomorrow, tonight and in 2 hours", () => {
  assert.equal(quickAddRules("Pay rent tomorrow", now, tz).day, "2026-12-04");
  const tonight = quickAddRules("Dinner tonight", now, tz);
  assert.equal(tonight.day, "2026-12-03");
  assert.deepEqual(tonight.time, { h: 20, m: 0 });
  const soon = readWhen("Move the car in 2 hours", now, tz);
  assert.equal(soon.day, "2026-12-03");
  assert.deepEqual(soon.time, { h: 16, m: 0 });
  assert.equal(soon.remaining, "Move the car");
});

test("a plain title keeps its words and finds nothing", () => {
  const r = quickAddRules("Call Marcus about interview", now, tz);
  assert.equal(r.title, "Call Marcus about interview");
  assert.equal(r.day, null);
  assert.equal(r.time, null);
  assert.equal(r.recurrence, null);
  assert.equal(needsAi("Call Marcus about interview", r), false);
});

test("the AI is asked only when the rules find nothing but the words sound dated", () => {
  const text = "lunch with Sam the day after the bowl game";
  assert.equal(looksDated(text), true);
  assert.equal(needsAi(text, quickAddRules(text, now, tz)), true);
  assert.equal(needsAi("Call Sam Friday", quickAddRules("Call Sam Friday", now, tz)), false);
  assert.equal(needsAi("Buy milk", quickAddRules("Buy milk", now, tz)), false);
  assert.equal(looksDated("Gift before Christmas"), true);
  assert.equal(looksDated("Pick up cake tmrw"), true);
});

test("the prompt gives today and the picked day", () => {
  const { user } = buildQuickAddPrompt({ text: "lunch with Sam", pickedDay: "2026-12-20", now, tzOffset: tz });
  assert.match(user, /2026-12-03 \(Thursday\), local time 14:00/);
  assert.match(user, /picked in the form: 2026-12-20/);
});

test("the AI's reply is checked field by field", () => {
  const rules = quickAddRules("lunch with Sam the day after the bowl game", now, tz);
  const ok = coerceQuickAdd({ title: "Lunch with Sam", date: "2026-12-21", time: "12:30", recurrence: null, person: "Sam" }, rules, { now, tzOffset: tz });
  assert.deepEqual(ok, { title: "Lunch with Sam", day: "2026-12-21", time: { h: 12, m: 30 }, recurrence: null, person: "Sam" });

  const bad = coerceQuickAdd({ title: "x", date: "2026-02-30", time: "25:00", recurrence: "yearly", person: null }, rules, { now, tzOffset: tz });
  assert.equal(bad.title, rules.title, "nothing usable → the rules' title");
  assert.equal(bad.day, null);

  const past = coerceQuickAdd({ title: "Lunch", date: "2026-11-01", time: null }, rules, { now, tzOffset: tz });
  assert.equal(past.day, null);
  const farOut = coerceQuickAdd({ title: "Lunch", date: "2028-01-01", time: null }, rules, { now, tzOffset: tz });
  assert.equal(farOut.day, null);

  assert.deepEqual(coerceQuickAdd("nonsense", rules, { now, tzOffset: tz }), rules);
  assert.deepEqual(coerceQuickAdd(null, rules, { now, tzOffset: tz }), rules);
});

test("the due time: picked day stays unless the text names one", () => {
  const local = (iso: string) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  assert.equal(local(quickDueAt({ day: null, time: { h: 14, m: 0 } }, "2026-12-20", { defaultHour: 9 })!), "2026-12-20 14:00");
  assert.equal(local(quickDueAt({ day: null, time: null }, "2026-12-20", { defaultHour: 9 })!), "2026-12-20 9:00");
  assert.equal(local(quickDueAt({ day: "2026-12-21", time: null }, "2026-12-20", { defaultHour: 9 })!), "2026-12-21 9:00");
  assert.equal(local(quickDueAt({ day: "2026-12-21", time: null }, null)!), "2026-12-21 0:00", "no default hour → all-day");
  assert.equal(quickDueAt({ day: null, time: null }, null), null);
  const base = new Date(2026, 11, 3, 14, 0);
  assert.equal(local(quickDueAt({ day: null, time: { h: 9, m: 0 } }, null, { now: base })!), "2026-12-4 9:00", "a passed time moves to tomorrow");
  assert.equal(local(quickDueAt({ day: null, time: { h: 16, m: 0 } }, null, { now: base })!), "2026-12-3 16:00");
});
