import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLetter, defaultKind, goalMet, signatureLines } from "../lib/client-letter-shared.ts";

const base = {
  fullName: "Dana Lee",
  firstName: "Dana",
  orgName: "Harbor Community Services",
  enrolledOn: "March 3, 2026",
  programs: ["Rapid Rehousing"],
  goal: "Find stable housing",
  reached: [] as { name: string; on: string }[],
  visits: 12,
  lastVisit: "November 30, 2026",
  exit: null,
  visitWord: "check-in",
  visitsWord: "check-ins",
};

test("still enrolled, nothing reached yet → enrollment letter", () => {
  assert.equal(defaultKind(base), "enrollment");
  const l = buildLetter("enrollment", base, { to: "", dob: null, extra: null });
  assert.equal(l.salutation, "To whom it may concern,");
  assert.equal(
    l.paragraphs[0],
    "This letter confirms that Dana Lee has been enrolled with Harbor Community Services since March 3, 2026 in the Rapid Rehousing program. Dana is currently an active participant and has attended 12 check-ins with us, most recently on November 30, 2026.",
  );
  assert.equal(l.paragraphs[1], "Dana's goal with us: Find stable housing.");
  assert.equal(l.rows.length, 0);
});

test("date of birth, a custom To line and an extra sentence", () => {
  const l = buildLetter("enrollment", base, { to: "Dear Housing Authority:", dob: "May 2, 1990", extra: "Dana attends every week" });
  assert.equal(l.salutation, "Dear Housing Authority,");
  assert.match(l.paragraphs[0], /Dana Lee \(date of birth May 2, 1990\) has been enrolled/);
  assert.ok(l.paragraphs.includes("Dana attends every week."));
});

test("reached a goal → summary with Goal reached: Yes", () => {
  const f = { ...base, reached: [{ name: "Found housing", on: "October 2, 2026" }] };
  assert.equal(defaultKind(f), "summary");
  assert.ok(goalMet(f));
  const l = buildLetter("summary", f, { to: "", dob: null, extra: null });
  const rows = Object.fromEntries(l.rows);
  assert.equal(rows["Goal reached"], "Yes: Found housing (October 2, 2026)");
  assert.equal(rows.Status, "Currently enrolled");
  assert.equal(rows["Check-ins"], "12 (most recent November 30, 2026)");
});

test("left the program: completed vs left, goal not reached", () => {
  const done = { ...base, exit: { on: "October 9, 2026", reason: "Completed program", kind: "positive" as const } };
  assert.equal(Object.fromEntries(buildLetter("summary", done, { to: "", dob: null, extra: null }).rows).Status, "Completed on October 9, 2026 (Completed program)");
  const left = { ...base, exit: { on: "October 9, 2026", reason: "Moved away", kind: "neutral" as const } };
  const rows = Object.fromEntries(buildLetter("summary", left, { to: "", dob: null, extra: null }).rows);
  assert.equal(rows["Goal reached"], "Not before leaving the program");
  assert.equal(rows.Status, "Left the program on October 9, 2026 (Moved away)");
});

test("no programs, no visits, no goal", () => {
  const f = { ...base, programs: [], goal: null, visits: 0, lastVisit: null };
  const l = buildLetter("enrollment", f, { to: "", dob: null, extra: null });
  assert.equal(l.paragraphs[0], "This letter confirms that Dana Lee has been enrolled with Harbor Community Services since March 3, 2026. Dana is currently an active participant.");
  assert.equal(l.paragraphs.length, 2);
});

test("signature block: name; title, program; organization; email · phone", () => {
  assert.deepEqual(
    signatureLines({ name: "Deante Spruill", title: "Case Manager", program: "Rapid Rehousing", email: "d@example.org", phone: "555-0100" }, "Harbor Community Services"),
    ["Deante Spruill", "Case Manager, Rapid Rehousing", "Harbor Community Services", "d@example.org  ·  555-0100"],
  );
  assert.deepEqual(signatureLines({ name: "Sam", title: null, program: null, email: null, phone: null }, "Harbor"), ["Sam", "Harbor"]);
});
