import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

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

// Keep both logical minute windows in one UTC day.
const now = Date.now();

const currentMinute =
  Math.floor(now / 60000) * 60000;

const nextUtcDay =
  (Math.floor(now / 86400000) + 1) * 86400000;

const firstMinute =
  currentMinute + 60000 >= nextUtcDay
    ? nextUtcDay
    : currentMinute;
const secondMinute = firstMinute + 60000;

const firstKeys = buildQuotaCommand(
  clientId, firstMinute
).slice(3, 6);

const secondKeys = buildQuotaCommand(
  clientId, secondMinute
).slice(3, 6);

const globalBefore = Number(
  await redisCommand(["GET", firstKeys[2]]) ?? 0
);

assert.equal(globalBefore, 0, "Expected fresh namespace.");

async function reserve(now) {
  return reservePublicQuota({
    clientId,
    now
  });
}

try {
  for (let i = 0; i < 3; i++) {
    const result = await reserve(firstMinute);
    assert.equal(result.allowed, true);
  }

  const rejected = await reserve(firstMinute);

  assert.equal(rejected.allowed, false);
  assert.equal(rejected.reason, "per_minute");

  const originalTTL = await redisCommand([
    "TTL", firstKeys[0]
  ]);

  assert.ok(originalTTL > 0);

  console.log("Original minute TTL:", originalTTL);

  // Accelerate expiration of the synthetic
  // minute counter only.
  const expireResult = await redisCommand([
    "EXPIRE", firstKeys[0], 5
  ]);

  assert.equal(expireResult, 1);

  const before = await redisCommand([
    "GET", firstKeys[0]
  ]);

  assert.equal(Number(before), 3);

  console.log("Counter before expiration:", before);
  console.log("Waiting for actual Redis expiration...");

  const deadline = Date.now() + 15000;

  let expired = false;

  while (Date.now() < deadline) {
    await sleep(1000);

    const value = await redisCommand([
      "GET", firstKeys[0]
    ]);

    if (value === null) {
      expired = true;
      break;
    }
  }

  assert.equal(
    expired,
    true,
    "Minute counter did not expire."
  );

  const expiredTTL = await redisCommand([
    "TTL", firstKeys[0]
  ]);

  assert.equal(expiredTTL, -2);

  const dailyBefore = await redisCommand([
    "GET", firstKeys[1]
  ]);

  const globalAfterExpiration = await redisCommand([
    "GET", firstKeys[2]
  ]);

  assert.equal(Number(dailyBefore), 3);

  assert.equal(
    Number(globalAfterExpiration),
    globalBefore + 3
  );

  const next = await reserve(secondMinute);

  assert.equal(next.allowed, true);

  const counters = (
    await redisCommand(["MGET", ...secondKeys])
  ).map(Number);

  assert.deepEqual(
    counters,
    [1, 4, globalBefore + 4]
  );

  console.table({
    originalTTL,
    counterBeforeExpiration: Number(before),
    counterExpired: expired,
    expiredCounterTTL: expiredTTL,
    dailyCounterPreserved: Number(dailyBefore),
    nextWindowAllowed: next.allowed,
    newMinuteCounter: counters[0],
    dailyCounterAfter: counters[1],
    globalIncrement: counters[2] - globalBefore
  });

} finally {
  await live.cleanup();
}

console.log("REDIS-QUOTA-005: PASS");
