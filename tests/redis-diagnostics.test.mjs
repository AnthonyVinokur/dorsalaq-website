import test from "node:test";
import assert from "node:assert/strict";
import {
  reservePublicQuota
} from "../netlify/lib/public-access.mjs";

const secret = "test-secret-never-log-this";

async function verifyFailure(fetchImpl, expectedEvents) {
  const logs = [];
  const original = console.error;

  console.error = (...args) => {
    logs.push(args.join(" "));
  };

  try {
    await assert.rejects(
      reservePublicQuota({
        clientId: "a".repeat(64),
        redisUrl: "https://test.upstash.io",
        redisToken: secret,
        fetchImpl
      }),
      error => error.code === "quota_service_unavailable"
    );

    assert.deepEqual(
      logs.map(line => JSON.parse(line)),
      expectedEvents
    );

    assert.ok(!logs.join("\n").includes(secret));
  } finally {
    console.error = original;
  }
}

test("OPS-001: Redis HTTP 401 is logged safely", async () => {
  await verifyFailure(
    async () => new Response(secret, { status: 401 }),
    [
      {
        event: "redis_quota_http_error",
        http_status: 401
      },
      {
        event: "redis_quota_request_failed",
        failure_type: "request_failed"
      }
    ]
  );
});

test("OPS-002: Redis timeout is classified safely", async () => {
  await verifyFailure(
    async () => {
      throw new DOMException(secret, "TimeoutError");
    },
    [
      {
        event: "redis_quota_request_failed",
        failure_type: "timeout"
      }
    ]
  );
});

test("OPS-003: Transport errors do not expose secrets", async () => {
  await verifyFailure(
    async () => {
      throw new TypeError(secret);
    },
    [
      {
        event: "redis_quota_request_failed",
        failure_type: "transport_or_type_error"
      }
    ]
  );
});

test("OPS-004: Invalid JSON is classified safely", async () => {
  await verifyFailure(
    async () => new Response(secret, { status: 200 }),
    [
      {
        event: "redis_quota_request_failed",
        failure_type: "invalid_json"
      }
    ]
  );
});

test("OPS-005: Aborted requests are classified safely", async () => {
  await verifyFailure(
    async () => {
      throw new DOMException(secret, "AbortError");
    },
    [
      {
        event: "redis_quota_request_failed",
        failure_type: "aborted"
      }
    ]
  );
});
