import test from "node:test";
import assert from "node:assert/strict";

import {
  PUBLIC_LIMITS,
  PRODUCTION_NAMESPACE,
  buildQuotaCommand,
  reservePublicQuota
} from "../netlify/lib/public-access.mjs";

const clientId = "a".repeat(64);
const secondClient = "b".repeat(64);

const now = Date.UTC(2026, 10, 30, 12, 0, 0);

const namespaceA = "integration-" + "1".repeat(32);
const namespaceB = "integration-" + "2".repeat(32);

test("ISO-001: production namespace remains unchanged", () => {
  const command = buildQuotaCommand(clientId, now);

  const minute = Math.floor(now / 60000);
  const day = Math.floor(now / 86400000);

  assert.equal(PRODUCTION_NAMESPACE, "public-v1");

  assert.deepEqual(command.slice(3, 6), [
    `dorsalaq:{public-v1}:minute:${minute}:${clientId}`,
    `dorsalaq:{public-v1}:day:${day}:${clientId}`,
    `dorsalaq:{public-v1}:global:${day}`
  ]);
});

test("ISO-002: explicit production namespace matches default", () => {
  assert.deepEqual(
    buildQuotaCommand(clientId, now),
    buildQuotaCommand(clientId, now, PRODUCTION_NAMESPACE)
  );
});

test("ISO-003: integration namespace isolates every counter", () => {
  const production = buildQuotaCommand(clientId, now);

  const integration = buildQuotaCommand(
    clientId, now, namespaceA
  );

  for (let i = 3; i <= 5; i++) {
    assert.notEqual(production[i], integration[i]);

    assert.ok(
      integration[i].startsWith(
        `dorsalaq:{${namespaceA}}:`
      )
    );
  }
});

test("ISO-004: separate integration runs have separate global counters", () => {
  const first = buildQuotaCommand(
    clientId, now, namespaceA
  );

  const second = buildQuotaCommand(
    clientId, now, namespaceB
  );

  assert.notEqual(first[5], second[5]);
});

test("ISO-005: clients share global quota within one namespace", () => {
  const first = buildQuotaCommand(
    clientId, now, namespaceA
  );

  const second = buildQuotaCommand(
    secondClient, now, namespaceA
  );

  assert.notEqual(first[3], second[3]);
  assert.notEqual(first[4], second[4]);
  assert.equal(first[5], second[5]);
});

test("ISO-006: invalid namespaces are rejected", () => {
  for (const namespace of [
    "",
    null,
    123,
    {},
    "production",
    "integration-short",
    "integration-" + "G".repeat(32),
    "public-v1:override",
    "integration-{public-v1}",
    "integration-" + "a".repeat(33)
  ]) {
    assert.throws(
      () => buildQuotaCommand(
        clientId, now, namespace
      ),
      { code: "invalid_quota_input" }
    );
  }
});

test("ISO-007: quota limits and expiration remain unchanged", () => {
  const production = buildQuotaCommand(clientId, now);

  const integration = buildQuotaCommand(
    clientId, now, namespaceA
  );

  assert.deepEqual(
    production.slice(6),
    integration.slice(6)
  );

  assert.equal(production[1], integration[1]);

  assert.deepEqual(PUBLIC_LIMITS, {
    perMinute: 3,
    perDay: 20,
    globalPerDay: 100
  });
});

test("ISO-008: reservation forwards integration namespace", async () => {
  let captured;

  const result = await reservePublicQuota({
    clientId,
    now,
    namespace: namespaceA,
    redisUrl: "https://example.upstash.io",
    redisToken: "test-only",

    fetchImpl: async (url, options) => {
      captured = JSON.parse(options.body);

      return Response.json({
        result: [1, "allowed"]
      });
    }
  });

  assert.equal(result.allowed, true);

  assert.deepEqual(
    captured,
    buildQuotaCommand(clientId, now, namespaceA)
  );
});

test("ISO-009: invalid namespace fails before network access", async () => {
  let calls = 0;

  await assert.rejects(
    () => reservePublicQuota({
      clientId,
      now,
      namespace: "invalid",
      redisUrl: "https://example.upstash.io",
      redisToken: "test-only",

      fetchImpl: async () => {
        calls++;
        throw new Error("Unexpected network call");
      }
    }),
    { code: "invalid_quota_input" }
  );

  assert.equal(calls, 0);
});
