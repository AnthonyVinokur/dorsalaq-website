import test from "node:test";
import assert from "node:assert/strict";

import {
  createLiveRedisContext
} from "./integration/redis-live-support.mjs";

const env = {
  DORSALAQ_RUN_LIVE_REDIS_TESTS: "true",
  UPSTASH_REDIS_REST_URL:
    "https://tough-haddock-230050.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "synthetic-test-token"
};

const clientId = "a".repeat(64);
const now = Date.UTC(2026, 10, 30, 12);

function context(overrides = {}, fetchImpl) {
  return createLiveRedisContext({
    env: { ...env, ...overrides },
    fetchImpl: fetchImpl ?? (async () => {
      throw new Error("Unexpected network access.");
    })
  });
}

test("LIVE-ISO-001: explicit authorization required", () => {
  for (const value of [
    undefined, "", "false", "TRUE"
  ]) {
    assert.throws(
      () => context({
        DORSALAQ_RUN_LIVE_REDIS_TESTS: value
      }),
      /Explicit live Redis test authorization/
    );
  }
});

test("LIVE-ISO-002: non-integration database rejected", () => {
  assert.throws(
    () => context({
      UPSTASH_REDIS_REST_URL:
        "https://production.upstash.io"
    }),
    /Dedicated integration database/
  );
});

test("LIVE-ISO-003: missing token rejected", () => {
  assert.throws(
    () => context({
      UPSTASH_REDIS_REST_TOKEN: ""
    }),
    /Redis integration token required/
  );
});

test("LIVE-ISO-004: each context has a unique namespace", () => {
  const first = context();
  const second = context();

  assert.match(
    first.namespace,
    /^integration-[a-f0-9]{32}$/
  );

  assert.notEqual(
    first.namespace,
    second.namespace
  );
});

test("LIVE-ISO-005: all quota keys are isolated", () => {
  const first = context();
  const second = context();

  const firstKeys = first.quotaKeys(clientId, now);
  const secondKeys = second.quotaKeys(clientId, now);

  for (let i = 0; i < 3; i++) {
    assert.notEqual(firstKeys[i], secondKeys[i]);
    assert.ok(
      firstKeys[i].startsWith(
        `dorsalaq:{${first.namespace}}:`
      )
    );
  }
});

test("LIVE-ISO-006: production key deletion rejected", async () => {
  const ctx = context();

  await assert.rejects(
    () => ctx.redisCommand([
      "DEL",
      "dorsalaq:{public-v1}:global:123"
    ]),
    /outside the integration namespace/
  );
});

test("LIVE-ISO-007: destructive database commands rejected", async () => {
  const ctx = context();

  for (const command of [
    ["FLUSHALL"],
    ["FLUSHDB"],
    ["KEYS", "*"]
  ]) {
    await assert.rejects(
      () => ctx.redisCommand(command),
      /Unsupported integration Redis command/
    );
  }
});

test("LIVE-ISO-008: another test namespace is protected", async () => {
  const first = context();
  const second = context();

  const foreignKey = second.quotaKeys(
    clientId, now
  )[2];

  await assert.rejects(
    () => first.redisCommand(["DEL", foreignKey]),
    /outside the integration namespace/
  );
});

test("LIVE-ISO-009: cleanup deletes only tracked keys", async () => {
  const calls = [];

  const ctx = context({}, async (url, options) => {
    const command = JSON.parse(options.body);
    calls.push(command);

    if (command[0] === "DEL") {
      return Response.json({
        result: command.length - 1
      });
    }

    return Response.json({
      result: command.slice(1).map(() => null)
    });
  });

  const keys = ctx.quotaKeys(clientId, now);

  await ctx.cleanup();

  assert.deepEqual(calls, [
    ["DEL", ...keys],
    ["MGET", ...keys]
  ]);
});

test("LIVE-ISO-010: reservation uses isolated quota keys", async () => {
  let captured;

  const ctx = context({}, async (url, options) => {
    captured = JSON.parse(options.body);

    return Response.json({
      result: [1, "allowed"]
    });
  });

  const result = await ctx.reserve({
    clientId,
    now
  });

  assert.equal(result.allowed, true);

  assert.deepEqual(
    captured.slice(3, 6),
    ctx.quotaKeys(clientId, now)
  );

  assert.deepEqual(
    captured.slice(6, 9),
    [3, 20, 100]
  );
});

test("LIVE-ISO-011: incomplete cleanup fails acceptance", async () => {
  const ctx = context({}, async (url, options) => {
    const command = JSON.parse(options.body);

    return Response.json({
      result: command[0] === "DEL"
        ? 0
        : command.slice(1).map(() => "1")
    });
  });

  ctx.quotaKeys(clientId, now);

  await assert.rejects(
    () => ctx.cleanup(),
    /cleanup verification failed/
  );
});
