import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTypedDate, isoToTyped, typedToIso } from "../lib/date-typing.ts";

test("adds slashes while typing", () => {
  assert.equal(formatTypedDate("04121990"), "04/12/1990");
  assert.equal(formatTypedDate("0412"), "04/12");
});
test("round trips ISO and typed", () => {
  assert.equal(isoToTyped("1990-04-12"), "04/12/1990");
  assert.equal(typedToIso("04/12/1990"), "1990-04-12");
  assert.equal(typedToIso("2/29/2000"), "2000-02-29");
});
test("rejects incomplete and impossible dates", () => {
  assert.equal(typedToIso(""), "");
  for (const t of ["04/12", "02/31/1990", "13/01/1990", "04/12/1850", "04/12/2999"]) assert.equal(typedToIso(t), null);
});
