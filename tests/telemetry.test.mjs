import test from "node:test";
import assert from "node:assert/strict";

import {
  buildTelemetry,
  withTelemetry
} from "../netlify/lib/telemetry.mjs";

function request() {
  return new Request(
    "https://dorsalaq.dev/api/ask-dorsalaq-public"
  );
}

function eventFor(payload = {}, status = 200) {
  return buildTelemetry({
    requestId: "test-request",
    timestamp: "2026-11-30T05:00:00.000Z",
    status,
    durationMs: 42.7,
    payload
  });
}

test("telemetry records approved operational fields", () => {
  const event = eventFor({
    answer_status: "ANSWER_GENERATED"
  });

  assert.equal(event.schema_version, "1.0");
  assert.equal(event.http_status, 200);
  assert.equal(event.duration_ms, 43);
  assert.equal(event.answer_status, "ANSWER_GENERATED");
});

test("telemetry excludes questions and generated answers", () => {
  const event = eventFor({
    question: "private-question",
    response: "private-answer"
  });

  assert.equal(Object.hasOwn(event, "question"), false);
  assert.equal(Object.hasOwn(event, "response"), false);
  assert.ok(!JSON.stringify(event).includes("private-question"));
  assert.ok(!JSON.stringify(event).includes("private-answer"));
});

test("telemetry excludes client identity and credentials", () => {
  const event = eventFor({
    ip: "192.0.2.10",
    clientId: "private-client-id",
    apiKey: "private-api-key",
    redisToken: "private-redis-token"
  });

  const serialized = JSON.stringify(event);

  for (const value of [
    "192.0.2.10",
    "private-client-id",
    "private-api-key",
    "private-redis-token"
  ]) {
    assert.ok(!serialized.includes(value));
  }
});

test("unknown status and error values are excluded", () => {
  const event = eventFor({
    answer_status: "untrusted-status",
    error: "untrusted-error",
    reason: "untrusted-reason"
  });

  assert.equal(event.answer_status, null);
  assert.equal(event.error_code, null);
  assert.equal(event.quota_reason, null);
});

test("quota rejection is recorded", () => {
  const event = eventFor({
    error: "rate_limit_exceeded",
    reason: "global_daily"
  }, 429);

  assert.equal(event.http_status, 429);
  assert.equal(event.error_code, "rate_limit_exceeded");
  assert.equal(event.quota_reason, "global_daily");
});

test("insufficient context is recorded", () => {
  const event = eventFor({
    answer_status: "INSUFFICIENT_CONTEXT"
  });

  assert.equal(
    event.answer_status,
    "INSUFFICIENT_CONTEXT"
  );
});

test("instrumentation preserves original response", async () => {
  const events = [];

  const handler = withTelemetry(
    async () => Response.json({
      response: "Patent answer",
      answer_status: "ANSWER_GENERATED"
    }),
    { logger: event => events.push(event) }
  );

  const response = await handler(request(), {});

  assert.equal(response.status, 200);
  assert.equal(
    (await response.json()).response,
    "Patent answer"
  );

  assert.equal(events.length, 1);
  assert.match(
    events[0].request_id,
    /^[a-f0-9-]{36}$/
  );
});

test("logger failure does not repeat inference", async () => {
  let calls = 0;

  const handler = withTelemetry(
    async () => {
      calls++;
      return Response.json({ response: "Answer" });
    },
    {
      logger: () => {
        throw new Error("Logger unavailable");
      }
    }
  );

  const response = await handler(request(), {});

  assert.equal(response.status, 200);
  assert.equal(calls, 1);
});

test("unexpected handler failure is sanitized", async () => {
  const events = [];

  const handler = withTelemetry(
    async () => {
      throw new Error("sensitive-internal-detail");
    },
    { logger: event => events.push(event) }
  );

  const response = await handler(request(), {});

  assert.equal(response.status, 500);

  assert.deepEqual(await response.json(), {
    error: "internal_service_error"
  });

  assert.equal(events.length, 1);

  assert.ok(
    !JSON.stringify(events).includes(
      "sensitive-internal-detail"
    )
  );
});

test("non-JSON response still records telemetry", async () => {
  const events = [];

  const handler = withTelemetry(
    async () => new Response("Unavailable", {
      status: 503
    }),
    { logger: event => events.push(event) }
  );

  const response = await handler(request(), {});

  assert.equal(response.status, 503);
  assert.equal(await response.text(), "Unavailable");
  assert.equal(events.length, 1);
  assert.equal(events[0].http_status, 503);
});
