import { test } from "node:test";
import assert from "node:assert/strict";
import { addPhrase, knownPhrases, parseCustomPhrases, phrasesFor, readSavedSections, roleOf, sameAsLast, visitDraft } from "../lib/note-draft.ts";
import { renderWriteUp } from "../lib/write-up-shared.ts";

const facts = { firstName: "Dana", dateLabel: "Nov 30", service: "Housing intake", reason: null, program: "Rapid Rehousing", lastPlan: "Help Dana update her resume." };

test("a visit becomes a ready-made DAP draft with nothing typed", () => {
  const d = visitDraft("dap", facts, "nonprofit");
  assert.equal(d.data, "Met with Dana on Nov 30 for Housing intake (Rapid Rehousing). Followed up on the last plan: Help Dana update her resume.");
  assert.equal(d.assessment, "");
  assert.equal(d.plan, "");
});

test("BIRP/GIRP/summary fill the right parts", () => {
  assert.equal(visitDraft("birp", facts, "nonprofit").intervention, "Provided Housing intake.");
  assert.equal(visitDraft("girp", facts, "nonprofit").goal, "Help Dana update her resume.");
  const s = visitDraft("summary", { ...facts, service: "Haircut", program: null, lastPlan: null }, "business");
  assert.equal(s.summary, "Visit with Dana on Nov 30 for Haircut.");
});

test("phrases: starter list per audience, Admin's own first, most-tapped first, no duplicates", () => {
  const p = phrasesFor("nonprofit", { what: ["Court date reminder.", "walk-in visit."] }, { "Phone check-in.": 9 });
  assert.equal(p.what[0].text, "Phone check-in.");
  assert.equal(p.what.filter((x) => x.text.toLowerCase() === "walk-in visit.").length, 1);
  assert.ok(p.plan.some((x) => x.task?.days === 7));
  assert.ok(phrasesFor("business", null).plan.some((x) => x.text === "Book the next appointment."));
});

test("only listed phrases are counted (free text never stored)", () => {
  const lists = phrasesFor("nonprofit", null);
  assert.deepEqual(knownPhrases(lists, ["Walk-in visit.", "Dana told me about her divorce", "Walk-in visit."]), ["Walk-in visit."]);
});

test("Admin phrase list: one per line, tidy, capped", () => {
  const c = parseCustomPhrases({ what: " A \n\nB\nA", plan: "x".repeat(300) });
  assert.deepEqual(c.what, ["A", "B"]);
  assert.equal(c.plan![0].length, 120);
  assert.equal(c.did, undefined);
});

test("same as last time maps sections across formats", () => {
  const last = { format: "dap", sections: { data: "Met weekly.", assessment: "Doing well.", plan: "Keep going." } };
  assert.deepEqual(sameAsLast("dap", last), last.sections);
  const birp = sameAsLast("birp", last)!;
  assert.equal(birp.behavior, "Met weekly.");
  assert.equal(birp.response, "Doing well.");
  assert.equal(birp.plan, "Keep going.");
  assert.equal(sameAsLast("dap", null), null);
});

test("saved notes can be read back, from metadata or from the text", () => {
  const text = renderWriteUp("dap", { data: "A b.", assessment: "", plan: "C." }, "Nov 30");
  assert.deepEqual(readSavedSections(text, { writeUp: { format: "dap" } })!.sections, { data: "A b.", assessment: "", plan: "C." });
  assert.equal(readSavedSections("plain note", null), null);
  assert.deepEqual(readSavedSections("", { writeUp: { format: "dap", sections: { data: "x" } } })!.sections, { data: "x" });
});

test("tapping a phrase appends it once", () => {
  assert.equal(addPhrase("", "Walk-in visit."), "Walk-in visit.");
  assert.equal(addPhrase("Met with Dana", "Walk-in visit."), "Met with Dana. Walk-in visit.");
  assert.equal(addPhrase("Walk-in visit.", "walk-in visit."), "Walk-in visit.");
  assert.equal(roleOf("response"), "how");
});
