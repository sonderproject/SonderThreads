import { test } from "node:test";
import assert from "node:assert/strict";
import { extractDate } from "../lib/ai/date.ts";

// Wall dates in UTC (tzOffset 0) so the day is what's checked.
const day = (text: string, now: string) => extractDate(text, new Date(now), 0).date?.slice(0, 10);

test("next <weekday> is that day of next week", () => {
  // Thursday Dec 3, 2026
  assert.equal(day("follow up next tuesday at 3pm", "2026-12-03T15:00:00Z"), "2026-12-08");
  assert.equal(day("next friday", "2026-12-03T15:00:00Z"), "2026-12-11");
  assert.equal(day("next monday", "2026-12-03T15:00:00Z"), "2026-12-07");
  // Monday Dec 7, 2026: this week's Tuesday is tomorrow, so next Tuesday is the 15th
  assert.equal(day("next tuesday", "2026-12-07T15:00:00Z"), "2026-12-15");
  assert.equal(day("next monday", "2026-12-07T15:00:00Z"), "2026-12-14");
});

test("a bare weekday is the next time it comes around", () => {
  assert.equal(day("tuesday", "2026-12-03T15:00:00Z"), "2026-12-08");
  assert.equal(day("thursday", "2026-12-03T15:00:00Z"), "2026-12-10");
  assert.equal(day("this friday", "2026-12-03T15:00:00Z"), "2026-12-04");
});

test("extractTime: the time of day in a calendar title (Dec 3, 2026 bug: 'at 2pm' saved at 9 AM)", async () => {
  const { extractTime } = await import("../lib/ai/date.ts");
  assert.deepEqual(extractTime("ponsettia bowl at 2pm"), { time: { h: 14, m: 0 }, remaining: "ponsettia bowl" });
  assert.deepEqual(extractTime("Poinsettia Bowl 2:30 pm"), { time: { h: 14, m: 30 }, remaining: "Poinsettia Bowl" });
  assert.deepEqual(extractTime("call Sam at 3"), { time: { h: 15, m: 0 }, remaining: "call Sam" });
  assert.equal(extractTime("dentist").time, null);
  assert.equal(extractTime("in 2 hours check oven").time, null);
});
