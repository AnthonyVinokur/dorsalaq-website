import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { createLiveRedisContext } from "./redis-live-support.mjs";

const live = createLiveRedisContext();

const redisCommand = live.redisCommand;

function buildQuotaCommand(clientId, now) {
  return [
    null, null, null,
    ...live.quotaKeys(clientId, now)
  ];
}

function reservePublicQuota(options) {
  return live.reserve(options);
}

const clientId = randomBytes(32).toString("hex");
const now = Date.now();

const options = {
  clientId,
  now
};

const keys = buildQuotaCommand(clientId, now).slice(3, 6);

const globalBefore = Number(
  await redisCommand(["GET", keys[2]]) ?? 0
);

assert.equal(globalBefore, 0, "Expected fresh namespace.");

try {
  const started = performance.now();

  const settled = await Promise.allSettled(
    Array.from(
      { length: 20 },
      () => reservePublicQuota(options)
    )
  );

  const durationMs = Math.round(
    performance.now() - started
  );

  const errors = settled.filter(
    item => item.status === "rejected"
  );

  assert.equal(
    errors.length,
    0,
    "Unexpected infrastructure failures."
  );

  const results = settled.map(item => item.value);

  const allowed = results.filter(
    item => item.allowed
  );

  const rejected = results.filter(
    item => !item.allowed
  );

  console.table({
    submitted: results.length,
    allowed: allowed.length,
    rejected: rejected.length,
    infrastructureErrors: errors.length,
    durationMs
  });

  assert.equal(allowed.length, 3);
  assert.equal(rejected.length, 17);

  assert.ok(
    rejected.every(
      item => item.reason === "per_minute"
    )
  );

  const counters = (
    await redisCommand(["MGET", ...keys])
  ).map(Number);

  assert.deepEqual(
    counters,
    [3, 3, globalBefore + 3]
  );

  console.log("Minute counter:", counters[0]);
  console.log("Daily counter:", counters[1]);
  console.log("Global before:", globalBefore);
  console.log("Global after:", counters[2]);
  console.log("Global increment:", counters[2] - globalBefore);
  console.log("Quota overshoot:", allowed.length - 3);

} finally {
  await live.cleanup();
}

console.log("REDIS-QUOTA-002: PASS");
