import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import {
  buildQuotaCommand,
  reservePublicQuota
} from "../../netlify/lib/public-access.mjs";

const INTEGRATION_URL =
  "https://tough-haddock-230050.upstash.io";

export function createLiveRedisContext({
  env = process.env,
  fetchImpl = globalThis.fetch
} = {}) {

  assert.equal(
    env.DORSALAQ_RUN_LIVE_REDIS_TESTS,
    "true",
    "Explicit live Redis test authorization required."
  );

  const redisUrl = env.UPSTASH_REDIS_REST_URL;
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN;

  assert.equal(
    redisUrl,
    INTEGRATION_URL,
    "Dedicated integration database required."
  );

  assert.ok(
    typeof redisToken === "string" &&
    redisToken.trim(),
    "Redis integration token required."
  );

  const namespace =
    "integration-" + randomBytes(16).toString("hex");

  const prefix = `dorsalaq:{${namespace}}:`;
  const trackedKeys = new Set();

  function assertOwnedKey(key) {
    assert.ok(
      typeof key === "string" &&
      key.startsWith(prefix),
      "Redis key is outside the integration namespace."
    );
  }

  function quotaKeys(clientId, now = Date.now()) {
    const keys = buildQuotaCommand(
      clientId,
      now,
      namespace
    ).slice(3, 6);

    for (const key of keys) {
      assertOwnedKey(key);
      trackedKeys.add(key);
    }

    return keys;
  }

  async function redisCommand(command) {
    assert.ok(Array.isArray(command));

    const [operation, ...args] = command;

    switch (operation) {
      case "GET":
      case "TTL":
        assert.equal(args.length, 1);
        assertOwnedKey(args[0]);
        break;

      case "MGET":
      case "DEL":
        assert.ok(args.length > 0);
        args.forEach(assertOwnedKey);
        break;

      case "EXPIRE":
        assert.equal(args.length, 2);
        assertOwnedKey(args[0]);
        assert.ok(
          Number.isInteger(args[1]) &&
          args[1] > 0
        );
        break;

      default:
        throw new Error(
          "Unsupported integration Redis command."
        );
    }

    const response = await fetchImpl(redisUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${redisToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(command),
      redirect: "error",
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      throw new Error("Redis HTTP request failed.");
    }

    const data = await response.json();

    if (
      data.error ||
      !Object.hasOwn(data, "result")
    ) {
      throw new Error("Redis command failed.");
    }

    return data.result;
  }

  async function reserve({
    clientId,
    now = Date.now()
  }) {
    quotaKeys(clientId, now);

    return reservePublicQuota({
      clientId,
      now,
      namespace,
      redisUrl,
      redisToken,
      fetchImpl
    });
  }

  async function cleanup() {
    const keys = [...trackedKeys];

    for (let i = 0; i < keys.length; i += 50) {
      const batch = keys.slice(i, i + 50);

      await redisCommand(["DEL", ...batch]);

      const remaining = await redisCommand([
        "MGET", ...batch
      ]);

      assert.deepEqual(
        remaining,
        batch.map(() => null),
        "Integration cleanup verification failed."
      );

      batch.forEach(key => trackedKeys.delete(key));
    }

    console.log("Integration namespace:", namespace);
    console.log("Tracked keys cleaned:", keys.length);
    console.log("Namespace cleanup: PASS");
  }

  return Object.freeze({
    namespace,
    quotaKeys,
    redisCommand,
    reserve,
    cleanup
  });
}
