// Regression coverage for issue #2: a single Base44 rate limit interrupted
// the live tenant-isolation dry run. Entity reads must back off and retry
// transient failures instead of aborting the whole scan, while permanent
// errors (auth, validation) must still fail immediately.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isRetryableEntityError, listAllRecords, withEntityRetry } from "../base44/shared/entityPagination.ts";

const noWait = { sleep: async () => {}, random: () => 0 };

test("rate-limit and server errors are retryable, client errors are not", () => {
  assert.equal(isRetryableEntityError(Object.assign(new Error("slow down"), { status: 429 })), true);
  assert.equal(isRetryableEntityError(Object.assign(new Error("boom"), { status: 503 })), true);
  assert.equal(isRetryableEntityError(new Error("Too many requests")), true);
  assert.equal(isRetryableEntityError(Object.assign(new Error("nope"), { status: 403 })), false);
  assert.equal(isRetryableEntityError(Object.assign(new Error("bad"), { status: 400 })), false);
  assert.equal(isRetryableEntityError(new Error("validation failed")), false);
});

test("withEntityRetry recovers from a rate limit", async () => {
  let attempts = 0;
  const result = await withEntityRetry(async () => {
    attempts += 1;
    if (attempts < 3) throw Object.assign(new Error("rate limit"), { status: 429 });
    return "ok";
  }, noWait);
  assert.equal(result, "ok");
  assert.equal(attempts, 3);
});

test("withEntityRetry does not retry permanent errors", async () => {
  let attempts = 0;
  await assert.rejects(
    withEntityRetry(async () => {
      attempts += 1;
      throw Object.assign(new Error("forbidden"), { status: 403 });
    }, noWait),
    /forbidden/,
  );
  assert.equal(attempts, 1);
});

test("withEntityRetry gives up after the retry budget", async () => {
  let attempts = 0;
  await assert.rejects(
    withEntityRetry(async () => {
      attempts += 1;
      throw Object.assign(new Error("unavailable"), { status: 503 });
    }, { ...noWait, retries: 2 }),
    /unavailable/,
  );
  assert.equal(attempts, 3);
});

test("withEntityRetry honours Retry-After seconds", async () => {
  const delays = [];
  let attempts = 0;
  await withEntityRetry(async () => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error("rate limit"), { status: 429, retryAfter: 2 });
    return "ok";
  }, { sleep: async (ms) => delays.push(ms), random: () => 0 });
  assert.deepEqual(delays, [2000]);
});

test("listAllRecords retries a rate-limited page and keeps paging", async () => {
  const all = Array.from({ length: 260 }, (_, i) => ({ id: `r${i}` }));
  let calls = 0;
  const entity = {
    async list(sort, limit, skip) {
      calls += 1;
      if (calls === 2) throw Object.assign(new Error("rate limit"), { status: 429 });
      return all.slice(skip, skip + limit);
    },
  };
  const rows = await listAllRecords(entity, null, "created_date", noWait);
  assert.equal(rows.length, 260);
  assert.equal(rows[259].id, "r259");
  assert.equal(calls, 3);
});
