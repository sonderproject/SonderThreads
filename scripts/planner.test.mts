import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlanPrompt, coercePlan, resolvePerson, wallToIso, MAX_PLAN_ACTIONS } from "../lib/ai/planner-shared.ts";

// Monday Nov 30, 2026, 10:00 AM in Los Angeles (getTimezoneOffset() = 480).
const ctx = {
  now: new Date("2026-11-30T18:00:00Z"),
  tzOffset: 480,
  people: [
    { id: "t", displayName: "Thomas Reed", firstName: "Thomas", lastName: "Reed" },
    { id: "a", displayName: "Ana Ortiz", firstName: "Ana", lastName: "Ortiz" },
    { id: "m1", displayName: "Marcus Hill", firstName: "Marcus", lastName: "Hill" },
    { id: "m2", displayName: "Marcus Young", firstName: "Marcus", lastName: "Young" },
  ],
  lists: [{ id: "l", name: "VIP", isGroup: false }],
  services: ["Haircut", "Consultation"],
};
const local = (iso: string) => new Date(new Date(iso).getTime() - 480 * 60_000).toISOString().slice(0, 16);

test("local wall time converts to the right moment", () => {
  assert.equal(local(wallToIso("2026-12-01T17:00", 480)!), "2026-12-01T17:00");
  assert.equal(wallToIso("tomorrow", 480), null);
  assert.equal(wallToIso("2026-13-01T10:00", 480), null);
});

test("people resolve only to the user's own, never guessing between two", () => {
  assert.deepEqual(resolvePerson("Ana", ctx.people), { id: "a", name: "Ana Ortiz" });
  assert.deepEqual(resolvePerson("thomas reed", ctx.people), { id: "t", name: "Thomas Reed" });
  assert.deepEqual(resolvePerson("Marcus", ctx.people), { id: null, name: "Marcus" });
  assert.deepEqual(resolvePerson("Jordan Blake", ctx.people), { id: null, name: "Jordan Blake" });
});

test("a meeting recap becomes a visit, a note and a follow-up", () => {
  const plan = coercePlan(
    {
      actions: [
        { type: "visit", person: "Thomas", when: "2026-11-30T09:00", service: null, amount: null },
        { type: "note", person: "Thomas", text: "Met with Thomas, he wants to go through with the proposal" },
        { type: "task", title: "Send Thomas the proposal", person: "Thomas", due: "2026-12-01T09:00", repeat: null },
      ],
    },
    ctx,
  );
  assert.deepEqual(plan.map((a) => a.type), ["visit", "note", "task"]);
  assert.equal(plan[0].type === "visit" && plan[0].person.id, "t");
  assert.equal(plan[2].type === "task" && local(plan[2].due!), "2026-12-01T09:00");
});

test("events get a 1-hour default and a sane end", () => {
  const [e] = coercePlan({ actions: [{ type: "event", title: "Lunch with Ana", start: "2026-12-02T12:00", end: null, person: "Ana" }] }, ctx);
  assert.equal(e.type, "event");
  if (e.type === "event") {
    assert.equal(local(e.start), "2026-12-02T12:00");
    assert.equal(local(e.end), "2026-12-02T13:00");
  }
  const [bad] = coercePlan({ actions: [{ type: "event", title: "Call", start: "2026-12-02T12:00", end: "2026-12-01T12:00" }] }, ctx);
  assert.ok(bad.type === "event" && new Date(bad.end) > new Date(bad.start));
  assert.equal(coercePlan({ actions: [{ type: "event", title: "Call", start: null }] }, ctx).length, 0, "no time → no event");
});

test("services and amounts are checked; future visits are refused as visits", () => {
  const [v] = coercePlan({ actions: [{ type: "visit", person: "Ana", service: "haircut", amount: 45 }] }, ctx);
  assert.ok(v.type === "visit" && v.service === "Haircut" && v.amountCents === 4500);
  const [u] = coercePlan({ actions: [{ type: "visit", person: "Ana", service: "Massage", amount: -3 }] }, ctx);
  assert.ok(u.type === "visit" && u.service === null && u.amountCents === null);
  const [f] = coercePlan({ actions: [{ type: "visit", person: "Ana", when: "2026-12-05T10:00" }] }, ctx);
  assert.ok(f.type === "visit" && f.when === null);
});

test("unknown types, missing fields and junk are dropped; at most 6 actions", () => {
  const plan = coercePlan(
    {
      actions: [
        { type: "delete_person", person: "Ana" },
        { type: "send_email", to: "x@example.com" },
        { type: "note", text: "" },
        { type: "status", person: "Ana", field: "role", text: "Started her new job" },
        { type: "add_person", name: "Jordan Blake", email: "not-an-email", phone: "555-123-4567" },
        "junk",
        null,
      ],
    },
    ctx,
  );
  assert.deepEqual(plan.map((a) => a.type), ["status", "add_person"]);
  assert.ok(plan[0].type === "status" && plan[0].field === "current_status");
  assert.ok(plan[1].type === "add_person" && plan[1].email === null && plan[1].phone === "555-123-4567");
  const many = coercePlan({ actions: Array.from({ length: 20 }, (_, i) => ({ type: "note", text: `n${i}` })) }, ctx);
  assert.equal(many.length, MAX_PLAN_ACTIONS);
  assert.deepEqual(coercePlan("nope", ctx), []);
  assert.deepEqual(coercePlan({ actions: "x" }, ctx), []);
});

test("lists, repeats and search come through", () => {
  const plan = coercePlan(
    {
      actions: [
        { type: "list_add", list: "VIP", items: ["Ana", ""] },
        { type: "task", title: "Water the plants", due: "2026-12-01T08:00", repeat: "weekly" },
        { type: "search", query: "proposal" },
      ],
    },
    ctx,
  );
  assert.ok(plan[0].type === "list_add" && plan[0].items.length === 1);
  assert.ok(plan[1].type === "task" && plan[1].repeat === "weekly");
  assert.equal(plan[2].type, "search");
});

test("the prompt carries the user's people, lists, services and local time", () => {
  const { system, user } = buildPlanPrompt("hi", ctx);
  assert.match(system, /Thomas Reed/);
  assert.match(system, /VIP/);
  assert.match(system, /Haircut/);
  assert.match(system, /Monday 2026-11-30T10:00/);
  assert.equal(user, "hi");
});

test("a new contact keeps who they are, and a delete request never creates anything (Dec 6, 2026)", () => {
  const plan = coercePlan(
    {
      actions: [
        { type: "add_person", name: "Andrew", about: "Potential business partner, owns Bayside Print Shop in Chula Vista" },
        { type: "remove", what: "person", name: "Adam" },
        { type: "remove", what: "spaceship", name: "VIP" },
        { type: "remove", name: "" },
      ],
    },
    ctx,
  );
  assert.deepEqual(plan, [
    { type: "add_person", name: "Andrew", email: null, phone: null, about: "Potential business partner, owns Bayside Print Shop in Chula Vista" },
    { type: "remove", what: "person", name: "Adam" },
    { type: "remove", what: "any", name: "VIP" },
  ]);
  const { system } = buildPlanPrompt("add Andrew as a potential business partner", ctx);
  assert.match(system, /"about"/);
  assert.match(system, /One person per name/);
  assert.match(system, /"type":"remove"/);
});
