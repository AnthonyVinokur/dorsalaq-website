import test from "node:test";
import assert from "node:assert/strict";

import {
  PUBLIC_LIMITS,
  createClientId,
  isPublicEnabled,
  buildQuotaCommand,
  reservePublicQuota
} from "../netlify/lib/public-access.mjs";

const secret = "s".repeat(64);
const ip = "192.0.2.10";
const clientId = createClientId(ip, secret);

const config = {
  clientId,
  redisUrl: "https://example.upstash.io",
  redisToken: "test-only",
  now: Date.UTC(2026, 10, 30, 12, 0, 0)
};

function mockRedis(result) {
  const calls = [];

  return {
    calls,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return Response.json({ result });
    }
  };
}

test("approved quota limits are enforced in configuration", () => {
  assert.deepEqual(PUBLIC_LIMITS, {
    perMinute: 3,
    perDay: 20,
    globalPerDay: 100
  });
});

test("public access is disabled by default", () => {
  for (const value of [
    undefined, null, "", "false", "TRUE", true, "1"
  ]) {
    assert.equal(isPublicEnabled(value), false);
  }

  assert.equal(isPublicEnabled("true"), true);
});

test("client identifier is deterministic", () => {
  assert.equal(
    createClientId(ip, secret),
    createClientId(ip, secret)
  );

  assert.match(clientId, /^[a-f0-9]{64}$/);
});

test("different IP addresses produce different identifiers", () => {
  assert.notEqual(
    clientId,
    createClientId("192.0.2.11", secret)
  );
});

test("invalid client identity fails closed", () => {
  assert.throws(
    () => createClientId("", secret),
    { code: "client_identity_unavailable" }
  );

  assert.throws(
    () => createClientId(ip, "short"),
    { code: "client_identity_unavailable" }
  );

  assert.throws(
    () => createClientId("invalid-ip", secret),
    { code: "client_identity_unavailable" }
  );
});

test("quota command contains all three limits", () => {
  const command = buildQuotaCommand(
    clientId, config.now
  );

  assert.equal(command[0], "EVAL");
  assert.equal(command[2], 3);
  assert.deepEqual(command.slice(6, 9), [3, 20, 100]);
});

test("quota keys do not expose raw IP addresses", () => {
  const command = buildQuotaCommand(
    clientId, config.now
  );

  assert.ok(!JSON.stringify(command).includes(ip));
});

test("global quota key is shared across clients", () => {
  const first = buildQuotaCommand(
    clientId, config.now
  );

  const second = buildQuotaCommand(
    createClientId("192.0.2.11", secret),
    config.now
  );

  assert.notEqual(first[3], second[3]);
  assert.notEqual(first[4], second[4]);
  assert.equal(first[5], second[5]);
});

test("minute rollover changes only minute quota key", () => {
  const first = buildQuotaCommand(
    clientId, config.now
  );

  const second = buildQuotaCommand(
    clientId, config.now + 60000
  );

  assert.notEqual(first[3], second[3]);
  assert.equal(first[4], second[4]);
  assert.equal(first[5], second[5]);
});

test("UTC day rollover changes daily quota keys", () => {
  const first = buildQuotaCommand(
    clientId, config.now
  );

  const second = buildQuotaCommand(
    clientId, config.now + 86400000
  );

  assert.notEqual(first[4], second[4]);
  assert.notEqual(first[5], second[5]);
});

test("Redis approval permits the request", async () => {
  const mock = mockRedis([1, "allowed"]);

  const result = await reservePublicQuota({
    ...config,
    fetchImpl: mock.fetchImpl
  });

  assert.equal(result.allowed, true);
  assert.equal(mock.calls.length, 1);
});

for (const reason of [
  "per_minute", "per_day", "global_daily"
]) {
  test(`Redis rejects exhausted ${reason} quota`, async () => {
    const mock = mockRedis([0, reason]);

    const result = await reservePublicQuota({
      ...config,
      fetchImpl: mock.fetchImpl
    });

    assert.deepEqual(result, {
      allowed: false,
      reason
    });
  });
}

test("missing Redis credentials fail closed", async () => {
  const mock = mockRedis([1, "allowed"]);

  await assert.rejects(
    () => reservePublicQuota({
      ...config,
      redisToken: "",
      fetchImpl: mock.fetchImpl
    }),
    { code: "quota_not_configured" }
  );

  assert.equal(mock.calls.length, 0);
});

test("untrusted Redis destination is rejected", async () => {
  const mock = mockRedis([1, "allowed"]);

  await assert.rejects(
    () => reservePublicQuota({
      ...config,
      redisUrl: "https://example.com",
      fetchImpl: mock.fetchImpl
    }),
    { code: "quota_not_configured" }
  );

  assert.equal(mock.calls.length, 0);
});

test("Redis network failure fails closed", async () => {
  await assert.rejects(
    () => reservePublicQuota({
      ...config,
      fetchImpl: async () => {
        throw new Error("Network failure");
      }
    }),
    { code: "quota_service_unavailable" }
  );
});

test("Redis HTTP failure fails closed", async () => {
  await assert.rejects(
    () => reservePublicQuota({
      ...config,
      fetchImpl: async () =>
        new Response("", { status: 503 })
    }),
    { code: "quota_service_unavailable" }
  );
});

test("unexpected Redis response fails closed", async () => {
  const mock = mockRedis([1, "unexpected"]);

  await assert.rejects(
    () => reservePublicQuota({
      ...config,
      fetchImpl: mock.fetchImpl
    }),
    { code: "invalid_quota_response" }
  );
});

test("Redis script error fails closed", async () => {
  await assert.rejects(
    () => reservePublicQuota({
      ...config,
      fetchImpl: async () =>
        Response.json({ error: "Script failed" })
    }),
    { code: "invalid_quota_response" }
  );
});

test("Redis request uses bounded timeout", async () => {
  const mock = mockRedis([1, "allowed"]);

  await reservePublicQuota({
    ...config,
    fetchImpl: mock.fetchImpl
  });

  assert.ok(
    mock.calls[0].options.signal instanceof AbortSignal
  );

  assert.equal(
    mock.calls[0].options.redirect,
    "error"
  );
});

test("equivalent IPv6 addresses share one identity", () => {
  const addresses = [
    "2001:db8::1",
    "2001:0db8:0:0:0:0:0:1",
    "2001:DB8::1"
  ];

  const identities = addresses.map(
    address => createClientId(address, secret)
  );

  assert.equal(new Set(identities).size, 1);
});

test("IPv4 mapped IPv6 shares IPv4 identity", () => {
  const addresses = [
    "192.0.2.10",
    "::ffff:192.0.2.10",
    "::ffff:c000:20a"
  ];

  const identities = addresses.map(
    address => createClientId(address, secret)
  );

  assert.equal(new Set(identities).size, 1);
});

test("different IPv6 addresses retain distinct identities", () => {
  assert.notEqual(
    createClientId("2001:db8::1", secret),
    createClientId("2001:db8::2", secret)
  );
});

test("IPv6 zone identifiers are rejected", () => {
  assert.throws(
    () => createClientId("fe80::1%eth0", secret),
    { code: "client_identity_unavailable" }
  );
});
