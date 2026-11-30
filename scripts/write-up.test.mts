import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWriteUpPrompt, coerceWriteUp, defaultFormat, plainDraft, renderWriteUp, FORMAT_DEFS, NOTE_FORMATS } from "../lib/write-up-shared.ts";

test("formats: DAP, BIRP, GIRP and a visit summary, never SOAP", () => {
  assert.deepEqual(NOTE_FORMATS, ["dap", "birp", "girp", "summary"]);
  assert.deepEqual(FORMAT_DEFS.dap.sections.map((s) => s.label), ["Data", "Assessment", "Plan"]);
  assert.ok(!JSON.stringify(FORMAT_DEFS).toLowerCase().includes("soap"));
});

test("default format follows the organization type unless an Admin chose one", () => {
  assert.equal(defaultFormat("nonprofit"), "dap");
  assert.equal(defaultFormat("business"), "summary");
  assert.equal(defaultFormat("individual"), "summary");
  assert.equal(defaultFormat("nonprofit", "birp"), "birp");
  assert.equal(defaultFormat("business", "soap"), "summary");
});

test("the AI's draft is checked: known sections only, follow-ups capped and dated sanely", () => {
  const d = coerceWriteUp(
    {
      sections: { data: "Thomas reported rent is late.", assessment: "Stressed but engaged.", plan: "Resume help next week.", extra: "x" },
      followUps: [
        { title: "Help Thomas with his resume", due: "2026-12-07" },
        { title: "Send food bank list", due: "next week" },
        { title: "" },
        ...Array.from({ length: 10 }, (_, i) => ({ title: `t${i}` })),
      ],
    },
    "dap",
  )!;
  assert.deepEqual(Object.keys(d.sections), ["data", "assessment", "plan"]);
  assert.equal(d.followUps.length, 5);
  assert.equal(d.followUps[0].due, "2026-12-07");
  assert.equal(d.followUps[1].due, null);
  assert.equal(coerceWriteUp({ sections: { data: "Not discussed." } }, "dap"), null, "empty draft → fallback");
  assert.equal(coerceWriteUp("junk", "dap"), null);
});

test("without AI nothing is lost: the recap lands in the first section", () => {
  const d = plainDraft("birp", "  Met with Ana.  ");
  assert.equal(d.sections.behavior, "Met with Ana.");
  assert.equal(d.sections.plan, "");
});

test("the saved note reads cleanly", () => {
  const text = renderWriteUp("dap", { data: "A", assessment: "", plan: "C" }, "Dec 1, 2026");
  assert.equal(text, "DAP note · Dec 1, 2026\n\nData: A\n\nAssessment: Not discussed.\n\nPlan: C");
  assert.match(renderWriteUp("summary", { summary: "x", next: "y" }, "Dec 1, 2026"), /^Visit summary · Dec 1, 2026/);
});

test("the prompt forbids invented facts and diagnoses and names the sections", () => {
  const { system, user } = buildWriteUpPrompt({ format: "girp", rough: "met with ana", personName: "Ana Ortiz", today: "2026-11-30 (Monday)" });
  assert.match(system, /Never invent/);
  assert.match(system, /No medical or clinical diagnoses/);
  assert.match(system, /"goal":string/);
  assert.equal(user, "met with ana");
});
