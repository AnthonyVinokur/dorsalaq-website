import test from "node:test";
import assert from "node:assert/strict";

import {
  createPublicHandler
} from "../netlify/functions/ask-dorsalaq-public.mjs";

import {
  PublicAccessError
} from "../netlify/lib/public-access.mjs";

import {
  AIServiceError
} from "../netlify/lib/ai-service.mjs";

const context = {
  ip: "192.0.2.10"
};

function request(question = "What patent?", options = {}) {
  return new Request(
    "https://dorsalaq.dev/api/ask-dorsalaq-public",
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({ question }),
      ...options
    }
  );
}

function setup({
  env = {},
  quotaResult = {
    allowed: true,
    reason: "allowed"
  },
  quotaError,
  answerError
} = {}) {

  const calls = {
    quota: [],
    answer: []
  };

  const configuration = {
    DORSALAQ_PUBLIC_AI_ENABLED: "true",
    DORSALAQ_CLIENT_ID_SECRET: "s".repeat(64),
    DORSALAQ_PUBLIC_OPENAI_API_KEY: "test-only",
    DORSALAQ_PUBLIC_AI_MODEL: "test-model",
    UPSTASH_REDIS_REST_URL:
      "https://example.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "test-only",
    ...env
  };

  const handler = createPublicHandler({
    getEnv: name => configuration[name],

    reserveQuota: async options => {
      calls.quota.push(options);

      if (quotaError) throw quotaError;

      return quotaResult;
    },

    answer: async (question, options) => {
      calls.answer.push({ question, options });

      if (answerError) throw answerError;

      return {
        application_id: "dorsalaq-website",
        model_id: "test-model",
        question,
        response: "U.S. Patent 10,549,829",
        answer_status: "ANSWER_GENERATED",
        knowledge_version: "1.0.0",
        knowledge_sha256: "a".repeat(64),
        provider_invoked: true,
        retrieved_sources: [{
          document_id: "dor-002",
          title: "United States patent",
          url: "https://dorsalaq.dev/#patent"
        }]
      };
    }
  });

  return { handler, calls };
}

test("public endpoint rejects GET", async () => {
  const { handler, calls } = setup();

  const response = await handler(
    new Request("https://dorsalaq.dev/api/ask-dorsalaq-public"),
    context
  );

  assert.equal(response.status, 405);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("kill switch prevents quota and inference access", async () => {
  const { handler, calls } = setup({
    env: {
      DORSALAQ_PUBLIC_AI_ENABLED: undefined
    }
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 503);
  assert.equal(
    (await response.json()).error,
    "public_ai_disabled"
  );
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("invalid question is rejected before quota access", async () => {
  const { handler, calls } = setup();

  const response = await handler(request("x"), context);

  assert.equal(response.status, 400);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("oversized request is rejected before quota access", async () => {
  const { handler, calls } = setup();

  const response = await handler(
    request("What patent?", {
      body: JSON.stringify({
        question: "What patent?",
        padding: "x".repeat(3000)
      })
    }),
    context
  );

  assert.equal(response.status, 413);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("missing platform client IP fails closed", async () => {
  const { handler, calls } = setup();

  const response = await handler(request(), {});

  assert.equal(response.status, 503);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("visitor forwarding headers cannot supply identity", async () => {
  const { handler, calls } = setup();

  const response = await handler(
    request("What patent?", {
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "192.0.2.10",
        "x-nf-client-connection-ip": "192.0.2.10"
      }
    }),
    {}
  );

  assert.equal(response.status, 503);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("missing identity secret fails closed", async () => {
  const { handler, calls } = setup({
    env: {
      DORSALAQ_CLIENT_ID_SECRET: undefined
    }
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 503);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("missing provider configuration avoids quota access", async () => {
  const { handler, calls } = setup({
    env: {
      DORSALAQ_PUBLIC_OPENAI_API_KEY: undefined
    }
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 503);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

for (const reason of [
  "per_minute",
  "per_day",
  "global_daily"
]) {
  test(`exhausted ${reason} quota blocks inference`, async () => {
    const { handler, calls } = setup({
      quotaResult: {
        allowed: false,
        reason
      }
    });

    const response = await handler(request(), context);

    assert.equal(response.status, 429);

    assert.deepEqual(await response.json(), {
      error: "rate_limit_exceeded",
      reason
    });

    assert.equal(calls.quota.length, 1);
    assert.equal(calls.answer.length, 0);
  });
}

test("Redis failure blocks inference", async () => {
  const { handler, calls } = setup({
    quotaError: new PublicAccessError(
      "quota_service_unavailable"
    )
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 503);
  assert.equal(calls.answer.length, 0);
});

test("unexpected quota result blocks inference", async () => {
  const { handler, calls } = setup({
    quotaResult: {}
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 503);
  assert.equal(calls.answer.length, 0);
});

test("approved quota permits one inference call", async () => {
  const { handler, calls } = setup();

  const response = await handler(request(), context);

  assert.equal(response.status, 200);
  assert.equal(calls.quota.length, 1);
  assert.equal(calls.answer.length, 1);

  const body = await response.json();

  assert.match(body.response, /10,549,829/);
  assert.equal(body.knowledge_version, "1.0.0");
  assert.equal(body.retrieved_sources.length, 1);
});

test("public response excludes internal metadata", async () => {
  const { handler } = setup();

  const response = await handler(request(), context);
  const body = await response.json();

  for (const field of [
    "model_id",
    "knowledge_sha256",
    "provider_invoked",
    "question",
    "application_id"
  ]) {
    assert.equal(Object.hasOwn(body, field), false);
  }
});

test("quota reservation receives pseudonymous client ID", async () => {
  const { handler, calls } = setup();

  await handler(request(), context);

  const reservation = calls.quota[0];

  assert.match(
    reservation.clientId,
    /^[a-f0-9]{64}$/
  );

  assert.ok(
    !JSON.stringify(reservation).includes(context.ip)
  );
});

test("provider failure returns controlled error", async () => {
  const { handler, calls } = setup({
    answerError: new AIServiceError(
      "model_provider_error"
    )
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 502);
  assert.equal(calls.quota.length, 1);
  assert.equal(calls.answer.length, 1);

  assert.deepEqual(await response.json(), {
    error: "model_provider_error"
  });
});

test("public response includes disclaimer and security headers", async () => {
  const { handler } = setup();

  const response = await handler(request(), context);
  const body = await response.json();

  assert.match(body.disclaimer, /diving safety/);

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.equal(
    response.headers.get("x-content-type-options"),
    "nosniff"
  );
});


test("public endpoint cannot fall back to evaluation key", async () => {
  const { handler, calls } = setup({
    env: {
      DORSALAQ_PUBLIC_OPENAI_API_KEY: undefined,
      OPENAI_API_KEY: "evaluation-only-key"
    }
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 503);
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.answer.length, 0);
});

test("public endpoint uses only public provider credentials", async () => {
  const { handler, calls } = setup({
    env: {
      OPENAI_API_KEY: "evaluation-only-key",
      DORSALAQ_PUBLIC_OPENAI_API_KEY: "public-only-key",
      DORSALAQ_AI_MODEL: "evaluation-model",
      DORSALAQ_PUBLIC_AI_MODEL: "public-model"
    }
  });

  const response = await handler(request(), context);

  assert.equal(response.status, 200);
  assert.equal(calls.answer.length, 1);

  assert.equal(
    calls.answer[0].options.apiKey,
    "public-only-key"
  );

  assert.equal(
    calls.answer[0].options.model,
    "public-model"
  );
});
