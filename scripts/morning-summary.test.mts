import { test } from "node:test";
import assert from "node:assert/strict";
import { morningSummary } from "../lib/morning-summary.ts";

test("says what's on today, briefly, without client names", () => {
  assert.deepEqual(
    morningSummary({ appointments: 0, first: null, dueToday: 0, overdue: 0, task: null }),
    { title: "Your day", body: "Nothing due today. A clear day to get ahead." },
    "quiet day: still sent every morning",
  );
  assert.deepEqual(
    morningSummary({ appointments: 0, first: null, dueToday: 0, overdue: 0, task: null, next: { title: "Send the proposal", day: "Monday" } }),
    { title: "Your day", body: "Nothing due today. Next up: Send the proposal on Monday." },
    "quiet day names the next task this week",
  );
  assert.deepEqual(
    morningSummary({ appointments: 3, first: { time: "9:30 AM" }, dueToday: 2, overdue: 1, task: { title: "Call the landlord" } }),
    { title: "Your day", body: "3 appointments, 2 tasks due, 1 overdue. First at 9:30 AM. Top task: Call the landlord." },
  );
  assert.equal(morningSummary({ appointments: 1, first: { time: "10 AM" }, dueToday: 0, overdue: 0, task: null })!.body, "1 appointment. First at 10 AM.");
  assert.equal(morningSummary({ appointments: 0, first: null, dueToday: 1, overdue: 0, task: { title: "Send invoice" } })!.body, "1 task due. Top task: Send invoice.");
});
