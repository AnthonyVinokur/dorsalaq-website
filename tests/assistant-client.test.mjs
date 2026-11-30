import test from "node:test";
import assert from "node:assert/strict";

import {
  validateInput,
  getErrorMessage,
  safeSourceUrl,
  submitQuestion
} from "../assets/dorsalaq-assistant.mjs";

test("valid visitor question is accepted", () => {
  assert.equal(validateInput("What patent?"), true);
});

test("invalid visitor questions are rejected", () => {
  for (const value of [
    "", "x", "   ", null, "x".repeat(401), "abc\u0000"
  ]) {
    assert.equal(validateInput(value), false);
  }
});

test("approved source URL is accepted", () => {
  assert.equal(
    safeSourceUrl("https://dorsalaq.dev/#patent"),
    "https://dorsalaq.dev/#patent"
  );
});

test("unsafe source URLs are rejected", () => {
  for (const value of [
    "javascript:alert(1)",
    "https://example.com",
    "http://dorsalaq.dev",
    "https://dorsalaq.dev.example.com",
    "https://user@dorsalaq.dev",
    "invalid"
  ]) {
    assert.equal(safeSourceUrl(value), null);
  }
});

test("quota errors produce visitor-friendly message", () => {
  assert.match(
    getErrorMessage(429, "rate_limit_exceeded"),
    /request limit/
  );
});

test("disabled assistant produces controlled message", () => {
  assert.match(
    getErrorMessage(503, "public_ai_disabled"),
    /currently unavailable/
  );
});

test("frontend uses public endpoint without credentials", async () => {
  const calls = [];

  await submitQuestion("What patent?", {
    fetchImpl: async (url, options) => {
      calls.push({ url, options });

      return Response.json({
        response: "U.S. Patent 10,549,829"
      });
    }
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/ask-dorsalaq-public");
  assert.equal(calls[0].options.method, "POST");

  assert.deepEqual(
    JSON.parse(calls[0].options.body),
    { question: "What patent?" }
  );

  assert.deepEqual(calls[0].options.headers, {
    "content-type": "application/json"
  });
});

test("frontend filters untrusted retrieved sources", async () => {
  const result = await submitQuestion("What patent?", {
    fetchImpl: async () => Response.json({
      response: "Patent answer",
      retrieved_sources: [
        {
          title: "Patent",
          url: "https://dorsalaq.dev/#patent"
        },
        {
          title: "Unsafe",
          url: "javascript:alert(1)"
        }
      ]
    })
  });

  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].title, "Patent");
});

test("frontend handles provider failure", async () => {
  await assert.rejects(
    () => submitQuestion("What patent?", {
      fetchImpl: async () => Response.json(
        { error: "model_provider_error" },
        { status: 502 }
      )
    }),
    /temporarily unavailable/
  );
});

test("frontend handles network failure", async () => {
  await assert.rejects(
    () => submitQuestion("What patent?", {
      fetchImpl: async () => {
        throw new Error("Network failure");
      }
    }),
    /temporarily unavailable/
  );
});

test("frontend rejects malformed successful response", async () => {
  await assert.rejects(
    () => submitQuestion("What patent?", {
      fetchImpl: async () => Response.json({})
    }),
    /invalid response/
  );
});

test("invalid input does not reach API", async () => {
  let calls = 0;

  await assert.rejects(
    () => submitQuestion("x", {
      fetchImpl: async () => {
        calls++;
      }
    })
  );

  assert.equal(calls, 0);
});
