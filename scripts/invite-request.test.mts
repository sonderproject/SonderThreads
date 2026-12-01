import { test } from "node:test";
import assert from "node:assert/strict";
import { matchName, parseInviteRequest, type InviteCandidate } from "../lib/ai/invite-request.ts";

// Tuesday Dec 1, 2026, 2 PM in Los Angeles.
const now = new Date("2026-12-01T22:00:00Z");
const tz = 480;
const tomorrow9 = "2026-12-02T17:00:00.000Z";

test("understands the ways people ask for an invite", () => {
  const a = parseInviteRequest("Send a calendar invite to sjohnson for tomorrow at 9", now, tz)!;
  assert.deepEqual(a.names, ["sjohnson"]);
  assert.equal(new Date(a.date!).toISOString(), tomorrow9);
  assert.equal(a.title, "Meeting");

  const b = parseInviteRequest("send Sam an invite for tomorrow at 9 about the budget", now, tz)!;
  assert.deepEqual(b.names, ["Sam"]);
  assert.equal(b.title, "The budget");
  assert.equal(new Date(b.date!).toISOString(), tomorrow9);

  const c = parseInviteRequest("Invite Sam and Maria Lopez to Planning tomorrow at 9", now, tz)!;
  assert.deepEqual(c.names, ["Sam", "Maria Lopez"]);
  assert.equal(c.title, "Planning");

  const d = parseInviteRequest("send an invitation to Sam, Priya and Tom about onboarding tomorrow at 9am", now, tz)!;
  assert.deepEqual(d.names, ["Sam", "Priya", "Tom"]);
  assert.equal(d.title, "Onboarding");

  assert.equal(parseInviteRequest("send an invite to Sam", now, tz)!.date, null, "no time: it will ask");
  assert.equal(parseInviteRequest("Remind me to send the invoice", now, tz), null);
  assert.equal(parseInviteRequest("Check in Maria", now, tz), null);
});

const people: InviteCandidate[] = [
  { id: "1", type: "internal_user", name: "Sam Johnson", email: "sjohnson@acme.org" },
  { id: "2", type: "internal_user", name: "Sara Johnson", email: "sara.j@acme.org" },
  { id: "3", type: "external_person", name: "Maria Lopez", email: "maria@example.com" },
  { id: "4", type: "external_person", name: "Tom Becker", email: "tb@example.com" },
];

test("matches confidently, and only when there's exactly one fit", () => {
  const one = (s: string) => { const m = matchName(s, people); return m.kind === "one" ? m.candidate.id : m.kind; };
  assert.equal(one("sjohnson"), "1", "email name");
  assert.equal(one("Sam Johnson"), "1");
  assert.equal(one("maria"), "3", "unique first name");
  assert.equal(one("Becker"), "4", "unique last name");
  assert.equal(one("tom becker"), "4");
});

test("asks instead of guessing", () => {
  const johnson = matchName("Johnson", people);
  assert.equal(johnson.kind, "several");
  assert.deepEqual(johnson.kind === "several" && johnson.options.map((o) => o.name), ["Sam Johnson", "Sara Johnson"]);
  const sj = matchName("S Johnson", people);
  assert.equal(sj.kind, "several", "S Johnson fits Sam and Sara");
  const partial = matchName("Mar", people);
  assert.equal(partial.kind, "several", "a partial word is offered, never acted on alone");
  assert.equal(matchName("Bob", people).kind, "none");
  const picked = matchName("[[internal_user:00000000-0000-0000-0000-000000000002]]", [{ ...people[1], id: "00000000-0000-0000-0000-000000000002" }]);
  assert.equal(picked.kind, "one");
});
