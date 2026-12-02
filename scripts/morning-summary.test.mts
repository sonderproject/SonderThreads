import { test } from "node:test";
import assert from "node:assert/strict";
import { morningSummary } from "../lib/morning-summary.ts";

test("says what's on today, briefly, without client names", () => {
  assert.equal(morningSummary({ appointments: 0, first: null, dueToday: 0, overdue: 0, task: null }), null, "quiet day: no notification");
  assert.deepEqual(
    morningSummary({ appointments: 3, first: { time: "9:30 AM" }, dueToday: 2, overdue: 1, task: { title: "Call the landlord" } }),
    { title: "Your day", body: "3 appointments, 2 tasks due, 1 overdue. First at 9:30 AM. Top task: Call the landlord." },
  );
  assert.equal(morningSummary({ appointments: 1, first: { time: "10 AM" }, dueToday: 0, overdue: 0, task: null })!.body, "1 appointment. First at 10 AM.");
  assert.equal(morningSummary({ appointments: 0, first: null, dueToday: 1, overdue: 0, task: { title: "Send invoice" } })!.body, "1 task due. Top task: Send invoice.");
});
