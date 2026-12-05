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

const results = [];

try {
  // Require an unused global quota window.
  const existingGlobal = await redisCommand([
    "GET", keys[2]
  ]);

  assert.equal(
    existingGlobal,
    null,
    "Integration global counter must be empty."
  );

  for (let request = 1; request <= 4; request++) {
    const result = await reservePublicQuota(options);

    results.push({
      request,
      allowed: result.allowed,
      reason: result.reason
    });
  }

  console.table(results);

  assert.deepEqual(
    results.map(item => item.allowed),
    [true, true, true, false]
  );

  assert.equal(results[3].reason, "per_minute");

  const counters = await redisCommand([
    "MGET", ...keys
  ]);

  assert.deepEqual(
    counters.map(Number),
    [3, 3, 3]
  );

  console.log("Minute counter:", counters[0]);
  console.log("Daily counter:", counters[1]);
  console.log("Global counter:", counters[2]);

  const ttl = await redisCommand([
    "TTL", keys[0]
  ]);

  assert.ok(ttl > 0 && ttl <= 180);

  console.log("Minute counter TTL:", ttl);

} finally {
  await live.cleanup();
}

console.log("REDIS-QUOTA-001: PASS");
