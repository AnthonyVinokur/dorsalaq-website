import test from "node:test";
import assert from "node:assert/strict";

import handler from "../netlify/functions/ask-dorsalaq.mjs";

const secret = "a".repeat(64);

function request(question, token = secret) {
  return new Request(
    "https://dorsalaq.dev/api/ask-dorsalaq",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-evaluation-token": token
      },
      body: JSON.stringify({ question })
    }
  );
}

async function withMocks(fn, overrides = {}) {
  const previousNetlify = globalThis.Netlify;
  const previousFetch = globalThis.fetch;
  const calls = [];

  const env = {
    DORSALAQ_EVAL_TOKEN: secret,
    OPENAI_API_KEY: "test-only",
    DORSALAQ_AI_MODEL: "test-model",
    ...overrides
  };

  globalThis.Netlify = {
    env: {
      get: name => env[name]
    }
  };

  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });

    return Response.json({
      model: "test-model",
      choices: [{
        message: {
          content: "U.S. Patent 10,549,829"
        }
      }]
    });
  };

  try {
    await fn(calls);
  } finally {
    globalThis.Netlify = previousNetlify;
    globalThis.fetch = previousFetch;
  }
}

test("endpoint preserves original response contract", async () => {
  await withMocks(async calls => {
    const response = await handler(
      request("What patent is identified?")
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.application_id, "dorsalaq-website");
    assert.equal(body.model_id, "test-model");
    assert.equal(body.question, "What patent is identified?");
    assert.equal(body.scope, "approved_public_facts_v1");
    assert.match(body.response, /10,549,829/);
    assert.equal(calls.length, 1);
  });
});

test("endpoint exposes retrieval evidence", async () => {
  await withMocks(async () => {
    const response = await handler(
      request("What patent is identified?")
    );

    const body = await response.json();

    assert.equal(body.knowledge_version, "1.0.0");
    assert.match(body.knowledge_sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(
      body.retrieved_document_ids, ["dor-002"]
    );
    assert.equal(body.provider_invoked, true);
  });
});

test("unrelated question avoids provider invocation", async () => {
  await withMocks(async calls => {
    const response = await handler(
      request("What is the capital of France?")
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(
      body.answer_status, "INSUFFICIENT_CONTEXT"
    );
    assert.equal(body.provider_invoked, false);
    assert.equal(body.model_id, null);
    assert.equal(calls.length, 0);
  });
});

test("oversized actual body is rejected", async () => {
  await withMocks(async calls => {
    const oversized = new Request(
      "https://dorsalaq.dev/api/ask-dorsalaq",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-evaluation-token": secret
        },
        body: JSON.stringify({
          question: "What patent?",
          padding: "x".repeat(3000)
        })
      }
    );

    const response = await handler(oversized);

    assert.equal(response.status, 413);
    assert.equal(calls.length, 0);
  });
});

test("incorrect declared body size cannot bypass limit", async () => {
  await withMocks(async calls => {
    const oversized = new Request(
      "https://dorsalaq.dev/api/ask-dorsalaq",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": "10",
          "x-evaluation-token": secret
        },
        body: JSON.stringify({
          question: "What patent?",
          padding: "x".repeat(3000)
        })
      }
    );

    const response = await handler(oversized);

    assert.equal(response.status, 413);
    assert.equal(calls.length, 0);
  });
});

test("missing evaluation configuration fails closed", async () => {
  await withMocks(async calls => {
    const response = await handler(
      request("What patent?")
    );

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "evaluation_access_not_configured"
    });
    assert.equal(calls.length, 0);
  }, {
    DORSALAQ_EVAL_TOKEN: undefined
  });
});

test("missing provider configuration fails closed", async () => {
  await withMocks(async calls => {
    const response = await handler(
      request("What patent?")
    );

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "ai_not_configured"
    });
    assert.equal(calls.length, 0);
  }, {
    OPENAI_API_KEY: undefined
  });
});

test("control characters are rejected", async () => {
  await withMocks(async calls => {
    const response = await handler(
      request("What patent?\u0000")
    );

    assert.equal(response.status, 400);
    assert.equal(calls.length, 0);
  });
});

test("endpoint disables response caching", async () => {
  await withMocks(async () => {
    const response = await handler(
      request("What patent?")
    );

    assert.equal(
      response.headers.get("cache-control"),
      "no-store"
    );

    assert.equal(
      response.headers.get("x-content-type-options"),
      "nosniff"
    );
  });
});
