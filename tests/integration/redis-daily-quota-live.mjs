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
const currentMinute =
  Math.floor(now / 60000) * 60000;

const nextUtcDay =
  (Math.floor(now / 86400000) + 1) * 86400000;

const baseMinute =
  currentMinute + 6 * 60000 >= nextUtcDay
    ? nextUtcDay
    : currentMinute;
const finalMinute = baseMinute + 6 * 60000;

assert.equal(
  Math.floor(baseMinute / 86400000),
  Math.floor(finalMinute / 86400000),
  "Test windows must remain within one UTC day."
);

const baseKeys = buildQuotaCommand(
  clientId, baseMinute
).slice(3, 6);

const dailyKey = baseKeys[1];
const globalKey = baseKeys[2];

const globalBefore = Number(
  await redisCommand(["GET", globalKey]) ?? 0
);

assert.equal(globalBefore, 0, "Expected fresh namespace.");

const results = [];

try {
  for (let request = 1; request <= 21; request++) {

    const minuteOffset = Math.floor(
      (request - 1) / 3
    );

    const logicalTime =
      baseMinute + minuteOffset * 60000;

    const keys = buildQuotaCommand(
      clientId, logicalTime
    ).slice(3, 6);


    const result = await reservePublicQuota({
      clientId,
      now: logicalTime
    });

    results.push({
      request,
      minute: minuteOffset + 1,
      allowed: result.allowed,
      reason: result.reason
    });
  }

  console.table(results);

  const allowed = results.filter(
    item => item.allowed
  );

  const rejected = results.filter(
    item => !item.allowed
  );

  assert.equal(allowed.length, 20);
  assert.equal(rejected.length, 1);
  assert.equal(results[20].allowed, false);
  assert.equal(results[20].reason, "per_day");

  const finalKeys = buildQuotaCommand(
    clientId, finalMinute
  ).slice(3, 6);

  const counters = (
    await redisCommand(["MGET", ...finalKeys])
  ).map(Number);

  assert.deepEqual(
    counters,
    [2, 20, globalBefore + 20]
  );

  console.log("Allowed requests:", allowed.length);
  console.log("Rejected requests:", rejected.length);
  console.log("Final minute counter:", counters[0]);
  console.log("Daily counter:", counters[1]);
  console.log("Global before:", globalBefore);
  console.log("Global after:", counters[2]);
  console.log("Global increment:", counters[2] - globalBefore);
  console.log("Daily quota overshoot:", allowed.length - 20);

} finally {
  await live.cleanup();
}

console.log("REDIS-QUOTA-003: PASS");
