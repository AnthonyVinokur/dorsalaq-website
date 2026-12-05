import test from "node:test";
import assert from "node:assert/strict";

import {
  createPublicHandler
} from "../netlify/functions/ask-dorsalaq-public.mjs";

import {
  buildQuotaCommand,
  reservePublicQuota
} from "../netlify/lib/public-access.mjs";

const maliciousNamespace =
  "integration-" + "1".repeat(32);

const env = {
  DORSALAQ_PUBLIC_AI_ENABLED: "true",
  DORSALAQ_CLIENT_ID_SECRET: "s".repeat(64),
  DORSALAQ_PUBLIC_OPENAI_API_KEY: "test-only",
  DORSALAQ_PUBLIC_AI_MODEL: "gpt-4o-mini",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "test-only"
};

const scenarios = [
  {
    name: "visitor body namespace cannot override production",
    body: {
      namespace: maliciousNamespace
    }
  },
  {
    name: "visitor header namespace cannot override production",
    headers: {
      "x-quota-namespace": maliciousNamespace
    }
  },
  {
    name: "visitor query namespace cannot override production",
    query: "?namespace=" + maliciousNamespace
  },
  {
    name: "visitor cannot override quota limits or clock",
    body: {
      namespace: maliciousNamespace,
      clientId: "a".repeat(64),
      perMinute: 999999,
      perDay: 999999,
      globalPerDay: 999999,
      now: 0
    }
  }
];

for (const scenario of scenarios) {
  test(`NAMESPACE-SEC: ${scenario.name}`, async () => {
    let captured;
    let inferenceCalls = 0;
    let quotaCalls = 0;

    const handler = createPublicHandler({
      getEnv: name => env[name],

      reserveQuota: async options => {
        quotaCalls++;

        assert.equal(options.namespace, undefined);
        assert.equal(options.now, undefined);
        assert.equal(options.perMinute, undefined);
        assert.equal(options.perDay, undefined);
        assert.equal(options.globalPerDay, undefined);

        return reservePublicQuota({
          ...options,

          fetchImpl: async (url, request) => {
            captured = JSON.parse(request.body);

            return Response.json({
              result: [0, "per_minute"]
            });
          }
        });
      },

      answer: async () => {
        inferenceCalls++;
        throw new Error("Inference must not execute.");
      }
    });

    const request = new Request(
      "https://dorsalaq.dev/api/ask-dorsalaq-public" +
        (scenario.query ?? ""),
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...scenario.headers
        },
        body: JSON.stringify({
          question: "What is the patent number?",
          ...scenario.body
        })
      }
    );

    const response = await handler(
      request,
      { ip: "192.0.2.10" }
    );

    assert.equal(response.status, 429);
    assert.equal(quotaCalls, 1);
    assert.equal(inferenceCalls, 0);

    assert.ok(captured);

    for (const key of captured.slice(3, 6)) {
      assert.ok(
        key.startsWith("dorsalaq:{public-v1}:")
      );

      assert.ok(!key.includes(maliciousNamespace));
    }

    assert.deepEqual(
      captured.slice(6, 9),
      [3, 20, 100]
    );

    assert.notEqual(
      captured[3].split(":").at(-1),
      "a".repeat(64)
    );

    const payload = await response.json();

    assert.equal(payload.error, "rate_limit_exceeded");
    assert.equal(payload.reason, "per_minute");
  });
}
