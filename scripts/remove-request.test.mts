import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRemoveRequest as p } from "../lib/ai/remove-request.ts";

test("spoken corrections are read as delete requests", () => {
  assert.deepEqual(p("No, erase Adam. Thank you."), { what: "any", name: "Adam" });
  assert.deepEqual(p("erase Adam"), { what: "any", name: "Adam" });
  assert.deepEqual(p("Delete Adam from my contacts please"), { what: "any", name: "Adam" });
  assert.deepEqual(p("remove the person called Adam Lee"), { what: "person", name: "Adam Lee" });
  assert.deepEqual(p("delete the task call the landlord"), { what: "task", name: "call the landlord" });
  assert.deepEqual(p("Oops, delete the reminder to send the proposal."), { what: "task", name: "to send the proposal" });
  assert.deepEqual(p("get rid of the VIP list"), { what: "any", name: "VIP list" });
  assert.deepEqual(p("delete list VIP"), { what: "list", name: "VIP" });
});

test("'scratch that' and 'undo that' take back the last thing", () => {
  for (const s of ["scratch that", "Undo that.", "delete that", "No, erase it. Thanks", "never mind", "remove what you just added"]) {
    assert.deepEqual(p(s), { what: "last", name: "" }, s);
  }
});

test("everything else is left to the normal command box", () => {
  assert.equal(p("remove Sam from the VIP list"), null, "a list's items, not Sam");
  assert.equal(p("Add Andrew as a potential business partner"), null);
  assert.equal(p("Remind me to delete old files Friday"), null);
  assert.equal(p("Met with Adam about removing the deck"), null);
});
