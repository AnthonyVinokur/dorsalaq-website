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

const now = Date.now();

const sampleId = randomBytes(32).toString("hex");

const globalKey = buildQuotaCommand(
  sampleId, now
)[5];

const globalBefore = Number(
  await redisCommand(["GET", globalKey]) ?? 0
);

assert.equal(globalBefore, 0, "Expected fresh namespace.");

const remaining = 100 - globalBefore;
const totalRequests = remaining + 10;

const results = [];

async function submitRequest() {
  const clientId = randomBytes(32).toString("hex");

  const keys = buildQuotaCommand(
    clientId, now
  ).slice(3, 6);


  const result = await reservePublicQuota({
    clientId,
    now
  });

  return {
    allowed: result.allowed,
    reason: result.reason,
    keys
  };
}

try {
  const started = performance.now();

  // Fill quota until exactly ten slots remain.
  let warmupRemaining = remaining - 10;

  while (warmupRemaining > 0) {
    const batchSize = Math.min(
      10, warmupRemaining
    );

    const batch = await Promise.allSettled(
      Array.from(
        { length: batchSize },
        () => submitRequest()
      )
    );

    assert.ok(
      batch.every(
        item => item.status === "fulfilled"
      ),
      "Infrastructure failure during quota fill."
    );

    results.push(
      ...batch.map(item => item.value)
    );

    warmupRemaining -= batchSize;
  }

  const beforeFinalBatch = Number(
    await redisCommand(["GET", globalKey])
  );

  assert.equal(beforeFinalBatch, 90);

  // Twenty distinct clients compete for ten slots.
  const finalBatch = await Promise.allSettled(
    Array.from(
      { length: 20 },
      () => submitRequest()
    )
  );

  assert.ok(
    finalBatch.every(
      item => item.status === "fulfilled"
    ),
    "Infrastructure failure during concurrency test."
  );

  const finalResults = finalBatch.map(
    item => item.value
  );

  results.push(...finalResults);

  const finalAllowed = finalResults.filter(
    item => item.allowed
  );

  const finalRejected = finalResults.filter(
    item => !item.allowed
  );

  assert.equal(finalAllowed.length, 10);
  assert.equal(finalRejected.length, 10);

  const allowed = results.filter(
    item => item.allowed
  );

  const rejected = results.filter(
    item => !item.allowed
  );

  assert.equal(results.length, totalRequests);
  assert.equal(allowed.length, remaining);
  assert.equal(rejected.length, 10);

  assert.ok(
    rejected.every(
      item => item.reason === "global_daily"
    )
  );

  const globalAfter = Number(
    await redisCommand(["GET", globalKey])
  );

  assert.equal(globalAfter, 100);

  // Rejected clients must not acquire counters.
  for (const item of rejected) {
    const counters = await redisCommand([
      "MGET",
      item.keys[0],
      item.keys[1]
    ]);

    assert.deepEqual(counters, [null, null]);
  }

  const durationMs = Math.round(
    performance.now() - started
  );

  console.table({
    globalBefore,
    submitted: results.length,
    allowed: allowed.length,
    rejected: rejected.length,
    beforeFinalBatch,
    finalBatchSubmitted: 20,
    finalBatchAllowed: finalAllowed.length,
    finalBatchRejected: finalRejected.length,
    globalAfter,
    globalOvershoot: globalAfter - 100,
    rejectedClientCounters: 0,
    durationMs
  });

} finally {
  await live.cleanup();
}

console.log("REDIS-QUOTA-004: PASS");
