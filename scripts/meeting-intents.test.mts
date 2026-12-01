import { test } from "node:test";
import assert from "node:assert/strict";
import { detectCheckIn, detectEvent, detectRecap } from "../lib/ai/meeting-intents.ts";

// Monday Nov 30, 2026, 10:00 AM in Los Angeles (UTC-8 → getTimezoneOffset() = 480).
const now = new Date("2026-11-30T18:00:00Z");
const tz = 480;
const people = [
  { id: "t", displayName: "Thomas Reed", firstName: "Thomas", lastName: "Reed" },
  { id: "a", displayName: "Ana Ortiz", firstName: "Ana", lastName: "Ortiz" },
];
const local = (iso: string) => new Date(new Date(iso).getTime() - tz * 60_000).toISOString().slice(0, 16);

test("schedule a meeting at 5 o'clock tomorrow → a 1-hour event tomorrow at 5 PM", () => {
  const e = detectEvent("Schedule a meeting at 5 o'clock tomorrow", people, now, tz)!;
  assert.ok(e);
  assert.equal(e.title, "Meeting");
  assert.equal(local(e.startsAt), "2026-12-01T17:00");
  assert.equal(new Date(e.endsAt).getTime() - new Date(e.startsAt).getTime(), 3_600_000);
});

test("events with a known person or a topic get a useful title", () => {
  const a = detectEvent("set up a call with Thomas Friday at 3pm", people, now, tz)!;
  assert.equal(a.title, "Call with Thomas Reed");
  assert.equal(a.personId, "t");
  assert.equal(local(a.startsAt), "2026-12-04T15:00");
  const b = detectEvent("book an appointment with the landlord tomorrow at 10am", people, now, tz)!;
  assert.equal(b.title, "Appointment with the landlord");
  const c = detectEvent("meeting with Ana tomorrow at 2pm", people, now, tz)!;
  assert.equal(c.title, "Meeting with Ana Ortiz");
});

test("no date or time → not an event (stays a task)", () => {
  assert.equal(detectEvent("schedule a meeting with Thomas", people, now, tz), null);
  assert.equal(detectEvent("call Thomas tomorrow", people, now, tz), null);
});

test("I met with Thomas today… → note, meeting, follow-up tomorrow 9 AM", () => {
  const r = detectRecap("I met with Thomas today and he wants to go through with the proposal", people, now, tz)!;
  assert.ok(r);
  assert.equal(r.personId, "t");
  assert.equal(r.daysAgo, 0);
  assert.equal(r.taskTitle, "Follow up with Thomas: wants to go through with the proposal");
  assert.equal(local(r.taskDueAt), "2026-12-01T09:00");
  assert.match(r.note, /proposal/);
});

test("recap variants: yesterday, talked to, a follow-up day, a new name", () => {
  const y = detectRecap("Talked to Ana yesterday, she needs the invoice resent", people, now, tz)!;
  assert.equal(y.personId, "a");
  assert.equal(y.daysAgo, 1);
  assert.equal(y.taskTitle, "Follow up with Ana: needs the invoice resent");
  const f = detectRecap("Had a call with Thomas, follow up Friday", people, now, tz)!;
  assert.equal(local(f.taskDueAt).slice(0, 10), "2026-12-04");
  assert.equal(f.taskTitle, "Follow up with Thomas Reed");
  const n = detectRecap("I met with Jordan Blake today about the website", people, now, tz)!;
  assert.equal(n.personId, null);
  assert.equal(n.name, "Jordan Blake");
});

test("ordinary notes and tasks aren't recaps", () => {
  assert.equal(detectRecap("Meet with Thomas tomorrow", people, now, tz), null);
  assert.equal(detectRecap("Thomas got the job", people, now, tz), null);
  assert.equal(detectRecap("I need to call Thomas", people, now, tz), null);
});

test("check-ins: 'check in Maria' and friends log a visit now; a future time stays a calendar event", () => {
  const ppl = [{ id: "m", displayName: "Maria Lopez", firstName: "Maria", lastName: "Lopez" }] as Parameters<typeof detectCheckIn>[1];
  const now = new Date("2026-12-01T18:00:00Z");
  for (const said of ["Check in Maria", "check Maria in", "Log a visit with Maria", "log check-in for Maria Lopez", "Maria is here", "Maria just arrived", "check-in Maria."]) {
    assert.deepEqual(detectCheckIn(said, ppl, now, 480), { personId: "m", name: null }, said);
  }
  assert.deepEqual(detectCheckIn("Check in Jordan Blake", ppl, now, 480), { personId: null, name: "Jordan Blake" });
  assert.equal(detectCheckIn("check-in with Maria tomorrow at 3pm", ppl, now, 480), null);
  assert.equal(detectCheckIn("I checked in with Maria today", ppl, now, 480), null);
  assert.equal(detectCheckIn("Buy milk", ppl, now, 480), null);
  assert.equal(detectCheckIn("Check in with Maria about the lease", ppl, now, 480), null, "a follow-up, not a visit");
  assert.equal(detectCheckIn("check in on Maria", ppl, now, 480), null);
  assert.equal(detectCheckIn("Someone is here", ppl, now, 480), null);
});
