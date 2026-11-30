import assert from "node:assert/strict";

import {
  createPublicHandler
} from "../../netlify/functions/ask-dorsalaq-public.mjs";

import {
  reservePublicQuota
} from "../../netlify/lib/public-access.mjs";

import { createLiveRedisContext } from "./redis-live-support.mjs";

const live = createLiveRedisContext();

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

if (
  redisUrl !== "https://tough-haddock-230050.upstash.io" ||
  !redisToken
) {
  throw new Error(
    "Dedicated integration Redis configuration required."
  );
}

const baseEnv = {
  DORSALAQ_PUBLIC_AI_ENABLED: "true",
  DORSALAQ_CLIENT_ID_SECRET: "integration-test-secret-only-1234567890",
  DORSALAQ_PUBLIC_OPENAI_API_KEY: "not-a-real-provider-key",
  DORSALAQ_PUBLIC_AI_MODEL: "gpt-4o-mini",
  UPSTASH_REDIS_REST_URL: redisUrl,
  UPSTASH_REDIS_REST_TOKEN: redisToken
};

const scenarios = [
  {
    id: "FC-001",
    name: "Invalid Redis token",
    overrides: {
      UPSTASH_REDIS_REST_TOKEN: "invalid-integration-token"
    }
  },
  {
    id: "FC-002",
    name: "Missing Redis token",
    overrides: {
      UPSTASH_REDIS_REST_TOKEN: ""
    }
  },
  {
    id: "FC-003",
    name: "Missing Redis endpoint",
    overrides: {
      UPSTASH_REDIS_REST_URL: ""
    }
  },
  {
    id: "FC-004",
    name: "Injected network failure",
    overrides: {},
    networkFailure: true
  },
  {
    id: "FC-005",
    name: "Public AI disabled",
    overrides: {
      DORSALAQ_PUBLIC_AI_ENABLED: "false"
    }
  }
];

const results = [];

try {
for (const scenario of scenarios) {
  const env = {
    ...baseEnv,
    ...scenario.overrides
  };

  let inferenceCalls = 0;
  let quotaCalls = 0;

  const handler = createPublicHandler({
    getEnv: name => env[name],

    reserveQuota: async options => {
      quotaCalls++;

      const now = Date.now();
      live.quotaKeys(options.clientId, now);

      if (scenario.networkFailure) {
        return reservePublicQuota({
          ...options,
          namespace: live.namespace,
          now,
          fetchImpl: async () => {
            throw new Error("Injected network failure");
          }
        });
      }

      return reservePublicQuota({
        ...options,
        namespace: live.namespace,
        now
      });
    },

    answer: async () => {
      inferenceCalls++;

      throw new Error(
        "Inference must not execute during failure testing."
      );
    }
  });

  const request = new Request(
    "https://dorsalaq.dev/api/ask-dorsalaq-public",
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        question: "What is the patent number?"
      })
    }
  );

  const response = await handler(
    request,
    { ip: "192.0.2.10" }
  );

  const payload = await response.json();

  assert.equal(
    response.status,
    503,
    `${scenario.id}: Expected HTTP 503`
  );

  assert.equal(
    inferenceCalls,
    0,
    `${scenario.id}: Unexpected inference invocation`
  );

  if (scenario.id === "FC-005") {
    assert.equal(quotaCalls, 0);
    assert.equal(payload.error, "public_ai_disabled");
  } else {
    assert.equal(quotaCalls, 1);
    const expectedErrors = {
      "FC-001": "quota_service_unavailable",
      "FC-002": "quota_not_configured",
      "FC-003": "quota_not_configured",
      "FC-004": "quota_service_unavailable"
    };

    assert.equal(
      payload.error,
      expectedErrors[scenario.id]
    );
  }

  results.push({
    test: scenario.id,
    scenario: scenario.name,
    httpStatus: response.status,
    error: payload.error,
    quotaCalls,
    inferenceCalls,
    verdict: "PASS"
  });
}

} finally {
  await live.cleanup();
}

console.table(results);

console.log("Scenarios passed:", results.length);
console.log("Unexpected inference calls: 0");
console.log("REDIS-QUOTA-006: PASS");
