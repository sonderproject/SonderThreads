import { test } from "node:test";
import assert from "node:assert/strict";
process.env.CRON_SECRET = "test-secret";
const { makeTaskToken, readTaskToken } = await import("../lib/push-task-token.ts");

const user = "11111111-1111-1111-1111-111111111111";
const task = "22222222-2222-2222-2222-222222222222";

test("a notification button only ever reaches its own task, for a limited time", () => {
  const now = Date.now();
  const token = makeTaskToken(user, task, now);
  assert.deepEqual(readTaskToken(token, now), { userId: user, taskId: task });
  assert.equal(readTaskToken(token, now + 37 * 3_600_000), null, "expires after 36 hours");
  const [u, , exp, mac] = token.split(".");
  assert.equal(readTaskToken([u, "33333333-3333-3333-3333-333333333333", exp, mac].join("."), now), null, "another task id fails");
  assert.equal(readTaskToken(token.slice(0, -2) + "xx", now), null, "a changed signature fails");
  assert.equal(readTaskToken("garbage", now), null);
});
